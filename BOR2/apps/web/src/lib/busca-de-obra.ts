/**
 * A busca de obra: cada palavra digitada tem de casar com alguma da obra, em qualquer ordem ("Bates 25" e "25 Bates"
 * são a mesma busca). Número só casa inteiro, com o lote ou o prédio: 29 não é 294, nem o número da rua, nem o pedaço
 * de um CEP. Palavra casa por pedaço ou por semelhança (Jaro-Winkler), que perdoa o erro de digitação.
 *
 * Copiada do BuilderLog (web/src/lib/busca-de-obra.ts, Project List) para o Forecast (F-50): mesma regra nos dois.
 */
const PARECIDO = 0.92

const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
/** "lot25" vira "lot 25"; "137A" e "R5A" seguem inteiros. */
const palavras = (s: string) => limpo(s).replace(/\b([a-z]{3,})(\d)/g, "$1 $2").match(/[a-z0-9]+/g) ?? []
const temNumero = (s: string) => /\d/.test(s)

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1
  const janela = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1)
  const usadas = new Set<number>()
  const deA: string[] = []
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - janela); j <= Math.min(b.length - 1, i + janela); j++) {
      if (usadas.has(j) || a[i] !== b[j]) continue
      usadas.add(j)
      deA.push(a[i])
      break
    }
  }
  const m = deA.length
  if (!m) return 0
  const deB = [...usadas].sort((x, y) => x - y).map(j => b[j])
  const trocas = deA.filter((c, i) => c !== deB[i]).length / 2
  const jaro = (m / a.length + m / b.length + (m - trocas) / m) / 3
  let prefixo = 0
  while (prefixo < 4 && a[prefixo] && a[prefixo] === b[prefixo]) prefixo++
  return jaro + prefixo * 0.1 * (1 - jaro)
}

function casa(termo: string, palavra: string) {
  // 137 acha o 137A, mas 29 não acha o 294.
  if (temNumero(termo)) return palavra === termo || (palavra.startsWith(termo) && /^[a-z]/.test(palavra.slice(termo.length)))
  if (temNumero(palavra)) return false
  return termo.length < 3 ? palavra.startsWith(termo) : palavra.includes(termo) || (termo.length > 3 && jaroWinkler(termo, palavra) >= PARECIDO)
}

type Obra = { name: string; client: string; community: string; company?: string; code: string; unit: string; address: string; tags?: string[] }

/** Tudo o que identifica a obra, em palavras, montado uma vez por obra e guardado enquanto ela existir na lista. */
const guardadas = new WeakMap<object, { base: string[]; numerosDoEndereco: string[] }>()
function palavrasDa(o: Obra) {
  let g = guardadas.get(o)
  if (!g) {
    const endereco = palavras(o.address ?? "")
    g = {
      base: [...new Set([...palavras([o.name, o.community, o.unit, o.client, o.company, o.code, ...(o.tags ?? [])].filter(Boolean).join(" ")),
        ...endereco.filter(p => !temNumero(p))])],
      numerosDoEndereco: endereco.filter(temNumero),
    }
    guardadas.set(o, g)
  }
  return g
}

/**
 * As obras que casam com o que foi digitado, na ordem em que vieram. O número do endereço só entra quando nada mais
 * achou ("14 Tiger Terrace"); `peloEndereco` diz que foi esse o caso.
 */
export function buscarObras<T extends Obra>(obras: T[], busca: string): { obras: T[]; peloEndereco: boolean } {
  const termos = palavras(busca)
  if (!termos.length) return { obras, peloEndereco: false }
  const achar = (daObra: (o: T) => string[]) => obras.filter(o => { const ps = daObra(o); return termos.every(t => ps.some(p => casa(t, p))) })
  const achadas = achar(o => palavrasDa(o).base)
  if (achadas.length) return { obras: achadas, peloEndereco: false }
  const porEndereco = achar(o => { const g = palavrasDa(o); return [...g.base, ...g.numerosDoEndereco] })
  return { obras: porEndereco, peloEndereco: porEndereco.length > 0 }
}

/** Os trechos [início, fim] do texto que casam com a busca, pela mesma regra: é o que o realce pinta. */
export function trechosDaBusca(texto: string, busca: string): [number, number][] {
  const termos = palavras(busca)
  return [...texto.matchAll(/[\p{L}\p{N}]+/gu)].flatMap(m => {
    const palavra = limpo(m[0])
    const t = termos.find(x => casa(x, palavra))
    if (!t) return []
    // O pedaço digitado; na palavra parecida (erro de digitação) ou com acento, a palavra inteira.
    const i = palavra.length === m[0].length ? palavra.indexOf(t) : -1
    return [i < 0 ? [m.index, m.index + m[0].length] : [m.index + i, m.index + i + t.length]] as [number, number][]
  })
}
