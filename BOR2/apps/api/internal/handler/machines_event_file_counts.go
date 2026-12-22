package handler

import (
	"encoding/xml"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

// MachinesEventFileCounts devolve quantos documentos cada evento tem (MA-29), para a lista mostrar o
// clipe só onde há anexo, sem uma consulta ao R2 por card. Conta o mesmo que MachinesEventFiles lista.
func MachinesEventFileCounts() fiber.Handler {
	endpoint := strings.TrimRight(os.Getenv("R2_ENDPOINT"), "/")
	bucket, keyID, secret := os.Getenv("R2_BUCKET_NAME"), os.Getenv("R2_ACCESS_KEY_ID"), os.Getenv("R2_SECRET_ACCESS_KEY")
	client := &http.Client{Timeout: 30 * time.Second}
	const prefix = "machines/storage/Allocation Documents/"
	return func(c *fiber.Ctx) error {
		if endpoint == "" || bucket == "" {
			return fiber.NewError(fiber.StatusServiceUnavailable, "file storage not configured")
		}
		counts := map[string]int{}
		token := ""
		for {
			q := url.Values{"list-type": {"2"}, "prefix": {prefix}}
			if token != "" {
				q.Set("continuation-token", token)
			}
			// SigV4 pede a query ordenada e com espaço como %20
			req, err := http.NewRequestWithContext(c.UserContext(), http.MethodGet,
				endpoint+"/"+bucket+"?"+strings.ReplaceAll(q.Encode(), "+", "%20"), nil)
			if err != nil {
				return err
			}
			signR2(req, keyID, secret, time.Now().UTC())
			resp, err := client.Do(req)
			if err != nil {
				return err
			}
			var out struct {
				Contents              []struct{ Key string }
				IsTruncated           bool
				NextContinuationToken string
			}
			err = xml.NewDecoder(resp.Body).Decode(&out)
			resp.Body.Close()
			if resp.StatusCode != http.StatusOK {
				return fiber.NewError(fiber.StatusBadGateway, "file storage returned "+resp.Status)
			}
			if err != nil {
				return err
			}
			for _, o := range out.Contents {
				id, name, ok := strings.Cut(strings.TrimPrefix(o.Key, prefix), "/")
				if ok && machinesEventID.MatchString(id) && name != "" && !strings.HasSuffix(name, ".keep") {
					counts[id]++
				}
			}
			if !out.IsTruncated || out.NextContinuationToken == "" {
				return c.JSON(fiber.Map{"data": counts})
			}
			token = out.NextContinuationToken
		}
	}
}
