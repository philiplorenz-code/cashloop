package main

import (
	"context"
	"database/sql"
	"math"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"golang.org/x/text/unicode/norm"
)

func (a *app) registerPlanningTools(s *mcp.Server) {
	type liquidity struct {
		Liquid int64 `json:"liquide_mittel_cent" jsonschema:"Verfügbare liquide Mittel einschließlich Rücklagen, in EUR-Cent."`
		Buffer int64 `json:"puffer_cent" jsonschema:"Zusätzlicher Puffer, der nicht für Käufe eingeplant werden soll."`
	}
	registerTool(a, s, "planung_einstellen", "Spielraum für Käufe speichern", "Setzt die liquiden Mittel und den Puffer für die Kaufkraftprognose.", toolMode{write: true, destructive: true},
		func(_ context.Context, uid int, in liquidity) (object, error) {
			if in.Liquid < -1e10 || in.Liquid > 1e10 || in.Buffer < 0 || in.Buffer > 1e7 {
				return nil, invalid
			}
			err := a.write(func(tx *sql.Tx) error {
				if err := updatePref(tx, uid, "$.liquid", float64(in.Liquid)/100); err != nil {
					return err
				}
				return updatePref(tx, uid, "$.buffer", float64(in.Buffer)/100)
			})
			return object{"aktualisiert": err == nil}, err
		})
	type investment struct {
		Start     int64   `json:"startkapital_cent" jsonschema:"Startkapital in EUR-Cent."`
		Rate      int64   `json:"sparrate_monat_cent" jsonschema:"Monatlicher Beitrag in EUR-Cent."`
		Years     int     `json:"jahre" jsonschema:"Anzahl Jahre von 1 bis 80."`
		Return    float64 `json:"rendite_pro_jahr_prozent" jsonschema:"Persönliche Renditeannahme, z. B. 5 für 5 Prozent."`
		Fee       float64 `json:"kosten_pro_jahr_prozent,omitempty" jsonschema:"Annahme für jährliche laufende Kosten."`
		Inflation float64 `json:"inflation_pro_jahr_prozent,omitempty" jsonschema:"Persönliche Inflationsannahme pro Jahr."`
	}
	registerTool(a, s, "sparplan_simulieren", "ETF- und Aktiensparplan simulieren", "Rechnet eine Sparplanannahme mit monatlicher Einzahlung, Kosten und Inflation. An diesem Konto und Depot werden keine Änderungen vorgenommen.", toolMode{},
		func(_ context.Context, _ int, in investment) (object, error) {
			if in.Start < 0 || in.Start > 1e11 || in.Rate < 0 || in.Rate > 1e11 || in.Years < 1 || in.Years > 80 ||
				in.Return < -100 || in.Return > 50 || in.Fee < 0 || in.Fee > 99 || in.Inflation < 0 || in.Inflation > 99 {
				return nil, invalid
			}
			growth := math.Pow((1+in.Return/100)*(1-in.Fee/100), 1.0/12.0)
			balance := float64(in.Start)
			years := []object{}
			for i := 1; i <= in.Years*12; i++ {
				balance = balance*growth + float64(in.Rate)
				if balance > 9e15 {
					return nil, bad("Ergebnis zu groß. Bitte Annahmen prüfen.")
				}
				if i%12 == 0 {
					years = append(years, object{"jahr": i / 12, "depotwert_cent": int64(math.Round(balance)),
						"kaufkraft_heute_cent": int64(math.Round(balance / math.Pow(1+in.Inflation/100, float64(i/12)))),
						"eingezahlt_cent":      in.Start + int64(i)*in.Rate})
				}
			}
			return object{"jahreswerte": years, "annahme": "Simulation mit konstanter Renditeannahme vor Steuern."}, nil
		})
	type accountInput struct {
		Account  string   `json:"konto_id" jsonschema:"Konto-ID aus konten."`
		Tags     []string `json:"gruppen,omitempty" jsonschema:"Neue Liste der Kontogruppen, maximal 8. Weglassen lässt Gruppen unverändert."`
		Favorite *bool    `json:"favorit,omitempty" jsonschema:"true markiert als Favorit, false entfernt den Favoriten."`
	}
	registerTool(a, s, "konto_organisieren", "Kontogruppen und Favoriten ändern", "Ändert die Navigation und Filtergruppen für ein bestehendes Konto.", toolMode{write: true, destructive: true},
		func(ctx context.Context, uid int, in accountInput) (object, error) {
			var exists bool
			if err := a.db.QueryRowContext(ctx, "select exists(select 1 from bookings where uid=? and acct=?)", uid, in.Account).Scan(&exists); err != nil {
				return nil, err
			}
			if !exists || len(in.Tags) > 8 {
				return nil, invalid
			}
			tags := []string{}
			seen := map[string]bool{}
			for _, raw := range in.Tags {
				tag := norm.NFC.String(strings.Join(strings.Fields(raw), " "))
				key := strings.ToLower(tag)
				if !valid(tag, 32) || key == "alle" {
					return nil, invalid
				}
				if !seen[key] {
					tags = append(tags, tag)
				}
				seen[key] = true
			}
			type accountMeta struct {
				Tags     []string `json:"tags"`
				Favorite bool     `json:"favorite"`
			}
			err := a.write(func(tx *sql.Tx) error {
				all, err := readPref(tx, uid, "$.accountMeta", map[string]accountMeta{})
				if err != nil {
					return err
				}
				entry := all[in.Account]
				if in.Tags != nil {
					entry.Tags = tags
				}
				if in.Favorite != nil {
					entry.Favorite = *in.Favorite
				}
				if len(entry.Tags) == 0 && !entry.Favorite {
					delete(all, in.Account)
				} else {
					all[in.Account] = entry
				}
				return updatePref(tx, uid, "$.accountMeta", all)
			})
			return object{"aktualisiert": err == nil}, err
		})
	type codeInput struct {
		Product string `json:"artikelname" jsonschema:"Exakter Artikelname auf einem Bon. Nur wenn der Nutzer ihn selbst genannt hat."`
		Alias   string `json:"codewort" jsonschema:"Neues Codewort. Leere Zeichenkette entfernt es."`
	}
	registerTool(a, s, "codewort_setzen", "Persönliches Codewort speichern", "Speichert oder entfernt ein Codewort für einen Bonartikel. Die Einkaufsanalyse verwendet das Codewort.", toolMode{write: true, destructive: true},
		func(_ context.Context, uid int, in codeInput) (object, error) {
			if !valid(in.Product, 120) || (in.Alias != "" && !valid(in.Alias, 90)) {
				return nil, invalid
			}
			err := a.write(func(tx *sql.Tx) error {
				codes, err := readPref(tx, uid, "$.codes", map[string]string{})
				if err != nil {
					return err
				}
				if in.Alias == "" {
					delete(codes, in.Product)
				} else {
					codes[in.Product] = in.Alias
				}
				return updatePref(tx, uid, "$.codes", codes)
			})
			return object{"aktualisiert": err == nil}, err
		})
	type articleQuery struct {
		periodInput
		pageInput
	}
	registerTool(a, s, "einkaufsartikel", "Bonartikel auswerten", "Summiert Mengen, Kosten und Kauftage pro Artikel und Einheit aus geprüften Bons. Persönliche Codewörter bleiben erhalten.", toolMode{},
		func(ctx context.Context, uid int, in articleQuery) (object, error) {
			period, err := a.mcpPeriod(uid, in.Period)
			if err != nil {
				return nil, err
			}
			limit, offset, err := in.bounds()
			if err != nil {
				return nil, err
			}
			rows, err := a.jsonRows(ctx, `with artikel as (
				select coalesce(c.value,item.value ->> '$.name') as name, item.value ->> '$.unit' as einheit,
				  item.value ->> '$.price' as betrag, item.value ->> '$.quantity' as menge,
				  b.content ->> '$.day' as datum
				 from receipts b join users u on u.id=b.uid, json_each(b.content,'$.items') item
				 left join json_each(u.prefs,'$.codes') c on c.key=item.value ->> '$.name'
				 where b.uid=? and b.content ->> '$.reviewed'=1 and b.content ->> '$.day' like ?
			) select json_object('name',name,'einheit',einheit,'betrag_cent',sum(betrag),'menge',sum(menge),'kauftage',count(distinct datum),'letzter_kauf',max(datum))
			from artikel group by name,einheit order by sum(betrag) desc,name limit ? offset ?`, uid, period+"%", limit+1, offset)
			if err != nil {
				return nil, err
			}
			out := object{"eintraege": rows, "zeitraum": period}
			if len(rows) > limit {
				out["eintraege"] = rows[:limit]
				out["weiter_ab"] = offset + limit
			}
			return out, nil
		})
}
