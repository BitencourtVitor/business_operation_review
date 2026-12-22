package handler

import (
	"bytes"
	"io"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
)

// MachineTypeImage devolve a foto de produto de um tipo de máquina (MA-10), guardada no R2 em
// machines/types/<type_id>.png por scripts/machine-type-images.py. O bucket é privado, então a API
// assina o GET (SigV4) e repassa o arquivo. Tipo sem foto: 404, e a tela mostra o ícone.
// ponytail: SigV4 à mão com a biblioteca padrão; um SDK de S3 inteiro para um GET não se paga.
func MachineTypeImage() fiber.Handler {
	endpoint := strings.TrimRight(os.Getenv("R2_ENDPOINT"), "/")
	bucket, keyID, secret := os.Getenv("R2_BUCKET_NAME"), os.Getenv("R2_ACCESS_KEY_ID"), os.Getenv("R2_SECRET_ACCESS_KEY")
	client := &http.Client{Timeout: 15 * time.Second}
	return func(c *fiber.Ctx) error {
		id, err := uuid.Parse(c.Params("id"))
		if err != nil {
			return fiber.NewError(fiber.StatusNotFound, "unknown machine type")
		}
		if endpoint == "" || bucket == "" {
			return fiber.NewError(fiber.StatusServiceUnavailable, "image storage not configured")
		}
		req, err := http.NewRequestWithContext(c.UserContext(), http.MethodGet, endpoint+"/"+bucket+"/machines/types/"+id.String()+".png", nil)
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
				return fiber.NewError(fiber.StatusNotFound, "no image for this machine type")
			}
			return fiber.NewError(fiber.StatusBadGateway, "image storage returned "+resp.Status)
		}
		ct := resp.Header.Get(fiber.HeaderContentType)
		if !strings.HasPrefix(ct, "image/") {
			ct = "image/png"
		}
		c.Set(fiber.HeaderContentType, ct)
		c.Set(fiber.HeaderCacheControl, "private, max-age=86400")
		return c.SendStream(resp.Body, int(resp.ContentLength)) // fasthttp fecha o Body ao terminar
	}
}

// MachineTypeImageUpload troca a foto de um tipo de máquina (MA-33). Grava na mesma chave que o GET lê;
// o nome continua .png, e o Content-Type gravado diz o formato real.
func MachineTypeImageUpload() fiber.Handler {
	endpoint := strings.TrimRight(os.Getenv("R2_ENDPOINT"), "/")
	bucket, keyID, secret := os.Getenv("R2_BUCKET_NAME"), os.Getenv("R2_ACCESS_KEY_ID"), os.Getenv("R2_SECRET_ACCESS_KEY")
	client := &http.Client{Timeout: 60 * time.Second}
	return func(c *fiber.Ctx) error {
		id, err := uuid.Parse(c.Params("id"))
		if err != nil {
			return fiber.NewError(fiber.StatusNotFound, "unknown machine type")
		}
		if endpoint == "" || bucket == "" {
			return fiber.NewError(fiber.StatusServiceUnavailable, "image storage not configured")
		}
		fh, err := c.FormFile("file")
		if err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "file is required")
		}
		ct := fh.Header.Get(fiber.HeaderContentType)
		if !strings.HasPrefix(ct, "image/") {
			return fiber.NewError(fiber.StatusBadRequest, "file must be an image")
		}
		if fh.Size > 5<<20 {
			return fiber.NewError(fiber.StatusRequestEntityTooLarge, "image must be up to 5 MB")
		}
		f, err := fh.Open()
		if err != nil {
			return err
		}
		defer f.Close()
		data, err := io.ReadAll(f)
		if err != nil {
			return err
		}
		req, err := http.NewRequestWithContext(c.UserContext(), http.MethodPut,
			endpoint+"/"+bucket+"/machines/types/"+id.String()+".png", bytes.NewReader(data))
		if err != nil {
			return err
		}
		req.Header.Set(fiber.HeaderContentType, ct)
		req.ContentLength = int64(len(data))
		signR2(req, keyID, secret, time.Now().UTC())
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return fiber.NewError(fiber.StatusBadGateway, "image storage returned "+resp.Status)
		}
		return c.SendStatus(fiber.StatusNoContent)
	}
}

// signR2 assina um GET sem corpo para o R2 (S3 SigV4, região "auto").
func signR2(req *http.Request, keyID, secret string, now time.Time) {
	amzDate, day := now.Format("20060102T150405Z"), now.Format("20060102")
	req.Header.Set("x-amz-date", amzDate)
	req.Header.Set("x-amz-content-sha256", "UNSIGNED-PAYLOAD")
	const signed = "host;x-amz-content-sha256;x-amz-date"
	canonical := strings.Join([]string{
		req.Method, req.URL.EscapedPath(), req.URL.RawQuery,
		"host:" + req.URL.Host + "\nx-amz-content-sha256:UNSIGNED-PAYLOAD\nx-amz-date:" + amzDate + "\n",
		signed, "UNSIGNED-PAYLOAD",
	}, "\n")
	scope := day + "/auto/s3/aws4_request"
	sum := sha256.Sum256([]byte(canonical))
	toSign := "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + hex.EncodeToString(sum[:])
	mac := func(key []byte, s string) []byte { h := hmac.New(sha256.New, key); h.Write([]byte(s)); return h.Sum(nil) }
	k := mac(mac(mac(mac([]byte("AWS4"+secret), day), "auto"), "s3"), "aws4_request")
	req.Header.Set("Authorization", "AWS4-HMAC-SHA256 Credential="+keyID+"/"+scope+
		", SignedHeaders="+signed+", Signature="+hex.EncodeToString(mac(k, toSign)))
}
