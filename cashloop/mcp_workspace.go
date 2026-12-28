package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type receiptInput struct {
	pageInput
	Query string `json:"suche,omitempty" jsonschema:"Händlername oder Belegdatum."`
	ID    string `json:"id,omitempty" jsonschema:"Bei einer Beleg-ID auch geprüfte Artikel anzeigen."`
}

func (a *app) mcpReceipts(ctx context.Context, uid int, in receiptInput) (object, error) {
	if in.ID == "" {
		limit, offset, err := in.bounds()
		if err != nil {
			return nil, err
		}
		rows, err := a.jsonRows(ctx, `select json_object('id',id,'haendler',content ->> '$.party','datum',content ->> '$.day',
		 'summe_cent',content ->> '$.total','geprueft',content -> '$.reviewed','buchung_id',booking)
		 from receipts where uid=? and instr(lower(coalesce(content ->> '$.party','') || ' ' || coalesce(content ->> '$.day','')),lower(?))>0
		 order by rowid desc limit ? offset ?`, uid, in.Query, limit+1, offset)
		if err != nil {
			return nil, err
		}
		res := object{"eintraege": rows}
		if len(rows) > limit {
			res["eintraege"] = rows[:limit]
			res["weiter_ab"] = offset + limit
		}
		return res, nil
	}
	var raw string
	var booking sql.NullString
	err := a.db.QueryRowContext(ctx, "select content,booking from receipts where uid=? and id=?", uid, in.ID).Scan(&raw, &booking)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, problem{404, "Bon fehlt."}
	}
	if err != nil {
		return nil, err
	}
	var doc receipt
	if err := json.Unmarshal([]byte(raw), &doc); err != nil {
		return nil, err
	}
	out := object{"id": in.ID, "haendler": doc.Party, "datum": doc.Day, "summe_cent": doc.Total, "geprueft": doc.Reviewed}
	if booking.Valid {
		out["buchung_id"] = booking.String
	}
	if doc.Reviewed {
		codes, err := readPref(a.db, uid, "$.codes", map[string]string{})
		if err != nil {
			return nil, err
		}
		for i := range doc.Items {
			if alias := codes[doc.Items[i].Name]; alias != "" {
				doc.Items[i].Name = alias
			}
		}
		out["artikel"] = doc.Items
	}
	return out, nil
}

type chatFile struct {
	URL  string `json:"download_url"`
	ID   string `json:"file_id"`
	MIME string `json:"mime_type,omitempty"`
	Name string `json:"file_name,omitempty"`
}

func chatFileURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || len(raw) > 6000 || u.Scheme != "https" || u.User != nil || u.Fragment != "" || u.Port() != "" {
		return nil, bad("Verwende einen direkt in ChatGPT angehängten Datei-Upload.")
	}
	host := strings.ToLower(u.Hostname())
	if !strings.HasSuffix(host, ".oaiusercontent.com") {
		return nil, bad("Diese Downloadadresse gehört nicht zu einem unterstützten ChatGPT-Dateiupload.")
	}
	return u, nil
}

