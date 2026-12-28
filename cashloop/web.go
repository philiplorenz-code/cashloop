package main

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/base64"
	"net/http"
	"regexp"
	"strings"
)

// The first response contains everything needed to run the app. A VPN or
// content blocker can otherwise leave the HTML shell waiting for a script.
// Only build-time assets are inlined. No user data enters the document.
func webAssets(mux *http.ServeMux) {
	read := func(name string) []byte {
		data, err := assets.ReadFile(name)
		if err != nil {
			panic(err)
		}
		return bytes.ReplaceAll(data, []byte("\r\n"), []byte("\n"))
	}
	index := read("static/index.html")
	var hashes []string
	script := func(source []byte) []byte {
		if bytes.Contains(bytes.ToLower(source), []byte("</script")) {
			panic("unsafe inline script")
		}
		hash := sha256.Sum256(source)
		hashes = append(hashes, "'sha256-"+base64.StdEncoding.EncodeToString(hash[:])+"'")
		return []byte("<script>" + string(source) + "</script>")
	}
	index = bytes.Replace(index, []byte(`<script src="/static/start.js" async></script>`), script(read("static/start.js")), 1)
	// Keep the same order as the unbundled development page.
	for _, group := range []struct {
		pattern string
		js      bool
	}{
		{`<script defer src="/(static/[a-z-]+\.js)"></script>`, true},
		{`<link rel="stylesheet" href="/(static/[a-z-]+\.css)" />`, false},
	} {
		re := regexp.MustCompile(group.pattern)
		var content bytes.Buffer
		for _, match := range re.FindAllSubmatch(index, -1) {
			content.Write(read(string(match[1])))
			content.WriteByte('\n')
		}
		if content.Len() == 0 {
			panic("missing web assets")
		}
		first := true
		index = re.ReplaceAllFunc(index, func([]byte) []byte {
			if !first {
				return nil
			}
			first = false
			if group.js {
				return script(content.Bytes())
			}
			return []byte("<style>" + content.String() + "</style>")
		})
	}
	var compressed bytes.Buffer
	writer := gzip.NewWriter(&compressed)
	writer.Write(index)
	writer.Close()
	shell := func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", h.Get("Content-Security-Policy")+"; script-src "+strings.Join(hashes, " "))
		h.Set("Content-Type", "text/html; charset=utf-8")
		h.Set("Vary", "Accept-Encoding")
		for _, enc := range strings.Split(r.Header.Get("Accept-Encoding"), ",") {
			if strings.TrimSpace(enc) == "gzip" {
				h.Set("Content-Encoding", "gzip")
				w.Write(compressed.Bytes())
				return
			}
		}
		w.Write(index)
	}
	for _, path := range []string{
		"/{$}", "/schnellzugriff", "/freizeitkonto", "/kalender", "/kontenfluesse",
		"/ausgaben", "/eingang", "/rechnungen", "/vermoegen", "/gehalt", "/finanzcheck", "/vorsorge", "/steuern", "/artikel", "/wuensche", "/benachrichtigungen",
	} {
		mux.HandleFunc("GET "+path, shell)
	}
}
