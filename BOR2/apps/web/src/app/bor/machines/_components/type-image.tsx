"use client"

import { useQuery } from "@tanstack/react-query"
import { Puzzle, Tractor } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { API_URL } from "@/lib/api"
import { useAuthStore } from "@/store/auth.store"

export const typeImageKey = (typeId: string) => ["machines", "type-image", typeId]

// Foto do tipo de máquina (MA-10), sem fundo, guardada no R2 e servida pela API com login. A rota exige o
// token no cabeçalho, então a imagem vem por fetch e vira URL local. Carregando: skeleton (MA-36); tipo sem
// foto: o ícone.
export function TypeImage({ typeId, attachment, className = "h-10 w-14" }: { typeId: string; attachment?: boolean; className?: string }) {
  const { data, isLoading } = useQuery({
    queryKey: typeImageKey(typeId),
    staleTime: Infinity,
    queryFn: async () => {
      // no-cache: a cópia guardada pelo navegador pode ser de uma foto já trocada (MA-37)
      const r = await fetch(`${API_URL}/api/v1/machines/type-image/${typeId}`, { cache: "no-cache", headers: { Authorization: `Bearer ${useAuthStore.getState().token ?? ""}` } })
      return r.ok ? URL.createObjectURL(await r.blob()) : null
    },
  })
  const Icon = attachment ? Puzzle : Tractor
  if (isLoading) return <Skeleton className={`shrink-0 rounded-md ${className}`} />
  return (
    <span className={`flex shrink-0 items-center justify-center ${className}`}>
      {data ? <img src={data} alt="" className="max-h-full max-w-full object-contain" /> : <Icon className="h-4 w-4 text-muted-foreground" />}
    </span>
  )
}
