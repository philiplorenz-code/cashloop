package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"strings"

	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type wishRecord struct {
	ID          string   `json:"id,omitempty"`
	Name        string   `json:"name"`
	Price       *float64 `json:"price"`
	Fee         float64  `json:"fee"`
	Due         int      `json:"due"`
	URL         string   `json:"url,omitempty"`
	Note        string   `json:"note,omitempty"`
	PurchasedAt string   `json:"purchasedAt,omitempty"`
}

type wishFields struct {
	Name  *string `json:"name,omitempty" jsonschema:"Name des Wunsches."`
	Price *int64  `json:"preis_cent,omitempty" jsonschema:"Preis in EUR-Cent. 0 bedeutet Preis offen."`
	Fee   *int64  `json:"folgekosten_monat_cent,omitempty" jsonschema:"Monatliche Folgekosten in EUR-Cent."`
	Due   *int    `json:"ziel_in_monaten,omitempty" jsonschema:"Zielmonat ab heute, 1 bis 12."`
	URL   *string `json:"produktlink,omitempty" jsonschema:"HTTP- oder HTTPS-Link, leer entfernt einen vorhandenen Link."`
	Note  *string `json:"notiz,omitempty" jsonschema:"Notiz mit maximal 500 Zeichen."`
}

func (w *wishRecord) change(in wishFields) error {
	if in.Name != nil {
		w.Name = strings.TrimSpace(*in.Name)
	}
	if !valid(w.Name, 180) {
		return bad("Einen Namen mit maximal 180 Zeichen angeben.")
	}
	if in.Price != nil {
		if *in.Price < 0 || *in.Price > 100000000 {
			return invalid
		}
		w.Price = nil
		if *in.Price > 0 {
			euro := float64(*in.Price) / 100
			w.Price = &euro
		}
	}
	if in.Fee != nil {
		if *in.Fee < 0 || *in.Fee > 10000000 {
			return invalid
		}
		w.Fee = float64(*in.Fee) / 100
	}
	if in.Due != nil {
		if *in.Due < 1 || *in.Due > 12 {
			return invalid
		}
		w.Due = *in.Due
	}
	if in.URL != nil {
		w.URL = strings.TrimSpace(*in.URL)
		if w.URL != "" {
			u, err := url.Parse(w.URL)
			if err != nil || !valid(w.URL, 600) || u.Hostname() == "" || u.User != nil || (u.Scheme != "https" && u.Scheme != "http") {
				return bad("Ungültiger Produktlink.")
			}
		}
	}
	if in.Note != nil {
		w.Note = strings.TrimSpace(*in.Note)
		if w.Note != "" && !valid(w.Note, 500) {
			return invalid
		}
	}
	return nil
}

func (w wishRecord) result() object {
	var cents *int64
	if w.Price != nil {
		v := int64(math.Round(*w.Price * 100))
		cents = &v
	}
	return object{"id": w.ID, "name": w.Name, "preis_cent": cents, "folgekosten_monat_cent": int64(math.Round(w.Fee * 100)),
		"ziel_in_monaten": w.Due, "produktlink": w.URL, "notiz": w.Note, "gekauft_am": w.PurchasedAt}
}

func wishRecords(q queryer, uid int) ([]wishRecord, error) {
	var rev int
	var raw string
	if err := q.QueryRow("select rev,coalesce(json_extract(prefs,'$.wishes'),'[]') from users where id=?", uid).Scan(&rev, &raw); err != nil {
		return nil, err
	}
	list := []wishRecord{}
	err := json.Unmarshal([]byte(raw), &list)
	for i := range list {
		if list[i].ID == "" {
			list[i].ID = fmt.Sprintf("liste-%d-%d", rev, i)
		}
	}
	return list, err
}

