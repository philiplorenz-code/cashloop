package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
)

type article struct{ ID, Title, Status, Number, Published string }
type articleRecord struct{ Commissioned, Submitted, Invoice string }

type articleList struct {
	Synced                                    int64
	FirstPublished                            map[string]string
	Records                                   map[string]articleRecord
	Hidden                                    map[string]bool
	Source, StatusField, NumberField, Updated string
	Rev                                       int
	Rows                                      []article
}
type notionSpan struct {
	Plain string `json:"plain_text"`
}
type notionField struct {
	Type           string
	Title          []notionSpan
	Text           []notionSpan `json:"rich_text"`
	Status, Select struct{ Name string }
	Date           struct{ Start string }
}

func notionText(t []notionSpan) string {
	var b strings.Builder
	for _, s := range t {
		b.WriteString(s.Plain)
	}
	return strings.TrimSpace(b.String())
}
func (list *articleList) fetch(ctx context.Context, key string, client *http.Client) error {
	failed := bad("Notion-Abruf unvollständig. Datenquellen-ID, Leserechte und Spalten prüfen.")
	cursor := ""
	seen := map[string]bool{}
	var rows []article
	for page := 0; page < 50; page++ {
		body := object{"page_size": 100}
		if cursor != "" {
			body["start_cursor"] = cursor
		}
		data, _ := json.Marshal(body)
		req, e := http.NewRequestWithContext(ctx, "POST", "https://api.notion.com/v1/data_sources/"+list.Source+"/query", bytes.NewReader(data))
		if e != nil {
			return failed
		}
		req.Header.Set("Authorization", "Bearer "+key)
		req.Header.Set("Notion-Version", "2025-09-03")
		req.Header.Set("Content-Type", "application/json")
		res, e := client.Do(req)
		if e != nil {
			return failed
		}
		raw, e := io.ReadAll(io.LimitReader(res.Body, 8<<20))
		res.Body.Close()
		var batch struct {
			Results []struct {
				ID         string
				Properties map[string]notionField
			}
			More   bool   `json:"has_more"`
			Cursor string `json:"next_cursor"`
		}
		if e != nil || res.StatusCode != 200 || json.Unmarshal(raw, &batch) != nil || batch.Results == nil {
			return failed
		}
		for _, row := range batch.Results {
			fields := row.Properties
			status, num := fields[list.StatusField], fields[list.NumberField]
			if status.Type != "status" && status.Type != "select" || num.Type != "rich_text" || len(num.Text) >= 25 || row.ID == "" || seen[row.ID] {
				return failed
			}
			seen[row.ID] = true
			item := article{ID: row.ID, Number: notionText(num.Text), Status: fallback(status.Status.Name, status.Select.Name)}
			if date := fields["Veröffentlichungsdatum"]; date.Type == "date" {
				day := date.Date.Start
				if stamp, err := time.Parse(time.RFC3339, day); err == nil {
					day = stamp.In(berlin).Format(time.DateOnly)
				}
				if taxDay(day) {
					item.Published = day
				}
			}
			for _, f := range fields {
				if f.Type == "title" {
					item.Title = shorten(notionText(f.Title), 250)
				}
			}
			rows = append(rows, item)
		}
		if !batch.More {
			list.Updated = today()
			list.Synced = time.Now().Unix()
			first := map[string]string{}
			for _, r := range rows {
				if r.Status == "Veröffentlicht" {
					first[r.ID] = fallback(list.FirstPublished[r.ID], list.Updated)
				}
			}
			list.FirstPublished = first
			list.Rows = rows
			return nil
		}
		if batch.Cursor == "" || batch.Cursor == cursor {
			return failed
		}
		cursor = batch.Cursor
		select {
		case <-ctx.Done():
			return failed
		case <-time.After(350 * time.Millisecond):
		}
	}
	return failed
}
func articleAction(r *request) (any, error) {
	var in struct {
		Source, Key, StatusField, NumberField, Page string
		articleRecord
		Rev int
	}
	if r.decode(&in) != nil {
		return nil, invalid
	}
	c, e := r.secret(r.db, r.uid, "articles")
	if e != nil {
		return nil, e
	}
	var list articleList
	if c.Token != "" {
		if e = json.Unmarshal([]byte(c.Token), &list); e != nil {
			return nil, e
		}
	}
	action := r.PathValue("action")
	if action == "load" {
		return list, nil
	}
	if in.Rev != list.Rev {
		return nil, invalid
	}
	switch action {
	case "sync":
		if in.Key != "" {
			if !strings.HasPrefix(r.site, "https://") && !r.local() {
				return nil, bad("Bitte Notion über HTTPS oder lokal verbinden.")
			}
			id, e := uuid.Parse(in.Source)
			if e != nil || !valid(in.Key, 500) || !valid(in.StatusField, 100) || !valid(in.NumberField, 100) {
				return nil, invalid
			}
			c.Access = in.Key
			if list.Source != id.String() {
				if len(list.Records) > 0 {
					return nil, bad("Vor dem Quellenwechsel lokale Artikeldaten prüfen und die bisherige Verbindung ausdrücklich löschen.")
				}
				list = articleList{Source: id.String(), Rev: in.Rev}
			}
			list.StatusField, list.NumberField = in.StatusField, in.NumberField
		}
		if c.Access == "" {
			return nil, invalid
		}
		ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
		defer cancel()
		if e = list.fetch(ctx, c.Access, remote); e != nil {
			return nil, e
		}
	case "hide", "record":
		found := false
		for _, row := range list.Rows {
			if row.ID == in.Page {
				found = true
				break
			}
		}
		if !found {
			return nil, invalid
		}
		if action == "record" {
			in.Invoice = strings.TrimSpace(in.Invoice)
			if !taxDay(in.Commissioned) || !taxDay(in.Submitted) || in.Commissioned > today() || in.Submitted > today() || in.Submitted != "" && in.Commissioned > in.Submitted || in.Invoice != "" && !valid(in.Invoice, 90) {
				return nil, bad("Auftrag und Abgabe müssen in zeitlicher Reihenfolge liegen und dürfen nicht in der Zukunft sein. Rechnungsnummer bis 90 Zeichen.")
			}
			if in.articleRecord == (articleRecord{}) {
				delete(list.Records, in.Page)
			} else {
				if list.Records == nil {
					list.Records = map[string]articleRecord{}
				}
				list.Records[in.Page] = in.articleRecord
			}
			break
		}
		if list.Hidden == nil {
			list.Hidden = map[string]bool{}
		}
		if list.Hidden[in.Page] {
			delete(list.Hidden, in.Page)
		} else {
			list.Hidden[in.Page] = true
		}
	case "clear":
		list = articleList{Rev: in.Rev}
		c.Access = ""
	default:
		return nil, invalid
	}
	e = r.write(func(tx *sql.Tx) error {
		prior, e := r.secret(tx, r.uid, "articles")
		if e != nil {
			return e
		}
		if prior.Token != c.Token {
			return problem{409, "Artikelstand geändert. Bitte neu laden."}
		}
		list.Rev++
		raw, e := json.Marshal(list)
		if e != nil {
			return e
		}
		return r.save(tx, r.uid, "articles", config{Access: c.Access, Token: string(raw)})
	})
	return list, e
}
