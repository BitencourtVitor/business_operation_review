package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"sort"
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// flexString unmarshals both JSON strings and JSON numbers into a Go string.
// Supabase may return integer IDs (e.g. product_id = 42) or UUID strings;
// this type handles both so json.Unmarshal never fails on type mismatch.
type flexString string

func (s *flexString) UnmarshalJSON(b []byte) error {
	trimmed := strings.TrimSpace(string(b))
	if len(trimmed) > 0 && trimmed[0] == '"' {
		// It's a JSON string — decode normally
		var str string
		if err := json.Unmarshal(b, &str); err != nil {
			return err
		}
		*s = flexString(str)
		return nil
	}
	// It's a number, bool, or null — convert the raw token to string
	if trimmed == "null" {
		*s = ""
		return nil
	}
	*s = flexString(trimmed)
	return nil
}

type InventoryHandler struct {
	db *pgxpool.Pool
}

func NewInventoryHandler(db *pgxpool.Pool) *InventoryHandler {
	return &InventoryHandler{db: db}
}

// ─── Data structures ─────────────────────────────────────────────────────────

type DetalheExcesso struct {
	ProjectID               string   `json:"project_id"`
	ProjectNome             string   `json:"project_nome"`
	HouseModelNome          string   `json:"house_model_nome"`
	ProductID               string   `json:"product_id"`
	ProductNome             string   `json:"product_nome"`
	UsuarioResponsavel      string   `json:"usuario_responsavel"`
	DestinatarioID          *string  `json:"destinatario_id"`
	MovementDate            string   `json:"movement_date"`
	QuantidadeRetirada      float64  `json:"quantidade_retirada"`
	QuantidadeLimite        float64  `json:"quantidade_limite"`
	ConsumoAcumuladoMomento float64  `json:"consumo_acumulado_momento"`
	ExcedeuNesteMomento     bool     `json:"excedeu_neste_momento"`
	ValorUnitario           *float64 `json:"valor_unitario"`
	Source                  string   `json:"source"`
}

type GastoUsuario struct {
	UsuarioID          string  `json:"usuario_id"`
	UsuarioNome        string  `json:"usuario_nome"`
	Role               string  `json:"role"`
	Mes                string  `json:"mes"`
	TotalRetiradas     int     `json:"total_retiradas"`
	ValorTotalRetirado float64 `json:"valor_total_retirado"`
}

// ResetImpact: quantos produtos do catálogo a recontagem do dia ajustou (para mais ou para menos).
type ResetImpact struct {
	Date     string               `json:"date"`
	Changed  int                  `json:"changed"`
	Total    int                  `json:"total"` // produtos visíveis no catálogo
	Products []ResetImpactProduct `json:"products"`
}

// ResetImpactProduct: saldo do sistema antes da recontagem e o contado depois.
type ResetImpactProduct struct {
	Name   string  `json:"name"`
	Before float64 `json:"before"`
	After  float64 `json:"after"`
}

type InventoryResponse struct {
	DetalhesExcesso []DetalheExcesso   `json:"detalhes_excesso"`
	GastosUsuario   []GastoUsuario     `json:"gastos_usuario"`
	ProductPrices   map[string]float64 `json:"product_prices"`
	ResetDate       string             `json:"reset_date"`
	ResetDates      []string           `json:"reset_dates"` // dias de recontagem do estoque (resets), em ordem
	ResetImpacts    []ResetImpact      `json:"reset_impacts"`
	BackupThrough   string             `json:"backup_through"`
}

