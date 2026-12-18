package handler

import (
	"encoding/xml"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

var machinesEventID = regexp.MustCompile(`^[0-9a-fA-F-]{36}$`)

// MachinesEventFiles lista os documentos de um evento. No Machines nada no banco aponta para eles: ficam
// na pasta do evento em "Allocation Documents", copiada para o R2 (MA-17).
func MachinesEventFiles() fiber.Handler {
	endpoint := strings.TrimRight(os.Getenv("R2_ENDPOINT"), "/")
	bucket, keyID, secret := os.Getenv("R2_BUCKET_NAME"), os.Getenv("R2_ACCESS_KEY_ID"), os.Getenv("R2_SECRET_ACCESS_KEY")
	client := &http.Client{Timeout: 30 * time.Second}
	type file struct {
		Name string `json:"name"`
		Path string `json:"path"`
		Size int64  `json:"size"`
	}
	return func(c *fiber.Ctx) error {
		id := c.Params("id")
		if !machinesEventID.MatchString(id) {
			return fiber.NewError(fiber.StatusBadRequest, "invalid event id")
		}
		if endpoint == "" || bucket == "" {
			return fiber.NewError(fiber.StatusServiceUnavailable, "file storage not configured")
		}
		prefix := "machines/storage/Allocation Documents/" + id + "/"
		// ponytail: uma página só (até 1000 arquivos por evento); paginar com continuation-token se algum evento passar disso.
		query := "list-type=2&prefix=" + strings.ReplaceAll(s3Escape(prefix), "/", "%2F")
		req, err := http.NewRequestWithContext(c.UserContext(), http.MethodGet, endpoint+"/"+bucket+"?"+query, nil)
		if err != nil {
			return err
		}
		signR2(req, keyID, secret, time.Now().UTC())
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return fiber.NewError(fiber.StatusBadGateway, "file storage returned "+resp.Status)
		}
		var out struct {
			Contents []struct {
				Key  string
				Size int64
			}
		}
		if err := xml.NewDecoder(resp.Body).Decode(&out); err != nil {
			return err
		}
		files := []file{}
		for _, o := range out.Contents {
			name := strings.TrimPrefix(o.Key, prefix)
			if name == "" || strings.HasSuffix(name, ".keep") {
				continue
			}
			// o Machines grava "<timestamp>_<nome>"; o nome que a pessoa deu vem depois do primeiro "_"
			if i := strings.Index(name, "_"); i > 0 && strings.Trim(name[:i], "0123456789") == "" {
				name = name[i+1:]
			}
			files = append(files, file{Name: name, Path: id + "/" + strings.TrimPrefix(o.Key, prefix), Size: o.Size})
		}
		return c.JSON(fiber.Map{"data": files})
	}
}
