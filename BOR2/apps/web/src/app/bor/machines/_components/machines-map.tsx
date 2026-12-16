"use client"

import { useEffect, useRef, useState } from "react"
import { useTheme } from "next-themes"
import { renderToStaticMarkup } from "react-dom/server"
import { Maximize, Minus, Plus, Warehouse } from "lucide-react"
import type { Map as MapboxMap, Marker } from "mapbox-gl"
import "mapbox-gl/dist/mapbox-gl.css"
import { Button } from "@/components/ui/button"
import type { MachineSite } from "@/services/machines.service"

export interface SitePin {
  site: MachineSite
  /** Máquinas na obra hoje. */
  count: number
  hex: string
}

const HQ_ICON = renderToStaticMarkup(<Warehouse className="h-4 w-4" />)

const STYLE = { light: "mapbox://styles/mapbox/streets-v12", dark: "mapbox://styles/mapbox/dark-v11" }

// O mapa ocupa o bloco inteiro; o resto (métricas, obras, legenda) flutua por
// cima, nos cantos, como `children`. Zoom com botões do BOR, nenhum controle
// nativo do Mapbox (só o logo, que os termos de uso exigem).
export function MachinesMap({ pins, selected, hovered, onSelect, onHover, children }: {
  pins: SitePin[]; selected: string | null; hovered: string | null
  onSelect: (id: string) => void; onHover: (id: string | null) => void; children?: React.ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<MapboxMap | null>(null)
  const markers = useRef<Marker[]>([])
  const pick = useRef(onSelect)
  pick.current = onSelect
  const hoverRef = useRef(onHover)
  hoverRef.current = onHover
  const { resolvedTheme } = useTheme()
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN

  useEffect(() => {
    if (!box.current || !token) return
    let gone = false
    import("mapbox-gl").then(({ default: mapboxgl }) => {
      if (gone || !box.current) return
      mapboxgl.accessToken = token
      map.current = new mapboxgl.Map({
        container: box.current,
        style: STYLE[resolvedTheme === "dark" ? "dark" : "light"],
        center: [-71.2, 42.2], zoom: 8, attributionControl: false, projection: "mercator",
      })
    })
    return () => { gone = true; map.current?.remove(); map.current = null }
    // O estilo troca abaixo, sem recriar o mapa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  useEffect(() => { map.current?.setStyle(STYLE[resolvedTheme === "dark" ? "dark" : "light"]) }, [resolvedTheme])

  // O Mapbox posiciona o marcador com transform no elemento de fora; o visual
  // (cor, escala do hover) mora num filho. Animar o de fora fazia o pino
  // escorregar pelo mapa ao passar o mouse.
  const dots = useRef(new Map<string, HTMLElement>())
  useEffect(() => {
    let gone = false
    const draw = () => import("mapbox-gl").then(({ default: mapboxgl }) => {
      if (gone || !map.current) return void setTimeout(draw, 200)
      markers.current.forEach(m => m.remove())
      dots.current.clear()
      markers.current = pins.map(({ site, count, hex }) => {
        const el = document.createElement("button")
        el.type = "button"
        el.setAttribute("aria-label", site.isHeadquarters ? `${site.title} (headquarters)` : `${site.title}, ${count} machines`)
        const dot = document.createElement("span")
        dot.className = `flex items-center justify-center text-[11px] font-semibold text-white shadow-md ring-2 ring-white/60 transition-[scale,box-shadow] ${site.isHeadquarters ? "h-8 w-8 rounded-lg" : "h-7 w-7 rounded-full"}`
        dot.style.background = site.isHeadquarters ? "#0f172a" : hex
        // A sede leva o ícone, não a contagem: máquina parada lá não é obra.
        if (site.isHeadquarters) dot.innerHTML = HQ_ICON
        else dot.textContent = String(count)
        el.appendChild(dot)
        dots.current.set(site.id, dot)
        el.onclick = () => pick.current(site.id)
        el.onmouseenter = () => hoverRef.current(site.id)
        el.onmouseleave = () => hoverRef.current(null)
        return new mapboxgl.Marker({ element: el }).setLngLat([site.longitude, site.latitude]).addTo(map.current!)
      })
      setDrawn(d => d + 1)
    })
    draw()
    return () => { gone = true }
  }, [pins])

  // Destaque sem recriar os marcadores: a obra escolhida e a que está sob o mouse
  // (no mapa ou na lista) crescem e ganham anel branco.
  const [drawn, setDrawn] = useState(0)
  useEffect(() => {
    dots.current.forEach((dot, id) => {
      const on = id === selected || id === hovered
      dot.style.scale = on ? "1.3" : ""
      dot.classList.toggle("ring-white", on)
      dot.classList.toggle("ring-white/60", !on)
      ;(dot.parentElement as HTMLElement).style.zIndex = on ? "2" : ""
    })
  }, [selected, hovered, drawn])

  const fit = (animate: boolean) => import("mapbox-gl").then(({ default: mapboxgl }) => {
    if (!map.current || !pins.length) return
    const b = new mapboxgl.LngLatBounds()
    // Obra com endereço geocodificado errado no Machines (ex.: do outro lado do mundo)
    // não entra no enquadramento: conta só o que está perto da mediana das obras.
    const mid = (v: number[]) => v.sort((x, y) => x - y)[Math.floor(v.length / 2)]
    const lng = mid(pins.map(p => p.site.longitude)), lat = mid(pins.map(p => p.site.latitude))
    pins.filter(p => Math.abs(p.site.longitude - lng) < 3 && Math.abs(p.site.latitude - lat) < 3)
      .forEach(p => b.extend([p.site.longitude, p.site.latitude]))
    // Folga maior à direita: é onde fica a lista de obras.
    map.current.fitBounds(b, { padding: { top: 110, bottom: 70, left: 60, right: 340 }, duration: animate ? 600 : 0 })
  })

  // Enquadra as obras uma vez, quando o mapa e os pinos existem.
  const framed = useRef(false)
  useEffect(() => {
    if (framed.current || !pins.length) return
    const go = () => { if (!map.current) return void setTimeout(go, 200); fit(false); framed.current = true }
    go()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins])

  // Obra escolhida na lista: o mapa vai até ela.
  useEffect(() => {
    const s = pins.find(p => p.site.id === selected)?.site
    if (s) map.current?.easeTo({ center: [s.longitude, s.latitude], zoom: Math.max(map.current.getZoom(), 10), duration: 600 })
  }, [selected, pins])

  if (!token) {
    return <div className="flex h-full items-center justify-center rounded-xl border bg-muted/30 p-6 text-center text-sm text-muted-foreground">Map unavailable: NEXT_PUBLIC_MAPBOX_TOKEN is not set.</div>
  }
  return (
    <div className="relative h-full min-h-96 w-full overflow-hidden rounded-xl border">
      {/* h-full, não absolute: o Mapbox põe position: relative no contêiner dele. */}
      <div ref={box} className="h-full w-full" />
      {children}
      <div className="absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-lg border bg-card/95 shadow-md backdrop-blur">
        <Button size="icon" variant="ghost" className="rounded-none" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}><Plus className="h-4 w-4" /></Button>
        <span className="h-px bg-border" />
        <Button size="icon" variant="ghost" className="rounded-none" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}><Minus className="h-4 w-4" /></Button>
        <span className="h-px bg-border" />
        <Button size="icon" variant="ghost" className="rounded-none" aria-label="Show all sites" onClick={() => fit(true)}><Maximize className="h-4 w-4" /></Button>
      </div>
    </div>
  )
}