func (h *InventoryHandler) loadInventoryBackup(result *InventoryResponse) {
	ctx := context.Background()
	if err := h.db.QueryRow(ctx, `
		SELECT reset_date::text, backup_through::text
		FROM inventory_history_sources WHERE source='backup'`).
		Scan(&result.ResetDate, &result.BackupThrough); err != nil {
		return
	}

	rows, err := h.db.Query(ctx, `
		SELECT project_id, project_name, house_model_name, product_id, product_name,
		       responsible_user, recipient_id, movement_date::text, withdrawn_quantity,
		       quantity_limit, accumulated_consumption, exceeded_at_movement, unit_price, source
		FROM inventory_history_withdrawals WHERE source='backup'
		ORDER BY movement_date, original_item_id`)
	if err == nil {
		for rows.Next() {
			var row DetalheExcesso
			if rows.Scan(&row.ProjectID, &row.ProjectNome, &row.HouseModelNome, &row.ProductID,
				&row.ProductNome, &row.UsuarioResponsavel, &row.DestinatarioID, &row.MovementDate,
				&row.QuantidadeRetirada, &row.QuantidadeLimite, &row.ConsumoAcumuladoMomento,
				&row.ExcedeuNesteMomento, &row.ValorUnitario, &row.Source) == nil {
				result.DetalhesExcesso = append(result.DetalhesExcesso, row)
			}
		}
		rows.Close()
	}
}

// ─── Handler ──────────────────────────────────────────────────────────────────