func (a *app) registerWishlist(server *mcp.Server) {
	registerTool(a, server, "wunschliste", "Wunschliste lesen", "Zeigt geplante Käufe, Preise, Produktlinks und gekaufte Wünsche. Verwende die IDs für Änderungen.", toolMode{},
		func(_ context.Context, uid int, in pageInput) (object, error) {
			list, err := wishRecords(a.db, uid)
			if err != nil {
				return nil, err
			}
			out := make([]object, 0, len(list))
			for _, item := range list {
				out = append(out, item.result())
			}
			return jsonPage(out, in)
		})
	type newWish struct {
		wishFields
		Name string `json:"name" jsonschema:"Name des neuen Wunsches."`
	}
	registerTool(a, server, "wunsch_hinzufuegen", "Wunsch hinzufügen", "Speichert eine Kaufidee. Ein Preis ist optional. Führt keinen Kauf aus.", toolMode{write: true},
		func(_ context.Context, uid int, in newWish) (object, error) {
			item := wishRecord{ID: uuid.NewString(), Due: 6, Name: strings.TrimSpace(in.Name)}
			if err := item.change(in.wishFields); err != nil {
				return nil, err
			}
			err := a.mutateWishes(uid, func(list []wishRecord) ([]wishRecord, error) { return append(list, item), nil })
			return item.result(), err
		})
	type wishEdit struct {
		ID string `json:"id" jsonschema:"ID aus dem Werkzeug wunschliste."`
		wishFields
	}
	registerTool(a, server, "wunsch_bearbeiten", "Wunsch bearbeiten", "Ändert die angegebenen Wunschfelder. Andere Felder bleiben erhalten.", toolMode{write: true, destructive: true},
		func(_ context.Context, uid int, in wishEdit) (object, error) {
			return a.changeWish(uid, in.ID, func(w *wishRecord) error { return w.change(in.wishFields) })
		})
	type wishState struct {
		ID     string `json:"id" jsonschema:"ID aus dem Werkzeug wunschliste."`
		Bought bool   `json:"gekauft" jsonschema:"true markiert gekauft, false öffnet den Wunsch wieder."`
	}
	registerTool(a, server, "wunsch_kaufstatus", "Wunschstatus ändern", "Markiert einen Wunsch als gekauft oder öffnet ihn wieder. Schreibt keine Bankbuchung.", toolMode{write: true, destructive: true},
		func(_ context.Context, uid int, in wishState) (object, error) {
			return a.changeWish(uid, in.ID, func(w *wishRecord) error {
				if in.Bought {
					if w.PurchasedAt == "" {
						w.PurchasedAt = today()
					}
				} else {
					w.PurchasedAt = ""
				}
				return nil
			})
		})
	type wishID struct {
		ID string `json:"id" jsonschema:"ID aus dem Werkzeug wunschliste."`
	}
	registerTool(a, server, "wunsch_priorisieren", "Wunsch vorziehen", "Setzt einen offenen Wunsch an die erste Stelle der Kaufliste.", toolMode{write: true, destructive: true},
		func(_ context.Context, uid int, in wishID) (object, error) {
			err := a.mutateWishes(uid, func(list []wishRecord) ([]wishRecord, error) {
				for i, w := range list {
					if w.ID == in.ID && w.PurchasedAt == "" {
						copy(list[1:i+1], list[:i])
						list[0] = w
						return list, nil
					}
				}
				return nil, bad("Offener Wunsch fehlt. Liste neu abrufen.")
			})
			return object{"aktualisiert": err == nil}, err
		})
	registerTool(a, server, "wunsch_loeschen", "Wunsch löschen", "Entfernt einen Wunsch dauerhaft. Nur auf ausdrückliche Anweisung verwenden.", toolMode{write: true, destructive: true},
		func(_ context.Context, uid int, in wishID) (object, error) {
			err := a.mutateWishes(uid, func(list []wishRecord) ([]wishRecord, error) {
				for i, v := range list {
					if v.ID == in.ID {
						return append(list[:i], list[i+1:]...), nil
					}
				}
				return nil, bad("Wunsch fehlt. Liste neu abrufen.")
			})
			return object{"geloescht": err == nil}, err
		})
}

func (a *app) mutateWishes(uid int, mutate func([]wishRecord) ([]wishRecord, error)) error {
	return a.write(func(tx *sql.Tx) error {
		list, err := wishRecords(tx, uid)
		if err != nil {
			return err
		}
		list, err = mutate(list)
		if err != nil {
			return err
		}
		for i := range list {
			if strings.HasPrefix(list[i].ID, "liste-") {
				list[i].ID = uuid.NewString()
			}
		}
		return updatePref(tx, uid, "$.wishes", list)
	})
}

func (a *app) changeWish(uid int, id string, change func(*wishRecord) error) (object, error) {
	var item wishRecord
	err := a.mutateWishes(uid, func(list []wishRecord) ([]wishRecord, error) {
		for i, v := range list {
			if v.ID != id {
				continue
			}
			if err := change(&v); err != nil {
				return nil, err
			}
			if strings.HasPrefix(v.ID, "liste-") {
				v.ID = uuid.NewString()
			}
			item = v
			list[i] = v
			return list, nil
		}
		return nil, bad("Wunsch fehlt. Liste neu abrufen.")
	})
	return item.result(), err
}
