package handler

import (
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

// machinesStorageBuckets são os buckets do Supabase Storage do Premium Machines copiados para o R2
// em machines/storage/<bucket>/<caminho> por scripts/machines-storage-to-r2.py (MA-17).
var machinesStorageBuckets = map[string]bool{"Allocation Documents": true, "Machine Types": true}

// MachinesFile serve um arquivo herdado do Supabase Storage do Machines, por bucket e caminho
// original (o mesmo que está no banco), a partir do R2 privado.
func MachinesFile() fiber.Handler {
	endpoint := strings.TrimRight(os.Getenv("R2_ENDPOINT"), "/")
	bucket, keyID, secret := os.Getenv("R2_BUCKET_NAME"), os.Getenv("R2_ACCESS_KEY_ID"), os.Getenv("R2_SECRET_ACCESS_KEY")
	client := &http.Client{Timeout: 60 * time.Second}
	return func(c *fiber.Ctx) error {
		src, err1 := url.PathUnescape(c.Params("bucket"))
		path, err2 := url.PathUnescape(c.Params("*"))
		if err1 != nil || err2 != nil || !machinesStorageBuckets[src] || path == "" || strings.Contains(path, "..") {
			return fiber.NewError(fiber.StatusNotFound, "unknown file")
		}
		if endpoint == "" || bucket == "" {
			return fiber.NewError(fiber.StatusServiceUnavailable, "file storage not configured")
		}
		key := s3Escape("machines/storage/" + src + "/" + path)
		req, err := http.NewRequestWithContext(c.UserContext(), http.MethodGet, endpoint+"/"+bucket+"/"+key, nil)
		if err != nil {
			return err
		}
		signR2(req, keyID, secret, time.Now().UTC())
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		if resp.StatusCode != http.StatusOK {
			resp.Body.Close()
			if resp.StatusCode == http.StatusNotFound {
				return fiber.NewError(fiber.StatusNotFound, "file not found")
			}
			return fiber.NewError(fiber.StatusBadGateway, "file storage returned "+resp.Status)
		}
		c.Set(fiber.HeaderContentType, resp.Header.Get("Content-Type"))
		c.Set(fiber.HeaderCacheControl, "private, max-age=86400")
		return c.SendStream(resp.Body, int(resp.ContentLength)) // fasthttp fecha o Body ao terminar
	}
}

// s3Escape codifica a chave como o SigV4 pede: tudo fora de A-Z a-z 0-9 - _ . ~ e "/" vira %XX.
func s3Escape(key string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(key); i++ {
		ch := key[i]
		if ch == '/' || ch == '-' || ch == '_' || ch == '.' || ch == '~' ||
			(ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') {
			b.WriteByte(ch)
		} else {
			b.WriteByte('%')
			b.WriteByte(hex[ch>>4])
			b.WriteByte(hex[ch&15])
		}
	}
	return b.String()
}