func (h *InventoryHandler) GetInventory(c *fiber.Ctx) error {
	storageURL := os.Getenv("PREMIUM_STORAGE_URL")
	storageKey := os.Getenv("PREMIUM_STORAGE_KEY")

	result := &InventoryResponse{
		DetalhesExcesso: []DetalheExcesso{},
		GastosUsuario:   []GastoUsuario{},
		ProductPrices:   map[string]float64{},
	}

	// Helper
	fetch := func(table, query string) ([]byte, error) {
		url := fmt.Sprintf("%s/rest/v1/%s?%s", storageURL, table, query)
		req, err := http.NewRequest("GET", url, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("apikey", storageKey)
		req.Header.Set("Authorization", "Bearer "+storageKey)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Range-Unit", "items")
		req.Header.Set("Range", "0-9999")

		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		body, err := io.ReadAll(resp.Body)
		if err != nil {
			return nil, err
		}
		if resp.StatusCode != 200 && resp.StatusCode != 206 {
			return nil, fmt.Errorf("storage %d: %s", resp.StatusCode, string(body))
		}
		return body, nil
	}

	// Step 1 — Fetch only visible products; build id→name map and visible-ID set.
	// Archived products (visible=false) must be excluded from all metrics.
	productNames := map[string]string{} // id-string → nome
	if body, err := fetch("products", "select=id,nome&visible=eq.true&limit=5000"); err == nil {
		var rawProducts []map[string]interface{}
		if json.Unmarshal(body, &rawProducts) == nil {
			for _, p := range rawProducts {
				if rawID := p["id"]; rawID != nil {
					pid := fmt.Sprintf("%v", rawID)
					if nome, ok := p["nome"].(string); ok && nome != "" {
						productNames[pid] = nome
					}
				}
			}
		}
	}

	if body, err := fetch("stock_movements", "select=movement_date,tipo_origem&limit=5000"); err == nil {
		var movements []struct {
			MovementDate string `json:"movement_date"`
			TipoOrigem   string `json:"tipo_origem"`
		}
		if json.Unmarshal(body, &movements) == nil {
			resets := map[string]bool{}
			for _, movement := range movements {
				// Recontagem é um reset do estoque (o primeiro foi a abertura de 16/07/2026).
				if movement.TipoOrigem == "recontagem" && len(movement.MovementDate) >= 10 {
					resets[movement.MovementDate[:10]] = true
				}
			}
			result.ResetDates = make([]string, 0, len(resets))
			for d := range resets {
				result.ResetDates = append(result.ResetDates, d)
			}
			sort.Strings(result.ResetDates)
		}
	}

	// Impacto de cada reset: produtos do catálogo que a recontagem ajustou, sobre o total do
	// catálogo, com o saldo antes (sistema) e depois (contado). Contagens ficam em stock_count_items;
	// a abertura de 16/07 não tem contagem, só o movimento de entrada (antes = 0).
	byDate := map[string]map[string]*ResetImpactProduct{}
	add := func(d, pid string, before, after float64) {
		name := productNames[pid]
		if name == "" || before == after || len(d) < 10 {
			return
		}
		d = d[:10]
		if byDate[d] == nil {
			byDate[d] = map[string]*ResetImpactProduct{}
		}
		byDate[d][pid] = &ResetImpactProduct{Name: name, Before: before, After: after}
	}
	counted := map[string]bool{}
	if body, err := fetch("stock_count_items", "select=product_id,quantidade_sistema,quantidade_contada,stock_counts!inner(count_date)&limit=5000"); err == nil {
		var items []struct {
			ProductID interface{} `json:"product_id"`
			Sistema   float64     `json:"quantidade_sistema"`
			Contada   float64     `json:"quantidade_contada"`
			Count     struct {
				Date string `json:"count_date"`
			} `json:"stock_counts"`
		}
		if json.Unmarshal(body, &items) == nil {
			for _, it := range items {
				if len(it.Count.Date) >= 10 {
					counted[it.Count.Date[:10]] = true
				}
				add(it.Count.Date, fmt.Sprintf("%v", it.ProductID), it.Sistema, it.Contada)
			}
		}
	}
	if body, err := fetch("stock_movement_items", "select=product_id,quantidade,stock_movements!inner(movement_date,tipo,tipo_origem)&stock_movements.tipo_origem=eq.recontagem&stock_movements.tipo=eq.entrada&limit=5000"); err == nil {
		var items []struct {
			ProductID  interface{} `json:"product_id"`
			Quantidade float64     `json:"quantidade"`
			Movement   struct {
				MovementDate string `json:"movement_date"`
			} `json:"stock_movements"`
		}
		if json.Unmarshal(body, &items) == nil {
			for _, it := range items {
				if len(it.Movement.MovementDate) >= 10 && !counted[it.Movement.MovementDate[:10]] {
					add(it.Movement.MovementDate, fmt.Sprintf("%v", it.ProductID), 0, it.Quantidade)
				}
			}
		}
	}
	for _, d := range result.ResetDates {
		ri := ResetImpact{Date: d, Total: len(productNames), Products: []ResetImpactProduct{}}
		for _, p := range byDate[d] {
			ri.Products = append(ri.Products, *p)
		}
		sort.Slice(ri.Products, func(i, j int) bool { return ri.Products[i].Name < ri.Products[j].Name })
		ri.Changed = len(ri.Products)
		result.ResetImpacts = append(result.ResetImpacts, ri)
	}

	// DetalhesExcesso
	if body, err := fetch("vw_detalhes_excesso_limite", "select=*&limit=5000"); err == nil {
		var data []DetalheExcesso
		if json.Unmarshal(body, &data) == nil {
			for i := range data {
				data[i].Source = "live"
			}
			result.DetalhesExcesso = data
		}
	}

	// GastosUsuario
	if body, err := fetch("vw_gasto_por_usuario", "select=*&limit=5000"); err == nil {
		var data []GastoUsuario
		if json.Unmarshal(body, &data) == nil {
			result.GastosUsuario = data
		}
	}

	// Step 2 — Build ProductPrices from stock_movement_items (latest first).
	// Index by both product_id string and product name.
	if body, err := fetch("stock_movement_items", "select=product_id,valor_unitario&order=id.desc&limit=5000"); err == nil {
		var rawItems []map[string]interface{}
		if json.Unmarshal(body, &rawItems) == nil {
			for _, item := range rawItems {
				price, ok := item["valor_unitario"].(float64)
				if !ok || price <= 0 {
					continue
				}
				pid := ""
				if rawID := item["product_id"]; rawID != nil {
					pid = fmt.Sprintf("%v", rawID)
				}
				if pid != "" && pid != "<nil>" {
					if _, exists := result.ProductPrices[pid]; !exists {
						result.ProductPrices[pid] = price
					}
					// Also index by name using the products table map
					if nome, ok := productNames[pid]; ok && nome != "" {
						if _, exists := result.ProductPrices[nome]; !exists {
							result.ProductPrices[nome] = price
						}
					}
				}
			}
		}
	}

	h.loadInventoryBackup(result)
	return c.JSON(result)
}
