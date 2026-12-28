"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTheme } from "next-themes"
import { renderToStaticMarkup } from "react-dom/server"
import { Maximize, Minus, Plus, Satellite, Warehouse } from "lucide-react"
import type { Map as MapboxMap, Marker, Popup } from "mapbox-gl"
import "mapbox-gl/dist/mapbox-gl.css"
import { Button } from "@/components/ui/button"
import { Tip } from "./tip"
import type { MachineSite } from "@/services/machines.service"

export interface SitePin {
  site: MachineSite
  /** Máquinas na obra hoje. */
  count: number
  hex: string
}

const HQ_ICON = renderToStaticMarkup(<Warehouse className="h-4 w-4" />)

const STYLE = { light: "mapbox://styles/mapbox/streets-v12", dark: "mapbox://styles/mapbox/dark-v11", satellite: "mapbox://styles/mapbox/satellite-streets-v12" }

// O mapa ocupa o bloco inteiro; o resto (métricas, busca, legenda) flutua por
// cima, nos cantos, como `children`. Zoom com botões do BOR, nenhum controle
// nativo do Mapbox (só o logo, que os termos de uso exigem).
// A obra escolhida abre `popup` numa janela presa à bolinha; o Mapbox escolhe o lado com espaço.
export function MachinesMap({ pins: allPins, selected, hovered, onSelect, onHover, popup, children }: {
  pins: SitePin[]; selected: string | null; hovered: string | null
  onSelect: (id: string | null) => void; onHover: (id: string | null) => void; popup?: React.ReactNode; children?: React.ReactNode
}) {
  const popupRef = useRef<Popup | null>(null)
  const [popupBox] = useState(() => typeof document === "undefined" ? null : document.createElement("div"))
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<MapboxMap | null>(null)
  const markers = useRef<Marker[]>([])
  const pick = useRef(onSelect)
  pick.current = onSelect
  const hoverRef = useRef(onHover)
  hoverRef.current = onHover
  const { resolvedTheme } = useTheme()
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
  const [sat, setSat] = useState(false)
  const [hq, setHq] = useState(true)
  const pins = useMemo(() => hq ? allPins : allPins.filter(p => !p.site.isHeadquarters), [allPins, hq])
  const style = sat ? STYLE.satellite : STYLE[resolvedTheme === "dark" ? "dark" : "light"]

  useEffect(() => {
    if (!box.current || !token) return
    let gone = false
    import("mapbox-gl").then(({ default: mapboxgl }) => {
      if (gone || !box.current) return
      mapboxgl.accessToken = token
      map.current = new mapboxgl.Map({
        container: box.current,
        style,
        center: [-71.2, 42.2], zoom: 8, attributionControl: false, projection: "mercator",
      })
      // Clique no mapa em si (não numa bolinha) fecha a janela da obra.
      map.current.on("click", e => { if (e.originalEvent.target === map.current?.getCanvas()) pick.current(null) })
    })
    return () => { gone = true; map.current?.remove(); map.current = null }
    // O estilo troca abaixo, sem recriar o mapa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  // O Mapbox só se ajusta ao redimensionar a janela; a caixa muda também ao recolher a sidebar ou no celular.
  useEffect(() => {
    if (!box.current) return
    const obs = new ResizeObserver(() => map.current?.resize())
    obs.observe(box.current)
    return () => obs.disconnect()
  }, [])

  useEffect(() => { map.current?.setStyle(style) }, [style])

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
        dot.className = `flex items-center justify-center text-sm font-bold text-white shadow-md ring-2 ring-white/60 transition-[scale,box-shadow] ${site.isHeadquarters ? "h-8 w-8 rounded-lg" : "h-7 w-7 rounded-full"}`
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
    map.current.fitBounds(b, { padding: { top: 130, bottom: 70, left: 60, right: 60 }, duration: animate ? 600 : 0 })
  })

  // Enquadra as obras uma vez, quando o mapa e os pinos existem.
  const framed = useRef(false)
  useEffect(() => {
    if (framed.current || !pins.length) return
    const go = () => { if (!map.current) return void setTimeout(go, 200); fit(false); framed.current = true }
    go()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins])

  // Obra escolhida (clique na bolinha ou na busca): a janela abre presa a ela, e o mapa
  // se move só o bastante para a janela caber.
  useEffect(() => {
    popupRef.current?.remove(); popupRef.current = null
    const s = pins.find(p => p.site.id === selected)?.site
    if (!s || !popupBox) return
    let gone = false
    import("mapbox-gl").then(({ default: mapboxgl }) => {
      if (gone || !map.current) return
      const p = new mapboxgl.Popup({ offset: 20, maxWidth: "24rem", closeButton: false, closeOnClick: false, focusAfterOpen: false, className: "bor-popup" })
        .setLngLat([s.longitude, s.latitude]).setDOMContent(popupBox).addTo(map.current)
      p.on("close", () => { if (popupRef.current === p) { popupRef.current = null; pick.current(null) } })
      popupRef.current = p
      map.current.easeTo({ center: [s.longitude, s.latitude], zoom: Math.max(map.current.getZoom(), 9), duration: 500, offset: [0, window.innerWidth < 640 ? 110 : 0] })
    })
    return () => { gone = true }
  }, [selected, pins, popupBox])

  if (!token) {
    return <div className="flex h-full items-center justify-center rounded-xl border bg-muted/30 p-6 text-center text-sm text-muted-foreground">Map unavailable: NEXT_PUBLIC_MAPBOX_TOKEN is not set.</div>
  }
  return (
    <div className="relative h-full min-h-96 w-full overflow-hidden rounded-xl border">
      {/* h-full, não absolute: o Mapbox põe position: relative no contêiner dele. */}
      <div ref={box} className="h-full w-full" />
      {/* Janela da obra com a cara do BOR: o Mapbox só posiciona, quem desenha é o card. */}
      <style>{`.mapboxgl-map{font-family:inherit}.bor-popup{z-index:30}.bor-popup .mapboxgl-popup-content{background:transparent;padding:0;box-shadow:none}.bor-popup .mapboxgl-popup-tip{display:none}`}</style>
      {popupBox && popup && createPortal(popup, popupBox)}
      {children}
      <div className="absolute right-3 bottom-3 flex flex-col gap-2">
      <div className="flex flex-col overflow-hidden rounded-lg border bg-card/95 shadow-md backdrop-blur">
        {[
          { on: sat, set: setSat, icon: Satellite, label: "Satellite view" },
          { on: hq, set: setHq, icon: Warehouse, label: "Show headquarters" },
        ].map((t, i) => (
          <Tip key={t.label} label={t.label} side="left">
          <Button size="icon" variant="ghost" aria-label={t.label} aria-pressed={t.on} onClick={() => t.set(!t.on)}
            className={`rounded-none ${i ? "border-t" : ""} ${t.on ? "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary" : ""}`}>
            <t.icon className="h-4 w-4" />
          </Button>
          </Tip>
        ))}
      </div>
      <div className="flex flex-col overflow-hidden rounded-lg border bg-card/95 shadow-md backdrop-blur">
        <Tip label="Zoom in" side="left"><Button size="icon" variant="ghost" className="rounded-none" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}><Plus className="h-4 w-4" /></Button></Tip>
        <span className="h-px bg-border" />
        <Tip label="Zoom out" side="left"><Button size="icon" variant="ghost" className="rounded-none" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}><Minus className="h-4 w-4" /></Button></Tip>
        <span className="h-px bg-border" />
        <Tip label="Show all sites" side="left"><Button size="icon" variant="ghost" className="rounded-none" aria-label="Show all sites" onClick={() => fit(true)}><Maximize className="h-4 w-4" /></Button></Tip>
      </div>
      </div>
    </div>
  )
}