func (a *app) mcpImport(ctx context.Context, uid int, file chatFile) (object, error) {
	target, err := chatFileURL(file.URL)
	if err != nil {
		return nil, err
	}
	if !valid(file.ID, 200) {
		return nil, invalid
	}
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", target.String(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := remote.Do(req)
	if err != nil {
		return nil, bad("ChatGPT-Datei konnte nicht geladen werden.")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 || resp.ContentLength > maxFile {
		return nil, bad("Datei nicht verfügbar oder größer als 16 MB.")
	}
	h := (&http.Request{Body: resp.Body, ContentLength: -1}).WithContext(ctx)
	return endpointObject(upload(&request{app: a, Request: h, uid: uid, site: a.origin}))
}

func (a *app) registerWorkspaceTools(server *mcp.Server) {
	registerTool(a, server, "profil", "Verknüpftes Cashloop-Konto", "Zeigt den Benutzernamen des mit ChatGPT verknüpften Cashloop-Profils.", toolMode{meta: mcp.Meta{"openai/profile": true}},
		func(ctx context.Context, uid int, _ noInput) (object, error) {
			var name string
			err := a.db.QueryRowContext(ctx, "select name from users where id=?", uid).Scan(&name)
			return object{"id": strconv.Itoa(uid), "name": name}, err
		})
	type fileInput struct {
		File chatFile `json:"datei" jsonschema:"Direkt an ChatGPT angehängte Finanzguru-XLSX oder ein Bonfoto."`
	}
	registerTool(a, server, "datei_importieren", "Finanzguru-Datei oder Bon importieren", "Importiert eine in ChatGPT angehängte Finanzguru-XLSX oder ein Bonfoto. Nutzt dieselbe Verarbeitung und Kassenzettel-Zuordnung wie Cashloop.", toolMode{write: true, destructive: true, external: true, meta: mcp.Meta{"openai/fileParams": []string{"datei"}}},
		func(ctx context.Context, uid int, in fileInput) (object, error) {
			return a.mcpImport(ctx, uid, in.File)
		})
	registerTool(a, server, "kassenzettel", "Kassenzettel lesen", "Listet Bons mit Datum, Betrag und Buchungszuordnung. Eine Beleg-ID liefert zusätzlich geprüfte Artikel. Persönliche Codewörter ersetzen die Originalnamen.", toolMode{}, a.mcpReceipts)
	type receiptMatch struct {
		ID      string `json:"id" jsonschema:"Beleg-ID aus kassenzettel."`
		Booking string `json:"buchung_id,omitempty" jsonschema:"Bei manueller Zuordnung ID einer Buchung mit passendem Betrag."`
		Mode    string `json:"modus" jsonschema:"auto, manual oder none."`
	}
	registerTool(a, server, "kassenzettel_zuordnen", "Kassenzettel zuordnen", "Schaltet einen bereits geprüften Bon auf automatische, manuelle oder keine Buchungszuordnung um.", toolMode{write: true, destructive: true},
		func(ctx context.Context, uid int, in receiptMatch) (object, error) {
			var raw string
			err := a.db.QueryRowContext(ctx, "select content from receipts where uid=? and id=?", uid, in.ID).Scan(&raw)
			if errors.Is(err, sql.ErrNoRows) {
				return nil, bad("Bon fehlt.")
			}
			if err != nil {
				return nil, err
			}
			var doc receipt
			if err = json.Unmarshal([]byte(raw), &doc); err != nil {
				return nil, err
			}
			if !doc.Reviewed {
				return nil, bad("Diesen Bon zuerst in Cashloop prüfen.")
			}
			doc.MatchMode = in.Mode
			doc.Booking = nil
			if in.Mode == "manual" {
				doc.Booking = &in.Booking
			}
			h := (&http.Request{}).WithContext(ctx)
			h.SetPathValue("key", in.ID)
			return updateReceipt(&request{app: a, Request: h, uid: uid}, doc, raw)
		})
	type textPage struct {
		pageInput
		Query string `json:"suche,omitempty" jsonschema:"Optionaler Teil eines Namens oder Titels."`
	}
	registerTool(a, server, "paperless_dokumente", "Paperless-Dokumente suchen", "Listet für Cashloop freigegebene Dokumente aus deinem verbundenen Paperless-Archiv. Filter nach Titel oder Kontakt möglich.", toolMode{external: true},
		func(ctx context.Context, uid int, in textPage) (object, error) {
			v, err := a.callEndpoint(ctx, uid, documents, nil, nil)
			if err != nil {
				return nil, err
			}
			list := []object{}
			for _, doc := range v.([]object) {
				if containsText(jsonText(doc["title"])+" "+jsonText(doc["party"]), in.Query) {
					list = append(list, doc)
				}
			}
			return jsonPage(list, in.pageInput)
		})
	registerTool(a, server, "automatisierungen", "Automatisierungen prüfen", "Zeigt die letzten Cashloop-Synchronisierungen und ihren Status.", toolMode{},
		func(ctx context.Context, uid int, _ noInput) (object, error) {
			return endpointObject(a.callEndpoint(ctx, uid, workflowStatus, nil, nil))
		})
	type syncInput struct {
		Source string `json:"quelle" jsonschema:"bunq oder paperless. Die Verbindung muss bereits in Cashloop eingerichtet sein."`
	}
	registerTool(a, server, "synchronisierung_starten", "Synchronisierung starten", "Startet einen bunq- oder Paperless-Import über eine bestehende Verbindung. Löst keine Überweisung aus.", toolMode{write: true, external: true},
		func(ctx context.Context, uid int, in syncInput) (object, error) {
			return endpointObject(a.callEndpoint(ctx, uid, queueWorkflow, nil, map[string]string{"kind": in.Source}))
		})
	registerTool(a, server, "rechnungen", "Ausgangsrechnungen lesen", "Zeigt importierte Ausgangsrechnungen mit Bruttobetrag, Fälligkeit, offenen Beträgen laut Export und zugeordneten Buchungen. Geldfelder sind EUR-Cent.", toolMode{},
		func(_ context.Context, uid int, in pageInput) (object, error) {
			return a.prefList(uid, "$.invoices", in)
		})
	type invoiceInput struct {
		Items []invoiceRecord `json:"rechnungen" jsonschema:"Ausgangsrechnungen. gross und open sind EUR-Cent, day und due sind ISO-Daten."`
	}
	registerTool(a, server, "rechnungen_importieren", "Ausgangsrechnungen importieren", "Übernimmt strukturierte Ausgangsrechnungen aus dem Lexware-Export über die vorhandene Importprüfung.", toolMode{write: true, destructive: true},
		func(ctx context.Context, uid int, in invoiceInput) (object, error) {
			var rev int
			if err := a.db.QueryRowContext(ctx, "select rev from users where id=?", uid).Scan(&rev); err != nil {
				return nil, err
			}
			return endpointObject(a.callEndpoint(ctx, uid, importInvoiceWorkflow, object{"Rev": rev, "Items": in.Items}, nil))
		})
	type depotInput struct {
		pageInput
		Type string `json:"ansicht" jsonschema:"positionen, transaktionen oder ausschuettungen. Importierte Trade-Republic-Bestände ergeben sich aus den Transaktionen."`
	}
	registerTool(a, server, "depot", "Depot lesen", "Zeigt manuelle Positionen, Trade-Republic-Transaktionen oder manuelle Ausschüttungen. Beträge in den Depoteinträgen sind EUR.", toolMode{},
		func(_ context.Context, uid int, in depotInput) (object, error) {
			path := map[string]string{"positionen": "$.portfolio.positions", "transaktionen": "$.portfolio.trades", "ausschuettungen": "$.portfolio.dividends"}[in.Type]
			if path == "" {
				return nil, invalid
			}
			return a.prefList(uid, path, in.pageInput)
		})
	registerTool(a, server, "depot_kurse", "Depotkurse lesen", "Liest vorhandene Kursreihen für das eigene Depot. Historische Marktpreise können fehlen.", toolMode{},
		func(_ context.Context, uid int, _ noInput) (object, error) {
			return endpointObject(a.quotesFor(uid, false))
		})
	registerTool(a, server, "nebengeschaeft", "Gewerbe und Rücklage auswerten", "Liefert Gewerbeumsatz, Kosten und deine hinterlegte Rücklagenannahme für einen Monat.", toolMode{},
		func(ctx context.Context, uid int, in periodInput) (object, error) {
			out, err := a.mcpSummary(ctx, uid, ledgerInput{periodInput: in}, true)
			if err != nil {
				return nil, err
			}
			plan, err := a.planningPrefs(uid)
			if err != nil {
				return nil, err
			}
			target := reserveCents(out["saldo_cent"].(int64), plan.Rate)
			out["ruecklagenziel_cent"] = target
			out["reserviert_cent"] = euroCents(plan.Held)
			out["noch_offen_cent"] = max(0, target-euroCents(plan.Held))
			return out, nil
		})
	type reservesInput struct {
		Rate float64 `json:"satz_prozent" jsonschema:"Persönliche Planannahme, 0 bis 100 Prozent."`
		Held int64   `json:"reserviert_cent" jsonschema:"Bereits beiseitegelegter Betrag in EUR-Cent."`
	}
	registerTool(a, server, "ruecklage_einstellen", "Steuerrücklage einstellen", "Speichert die persönliche Rücklagenannahme und den reservierten Betrag. Berechnet keine Steuer.", toolMode{write: true, destructive: true},
		func(_ context.Context, uid int, in reservesInput) (object, error) {
			if in.Rate < 0 || in.Rate > 100 || in.Held < 0 || in.Held > 5000000 {
				return nil, invalid
			}
			err := a.write(func(tx *sql.Tx) error {
				if err := updatePref(tx, uid, "$.rate", in.Rate); err != nil {
					return err
				}
				return updatePref(tx, uid, "$.held", float64(in.Held)/100)
			})
			return object{"aktualisiert": err == nil}, err
		})
	registerTool(a, server, "freizeitkonto", "Freizeitkonto auswerten", "Zeigt Ausgaben, Budget und als Umbuchung erfasste Zuflüsse für das gewählte Freizeitkonto.", toolMode{},
		func(ctx context.Context, uid int, in periodInput) (object, error) {
			setup, err := readPref(a.db, uid, "$.leisure", struct {
				Acct   string
				Budget *int64
			}{})
			if err != nil {
				return nil, err
			}
			if setup.Acct == "" {
				return nil, bad("Lege dein Freizeitkonto zuerst unter Kontowerkzeuge fest.")
			}
			query := ledgerInput{periodInput: in, Account: setup.Acct}
			out, err := a.mcpSummary(ctx, uid, query, false)
			if err != nil {
				return nil, err
			}
			query.Kind = "einnahmen"
			filter, args, err := a.filteredLedger(uid, query, true)
			if err != nil {
				return nil, err
			}
			var incoming, count int64
			if err = a.db.QueryRowContext(ctx, "select coalesce(sum(b.amount),0),count(*) "+filter, args...).Scan(&incoming, &count); err != nil {
				return nil, err
			}
			out["konto_id"], out["budget_cent"], out["umbuchungen_eingang_cent"], out["umbuchungen_eingang_anzahl"] = setup.Acct, setup.Budget, incoming, count
			return out, nil
		})
	type leisureInput struct {
		Account string `json:"konto_id" jsonschema:"Konto-ID aus konten."`
		Budget  *int64 `json:"budget_cent,omitempty" jsonschema:"Monatsbudget in EUR-Cent. Ohne Budget ist es offen."`
	}
	registerTool(a, server, "freizeitkonto_einstellen", "Freizeitkonto festlegen", "Wählt das Freizeitkonto und speichert das Monatsbudget.", toolMode{write: true, destructive: true},
		func(ctx context.Context, uid int, in leisureInput) (object, error) {
			var exists bool
			if err := a.db.QueryRowContext(ctx, "select exists(select 1 from bookings where uid=? and acct=?)", uid, in.Account).Scan(&exists); err != nil {
				return nil, err
			}
			if !exists || (in.Budget != nil && (*in.Budget < 0 || *in.Budget > 100000000)) {
				return nil, invalid
			}
			return a.changePref(uid, "$.leisure", object{"acct": in.Account, "budget": in.Budget})
		})
	registerTool(a, server, "kaufkraft_prognose", "Kaufkraft simulieren", "Simuliert die nächsten 12 Monate auf Basis von Rücklagen, vergangenen Überschüssen und offenen Wünschen mit Preis.", toolMode{}, a.mcpForecast)
	registerTool(a, server, "kontakte", "Zahlungskontakte lesen", "Gruppiert gebuchte Zahlungen nach dem korrigierten Namen der Gegenpartei.", toolMode{},
		func(ctx context.Context, uid int, in ledgerInput) (object, error) {
			limit, offset, err := in.bounds()
			if err != nil {
				return nil, err
			}
			filter, args, err := a.filteredLedger(uid, in, false)
			if err != nil {
				return nil, err
			}
			items, err := a.jsonRows(ctx, `select json_object('name',coalesce(e.party,b.party),'anzahl',count(*),
			  'letzte_buchung',max(b.day),'einnahmen_cent',sum(max(b.amount,0)),'ausgaben_cent',sum(max(-b.amount,0))) `+
				filter+` group by coalesce(e.party,b.party) order by count(*) desc,coalesce(e.party,b.party) limit ? offset ?`, append(args, limit+1, offset)...)
			if err != nil {
				return nil, err
			}
			result := object{"eintraege": items}
			if len(items) > limit {
				result["eintraege"] = items[:limit]
				result["weiter_ab"] = offset + limit
			}
			return result, nil
		})
	registerTool(a, server, "essen_auswerten", "Essen und Einkäufe auswerten", "Zeigt Häufigkeit und Ausgaben für Lieferdienst, Restaurants und Lebensmittel im Budgetzeitraum.", toolMode{},
		func(ctx context.Context, uid int, in periodInput) (object, error) {
			filter, args, err := a.filteredLedger(uid, ledgerInput{periodInput: in}, false)
			if err != nil {
				return nil, err
			}
			v, err := a.jsonRows(ctx, `select json_object('kategorie',coalesce(e.category,b.category),'buchungen',count(*),'ausgaben_cent',sum(-b.amount)) `+
				filter+` and b.amount<0 and coalesce(e.category,b.category) in ('Lieferservice','Restaurants','Lebensmittel')
			 group by coalesce(e.category,b.category) order by sum(-b.amount) desc`, args...)
			return object{"eintraege": v, "hinweis": "Gezählt werden Buchungen in den drei genannten Kategorien."}, err
		})
}

func jsonText(v any) string { s, _ := v.(string); return s }

type purchasePrefs struct {
	Rate, Held, Buffer float64
	Liquid             *float64
	Wishes             []wishRecord
}

func (a *app) planningPrefs(uid int) (purchasePrefs, error) {
	var raw []byte
	var p purchasePrefs
	err := a.db.QueryRow("select prefs from users where id=?", uid).Scan(&raw)
	if err == nil {
		err = json.Unmarshal(raw, &p)
	}
	return p, err
}

func euroCents(euro float64) int64 { return int64(math.Round(euro * 100)) }
func reserveCents(net int64, rate float64) int64 {
	return int64(math.Round(float64(max(0, net)) * rate / 100))
}

type forecastInput struct {
	Cautious   bool  `json:"vorsichtig,omitempty" jsonschema:"Nutzt das untere Viertel früherer Monatsüberschüsse statt des Durchschnitts."`
	Unexpected int64 `json:"einmalige_ausgabe_cent,omitempty" jsonschema:"Optionale ungeplante Ausgabe heute in EUR-Cent."`
}

func (a *app) mcpForecast(ctx context.Context, uid int, in forecastInput) (object, error) {
	if in.Unexpected < 0 || in.Unexpected > 1e10 {
		return nil, invalid
	}
	p, err := a.planningPrefs(uid)
	if err != nil {
		return nil, err
	}
	if p.Liquid == nil {
		return nil, bad("Trage unter Planung zuerst deine liquiden Mittel ein.")
	}
	lastPeriod, err := a.mcpPeriod(uid, "")
	if err != nil {
		return nil, err
	}
	rows, err := a.db.QueryContext(ctx, `select `+budgetMonth+` as m,sum(b.amount),sum(case when coalesce(e.role,'Privat')<>'Privat' then b.amount else 0 end)
	 `+mcpLedger+` where b.uid=? and b.day<=? and `+mcpPosted+` and m<=? group by m order by m desc limit 13`, uid, today(), today()[:7])
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var budgets []int64
	var target int64
	for rows.Next() {
		var m string
		var net, business int64
		if err := rows.Scan(&m, &net, &business); err != nil {
			return nil, err
		}
		reserve := reserveCents(business, p.Rate)
		if m == lastPeriod {
			target = reserve
		}
		if m < today()[:7] && len(budgets) < 12 {
			budgets = append(budgets, net-reserve)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(budgets) == 0 {
		return nil, bad("Für die Prognose fehlt mindestens ein früherer Monat mit Buchungen.")
	}
	return projectWishes(p, budgets, target, in), nil
}

func projectWishes(p purchasePrefs, budgets []int64, target int64, in forecastInput) object {
	var total int64
	for _, v := range budgets {
		total += v
	}
	monthly := int64(math.Round(float64(total) / float64(len(budgets))))
	if in.Cautious {
		slices.Sort(budgets)
		monthly = budgets[(len(budgets)-1)/4]
	}
	initial := euroCents(*p.Liquid) - euroCents(p.Buffer) - max(euroCents(p.Held), target) - in.Unexpected
	balance, fees := initial, int64(0)
	var open []wishRecord
	for _, wish := range p.Wishes {
		if wish.PurchasedAt == "" && wish.Price != nil && *wish.Price > 0 {
			open = append(open, wish)
		}
	}
	purchases := []object{}
	months := []object{}
	i := 0
	for m := 1; m <= 12; m++ {
		balance += monthly - fees
		for i < len(open) {
			w := open[i]
			price, fee := euroCents(*w.Price), euroCents(w.Fee)
			if balance < price+fee {
				break
			}
			balance -= price + fee
			fees += fee
			purchases = append(purchases, object{"name": w.Name, "monat": m, "preis_cent": price})
			i++
		}
		months = append(months, object{"monat": m, "frei_cent": balance, "ohne_wuensche_cent": initial + int64(m)*monthly})
	}
	return object{"start_cent": initial, "monatlich_cent": monthly, "datenmonate": len(budgets), "monate": months,
		"finanzierbare_wuensche": purchases, "geplante_wuensche": len(open)}
}
