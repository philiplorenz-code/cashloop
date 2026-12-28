package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

type paperItem struct {
	ID, Correspondent    int
	DocumentType         int `json:"document_type"`
	Title, Name, Created string
	Tags                 []int
	Fields               []struct {
		Field int
		Value json.RawMessage
	} `json:"custom_fields"`
}

func paperList(ctx context.Context, p config, path string, params url.Values) ([]paperItem, error) {
	if params == nil {
		params = url.Values{}
	}
	params.Set("page_size", "100")
	var items []paperItem
	for page := 1; page <= 50; page++ {
		// Use only the configured origin. DRF can return absolute next URLs
		// with an internal host if Paperless sits behind a reverse proxy.
		params.Set("page", strconv.Itoa(page))
		req, err := http.NewRequestWithContext(ctx, "GET", p.URL+"/api/"+path+"/?"+params.Encode(), nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Token "+p.Token)
		var result struct {
			Results []paperItem
			Next    string
		}
		if err = fetch(req, &result); err != nil {
			return nil, err
		}
		items = append(items, result.Results...)
		if result.Next == "" {
			return items, nil
		}
		if len(result.Results) == 0 {
			return nil, errors.New("Paperless returned an empty page with a continuation")
		}
	}
	return nil, errors.New("Paperless pagination limit exceeded")
}

func documents(r *request) (any, error) {
	p, err := r.secret(r.db, r.uid, "paper")
	if err != nil {
		return nil, err
	}
	if p.URL == "" {
		return nil, bad("Paperless fehlt.")
	}
	ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
	defer cancel()
	docs, err := paperDocuments(ctx, p)
	if err != nil {
		return nil, bad("Paperless konnte nicht vollständig abgefragt werden. Prüfe Server, Token und Freigaben.")
	}
	return docs, nil
}

func paperDocuments(ctx context.Context, p config) ([]object, error) {
	out := []object{}
	indexes := map[string]map[int]string{}
	var shared int
	for _, path := range []string{"tags", "correspondents", "document_types"} {
		list, err := paperList(ctx, p, path, nil)
		if err != nil {
			return nil, err
		}
		index := map[int]string{}
		for _, item := range list {
			index[item.ID] = item.Name
			if path == "tags" && item.Name == "cashloop" {
				shared = item.ID
			}
		}
		if shared == 0 {
			return out, nil
		}
		indexes[path] = index
	}
	fieldID := 0
	if defs, err := paperList(ctx, p, "custom_fields", nil); err == nil {
		for _, field := range defs {
			if strings.EqualFold(field.Name, "Rechnungsnummer") {
				fieldID = field.ID
				break
			}
		}
	}
	docs, err := paperList(ctx, p, "documents", url.Values{
		"tags__id__all": {strconv.Itoa(shared)}, "truncate_content": {"true"}, "ordering": {"-created,-id"},
	})
	if err != nil {
		return nil, err
	}
	seen := map[int]bool{}
	for _, d := range docs {
		if d.ID < 1 || seen[d.ID] || !slices.Contains(d.Tags, shared) {
			continue
		}
		seen[d.ID] = true
		names := []string{}
		for _, id := range d.Tags {
			if name := indexes["tags"][id]; name != "" {
				names = append(names, name)
			}
		}
		invoice := ""
		if fieldID > 0 {
			for _, v := range d.Fields {
				if v.Field == fieldID {
					json.Unmarshal(v.Value, &invoice)
					invoice = shorten(strings.TrimSpace(invoice), 90)
					break
				}
			}
		}
		out = append(out, object{"id": d.ID, "title": d.Title, "party": indexes["correspondents"][d.Correspondent], "type": indexes["document_types"][d.DocumentType], "day": shorten(d.Created, 10), "tags": names, "invoice": invoice, "url": p.URL + "/documents/" + strconv.Itoa(d.ID) + "/details"})
	}
	return out, nil
}
