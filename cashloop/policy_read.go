package main

import (
	"bytes"
	"context"
	"io"
	"os/exec"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var documentSlot = make(chan struct{}, 1)

// Always pipe uploads, never interpret a filename or persist original documents.
func documentCommand(ctx context.Context, input []byte, limit int64, cmd string, args ...string) ([]byte, error) {
	child, cancel := context.WithCancel(ctx)
	defer cancel()
	c := exec.CommandContext(child, cmd, args...)
	c.Stdin = bytes.NewReader(input)
	out, e := c.StdoutPipe()
	if e != nil {
		return nil, e
	}
	if e = c.Start(); e != nil {
		return nil, e
	}
	b, e := io.ReadAll(io.LimitReader(out, limit+1))
	if int64(len(b)) > limit || e != nil {
		cancel()
		c.Wait()
		return nil, bad("Dokument zu groß. Bitte in Abschnitte teilen.")
	}
	return b, c.Wait()
}

func readPolicy(r *request) (any, error) {
	select {
	case documentSlot <- struct{}{}:
		defer func() { <-documentSlot }()
	default:
		return nil, problem{429, "Eine Datei wird gerade gelesen. Bitte erneut versuchen."}
	}
	raw, e := readUpload(r.Body)
	if e != nil {
		return nil, e
	}
	ctx, cancel := context.WithTimeout(r.Context(), 100*time.Second)
	defer cancel()
	var pages []string
	var scanned []int
	ocr := func(image []byte) (string, error) {
		data, err := documentCommand(ctx, image, 256<<10, "tesseract", "stdin", "stdout", "-l", "deu+eng")
		if err != nil {
			return "", bad("Texterkennung fehlgeschlagen. Bitte ein klareres Bild oder Text verwenden.")
		}
		return strings.TrimSpace(string(data)), nil
	}
	switch {
	case bytes.HasPrefix(raw, []byte("%PDF-")):
		data, e := documentCommand(ctx, raw, 768<<10, "pdftotext", "-layout", "-enc", "UTF-8", "-", "-")
		if e != nil {
			return nil, bad("PDF nicht lesbar. Passwortschutz prüfen oder Dokument in Abschnitte teilen.")
		}
		pages = strings.Split(strings.TrimSuffix(string(data), "\f"), "\f")
		if len(pages) > 250 {
			return nil, bad("Bitte höchstens 250 Seiten pro PDF.")
		}
		for i, s := range pages {
			pages[i] = strings.TrimSpace(s)
			if utf8.RuneCountInString(pages[i]) >= 30 {
				continue
			}
			if len(scanned) >= 12 {
				return nil, bad("Mehr als 12 Scan-Seiten. Bitte das PDF aufteilen oder vorher Texterkennung durchführen.")
			}
			n := strconv.Itoa(i + 1)
			image, e := documentCommand(ctx, raw, 10<<20, "pdftoppm", "-scale-to", "2100", "-singlefile", "-f", n, "-l", n, "-png", "-")
			if e != nil {
				return nil, bad("Scan konnte nicht gelesen werden. Bitte PDF aufteilen.")
			}
			text, e := ocr(image)
			if e != nil {
				return nil, e
			}
			if len(text) > len(pages[i]) {
				pages[i] = text
			}
			scanned = append(scanned, i+1)
		}
	case imageType(raw) != "":
		jpg, e := photo(ctx, raw)
		if e != nil {
			return nil, e
		}
		s, e := ocr(jpg)
		if e != nil {
			return nil, e
		}
		pages = []string{s}
		scanned = []int{1}
	case utf8.Valid(raw) && !bytes.ContainsRune(raw, 0) && len(raw) < 768<<10:
		pages = []string{strings.TrimSpace(string(raw))}
	default:
		return nil, bad("Bitte ein PDF, Foto oder eine UTF-8-Textdatei auswählen.")
	}
	if strings.TrimSpace(strings.Join(pages, "")) == "" {
		return nil, bad("Kein Text erkannt. Bitte ein anderes Dokument verwenden.")
	}
	return object{"pages": pages, "scanned": scanned}, nil
}
