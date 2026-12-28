"use client"

import { ForecastBoard } from "@/components/features/forecast/forecast-board"

// HVAC Forecast (HS-32): substitui o Schedule and Materials no mesmo endereço. O endereço
// /bor/hvac-forecast já redireciona para cá com 308, que o navegador guarda; trocar a rota
// faria um vaivém para quem tem esse redirecionamento em cache.
export default function HVACForecastPage() {
  return <ForecastBoard title="HVAC Forecast" company="hvac" />
}
