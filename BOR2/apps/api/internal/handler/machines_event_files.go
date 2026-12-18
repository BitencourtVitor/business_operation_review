package handler

import (
	"bytes"
	"encoding/xml"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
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

// machinesR2 faz uma chamada assinada ao R2 numa chave de machines/storage/Allocation Documents/.
func machinesR2(c *fiber.Ctx, method, rel string, body []byte, contentType string) (int, error) {
	endpoint := strings.TrimRight(os.Getenv("R2_ENDPOINT"), "/")
	bucket := os.Getenv("R2_BUCKET_NAME")
	if endpoint == "" || bucket == "" {
		return 0, fiber.NewError(fiber.StatusServiceUnavailable, "file storage not configured")
	}
	key := s3Escape("machines/storage/Allocation Documents/" + rel)
	req, err := http.NewRequestWithContext(c.UserContext(), method, endpoint+"/"+bucket+"/"+key, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	req.ContentLength = int64(len(body))
	signR2(req, os.Getenv("R2_ACCESS_KEY_ID"), os.Getenv("R2_SECRET_ACCESS_KEY"), time.Now().UTC())
	resp, err := (&http.Client{Timeout: 60 * time.Second}).Do(req)
	if err != nil {
		return 0, err
	}
	resp.Body.Close()
	return resp.StatusCode, nil
}

// MachinesEventFileUpload guarda um arquivo do evento no mesmo lugar e formato do Machines:
// "<event_id>/<timestamp>_<nome>" para documentos e "subcontractor-receipts/<event_id>/..." para recibos.
// Devolve o caminho dentro do bucket, que a rota de arquivos serve.
func MachinesEventFileUpload() fiber.Handler {
	return func(c *fiber.Ctx) error {
		id := c.Params("id")
		if !machinesEventID.MatchString(id) {
			return fiber.NewError(fiber.StatusBadRequest, "invalid event id")
		}
		fh, err := c.FormFile("file")
		if err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "file is required")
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
		name := strings.Map(func(r rune) rune {
			if r == '/' || r == '\\' || r < 32 {
				return '_'
			}
			return r
		}, filepath.Base(fh.Filename))
		rel := id + "/" + strconv.FormatInt(time.Now().UnixMilli(), 10) + "_" + name
		switch c.Query("kind") {
		case "receipt":
			rel = "subcontractor-receipts/" + rel
		case "confirmation":
			rel = "event-confirmations/" + rel
		}
		status, err := machinesR2(c, http.MethodPut, rel, data, fh.Header.Get("Content-Type"))
		if err != nil {
			return err
		}
		if status != http.StatusOK {
			return fiber.NewError(fiber.StatusBadGateway, "file storage returned "+strconv.Itoa(status))
		}
		return c.Status(fiber.StatusCreated).JSON(fiber.Map{"data": fiber.Map{"name": name, "path": rel, "size": len(data)}})
	}
}

// MachinesEventFileDelete apaga um documento da pasta do evento.
func MachinesEventFileDelete() fiber.Handler {
	return func(c *fiber.Ctx) error {
		id := c.Params("id")
		name, err := url.PathUnescape(c.Params("name"))
		if err != nil || !machinesEventID.MatchString(id) || name == "" || strings.ContainsAny(name, "/\\") || strings.Contains(name, "..") {
			return fiber.NewError(fiber.StatusBadRequest, "invalid file")
		}
		status, err := machinesR2(c, http.MethodDelete, id+"/"+name, nil, "")
		if err != nil {
			return err
		}
		if status != http.StatusNoContent && status != http.StatusOK {
			return fiber.NewError(fiber.StatusBadGateway, "file storage returned "+strconv.Itoa(status))
		}
		return c.SendStatus(fiber.StatusNoContent)
	}
}
