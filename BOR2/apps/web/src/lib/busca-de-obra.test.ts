import { describe, expect, it } from "vitest"
import { buscarObras, trechosDaBusca } from "./busca-de-obra"

const obra = (community: string, tipo: string, unit: string, address = "", client = "Pulte Homes") =>
  ({ name: `${community} · ${tipo} ${unit}`, community, unit, address, client, code: "", tags: [unit === "1" ? "HVAC" : "Framing"] })
const OBRAS = [
  obra("Bates Quarry at Walpole, MA", "Lot", "25"),
  obra("Bates Quarry at Walpole, MA", "Lot", "29", "14 Tiger Terrace, Walpole, MA, 02081"),
  obra("Bates Quarry at Walpole, MA", "Lot", "6", "29 Sandtrap Circle, Walpole, MA 02081"),
  obra("Regency at Glen Ellen", "Lot", "294", "", "Toll Brothers"),
  obra("Riverview at East Point, RI", "Building", "1", "141 East Point Drive, RI 02916"),
  obra("Chauncy Lake", "Building", "1/2"),
  obra("Highland at Vale", "Lot", "29 Deck"),
]
const nomes = (q: string) => buscarObras(OBRAS, q).obras.map(o => `${o.name.split(" ")[0]} ${o.unit}`)

describe("busca de obra", () => {
  it("a ordem das palavras não importa", () => {
    for (const q of ["Bates 25", "25 bates", "bates lot 25", "lot25 bates"]) expect(nomes(q)).toEqual(["Bates 25"])
  })
  it("número é o lote ou o prédio inteiro, nunca pedaço de CEP, endereço ou de outro lote", () => {
    expect(nomes("29")).toEqual(["Bates 29", "Highland 29 Deck"])
    expect(nomes("building 1")).toEqual(["Riverview 1", "Chauncy 1/2"])
  })
  it("junta cliente, lugar, lote, etiqueta e a rua numa busca só", () => {
    expect(nomes("294 toll")).toEqual(["Regency 294"])
    expect(nomes("hvac riverview")).toEqual(["Riverview 1"])
    expect(nomes("sandtrap pulte 6")).toEqual(["Bates 6"])
  })
  it("perdoa o erro de digitação", () => {
    expect(nomes("batse 25")).toEqual(["Bates 25"])
    expect(nomes("rivervew")).toEqual(["Riverview 1"])
  })
  it("o endereço só entra quando nada mais achou", () => {
    expect(buscarObras(OBRAS, "14 tiger")).toMatchObject({ peloEndereco: true, obras: [{ unit: "29" }] })
    expect(nomes("nada disso")).toEqual([])
    expect(nomes("  ")).toHaveLength(OBRAS.length)
  })
  it("o realce segue a mesma regra", () => {
    const pinta = (t: string, q: string) => trechosDaBusca(t, q).map(([a, b]) => t.slice(a, b))
    expect(pinta("Lot 29", "29 bates")).toEqual(["29"])
    expect(pinta("RI 02916 Lot 294", "29")).toEqual([])
    expect(pinta("Bates Quarry", "batse")).toEqual(["Bates"])
  })
})
