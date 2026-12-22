"use client"

import { useEffect, useRef } from "react"
import { useTheme } from "next-themes"
import type { Map as MapboxMap, Marker } from "mapbox-gl"
import "mapbox-gl/dist/mapbox-gl.css"

// Prévia do ponto da obra com pino arrastável (F-27): o geocoding às vezes cai no meio da rua ou na
// entrada do loteamento, e quem cadastra corrige arrastando.
export function LocationPicker({ lat, lng, onChange }: { lat: number; lng: number; onChange: (lat: number, lng: number) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<MapboxMap | null>(null)
  const pin = useRef<Marker | null>(null)
  const change = useRef(onChange)
  change.current = onChange
  const { resolvedTheme } = useTheme()
  const style = resolvedTheme === "dark" ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/streets-v12"

  useEffect(() => {
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    if (!box.current || !token) return
    let gone = false
    import("mapbox-gl").then(({ default: mapboxgl }) => {
      if (gone || !box.current) return
      mapboxgl.accessToken = token
      map.current = new mapboxgl.Map({ container: box.current, style, center: [lng, lat], zoom: 15, attributionControl: false })
      pin.current = new mapboxgl.Marker({ draggable: true, color: "#2563eb" }).setLngLat([lng, lat]).addTo(map.current)
      pin.current.on("dragend", () => { const p = pin.current!.getLngLat(); change.current(p.lat, p.lng) })
      // O diálogo abre animando: o mapa nasce com a caixa ainda pequena.
      map.current.once("load", () => map.current?.resize())
    })
    return () => { gone = true; map.current?.remove(); map.current = null; pin.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { map.current?.setStyle(style) }, [style])

  // Coordenada nova vinda de fora (endereço localizado de novo): o pino e o mapa vão até ela.
  useEffect(() => {
    const p = pin.current?.getLngLat()
    if (!p || (p.lat === lat && p.lng === lng)) return
    pin.current!.setLngLat([lng, lat])
    map.current?.easeTo({ center: [lng, lat], duration: 400 })
  }, [lat, lng])

  return <div ref={box} className="h-48 w-full overflow-hidden rounded-lg border sm:h-56" />
}
