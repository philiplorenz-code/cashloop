package main

import (
	"context"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const mcpLedger = ledger + `
 left join booking_details d on b.uid=d.uid and b.id=d.id
 left join bookings p on b.uid=p.uid and b.parent=p.id
 left join edits pe on p.uid=pe.uid and p.id=pe.id`
const mcpBank = `coalesce(nullif(u.prefs ->> ('$."bankNames"."'||b.acct||'"'),''),nullif(d.bank,''),'Bank unbekannt')`
const mcpPosted = `b.original=0 and coalesce(e.transfer,b.transfer,0)=0 and coalesce(pe.transfer,p.transfer,0)=0`

type periodInput struct {
	Period string `json:"zeitraum,omitempty" jsonschema:"Budgetmonat YYYY-MM oder Jahr YYYY. Standard ist der letzte Monat mit Daten."`
}

func (a *app) mcpPeriod(uid int, period string) (string, error) {
	if period == "" {
		err := a.db.QueryRow(`select coalesce(max(case when (`+budgetMonth+`)>? then substr(b.day,1,7) else (`+budgetMonth+`) end),?)
		  `+mcpLedger+` where b.uid=? and b.day<=? and `+mcpPosted, today()[:7], today()[:7], uid, today()).Scan(&period)
		return period, err
	}
	layout := "2006-01"
	if len(period) == 4 {
		layout = "2006"
	}
	if _, err := time.Parse(layout, period); err != nil {
		return "", bad("Zeitraum als YYYY-MM oder YYYY angeben.")
	}
	return period, nil
}

type ledgerInput struct {
	periodInput
	pageInput
	Query    string `json:"suche,omitempty" jsonschema:"Teil des Namens, Verwendungszwecks oder der Kategorie."`
	Category string `json:"kategorie,omitempty" jsonschema:"Exakter Kategoriename, optional."`
	Account  string `json:"konto_id,omitempty" jsonschema:"Optionale Konto-ID aus konten."`
	Bank     string `json:"bank,omitempty" jsonschema:"Optionaler Bankname aus konten."`
	Kind     string `json:"art,omitempty" jsonschema:"alle, einnahmen oder ausgaben."`
}

func (a *app) filteredLedger(uid int, in ledgerInput, transfer bool) (string, []any, error) {
	m, err := a.mcpPeriod(uid, in.Period)
	if err != nil {
		return "", nil, err
	}
	filter := mcpLedger + ` where b.uid=? and b.day<=? and ` + budgetMonth + ` like ?`
	args := []any{uid, today(), m + "%"}
	if transfer {
		filter += ` and b.original=0 and coalesce(e.transfer,b.transfer,0)=1`
	} else {
		filter += ` and ` + mcpPosted
	}
	switch in.Kind {
	case "", "alle":
	case "einnahmen":
		filter += ` and b.amount>0`
	case "ausgaben":
		filter += ` and b.amount<0`
	default:
		return "", nil, invalid
	}
	for _, choice := range []struct{ value, column string }{{in.Account, "b.acct"}, {in.Bank, mcpBank}, {in.Category, "coalesce(e.category,b.category)"}} {
		if choice.value != "" {
			if !valid(choice.value, 240) {
				return "", nil, invalid
			}
			filter += " and " + choice.column + "=?"
			args = append(args, choice.value)
		}
	}
	if in.Query != "" {
		if !valid(in.Query, 200) {
			return "", nil, invalid
		}
		filter += ` and instr(lower(coalesce(e.party,b.party,'')||' '||coalesce(d.purpose,'')||' '||coalesce(e.category,b.category,'')),lower(?))>0`
		args = append(args, in.Query)
	}
	return filter, args, nil
}

func (a *app) ledgerList(ctx context.Context, uid int, in ledgerInput, kind string) (object, error) {
	limit, offset, err := in.bounds()
	if err != nil {
		return nil, err
	}
	filter, args, err := a.filteredLedger(uid, in, kind == "transfer")
	if err != nil {
		return nil, err
	}
	if kind == "standing" {
		filter += ` and (lower(coalesce(d.kind,'')) like '%dauerauftrag%' or nullif(d.cadence,'') is not null)`
	}
	items, err := a.jsonRows(ctx, `select json_object('id',b.id,'datum',b.day,'budgetmonat',`+budgetMonth+`,
	 'konto_id',b.acct,'konto',b.account,'bank',`+mcpBank+`,'betrag_cent',b.amount,
	 'kontakt',coalesce(e.party,b.party),'kategorie',coalesce(e.category,b.category),
	 'rolle',coalesce(e.role,'Privat'),'zweck',coalesce(d.purpose,''),'buchungsart',coalesce(d.kind,''),
	 'gegenkonto_id',coalesce(d.counter_acct,''),'intervall',coalesce(d.cadence,''))
	 `+filter+` order by b.day desc,b.rowid desc limit ? offset ?`, append(args, limit+1, offset)...)
	if err != nil {
		return nil, err
	}
	result := object{"eintraege": items}
	if len(items) > limit {
		result["eintraege"] = items[:limit]
		result["weiter_ab"] = offset + limit
	}
	if kind == "transfer" {
		result["hinweis"] = "Einzelne Buchungsseiten der Umbuchungen. Gegenkonto nur soweit importiert."
	}
	return result, nil
}

func (a *app) mcpSummary(ctx context.Context, uid int, in ledgerInput, business bool) (object, error) {
	period, err := a.mcpPeriod(uid, in.Period)
	if err != nil {
		return nil, err
	}
	in.Period = period
	filter, args, err := a.filteredLedger(uid, in, false)
	if err != nil {
		return nil, err
	}
	if business {
		filter += ` and coalesce(e.role,'Privat')<>'Privat'`
	}
	var income, out, count int64
	if err := a.db.QueryRowContext(ctx, `select coalesce(sum(max(b.amount,0)),0),coalesce(sum(max(-b.amount,0)),0),count(*) `+filter, args...).Scan(&income, &out, &count); err != nil {
		return nil, err
	}
	categories, err := a.jsonRows(ctx, `select json_object('kategorie',coalesce(e.category,b.category),'ausgaben_cent',sum(-b.amount),'buchungen',count(*)) `+
		filter+` and b.amount<0 group by coalesce(e.category,b.category) order by sum(-b.amount) desc limit 25`, args...)
	if err != nil {
		return nil, err
	}
	return object{"zeitraum": period, "einnahmen_cent": income, "ausgaben_cent": out, "saldo_cent": income - out, "buchungen": count, "ausgabenkategorien": categories}, nil
}

func (a *app) registerLedgerTools(server *mcp.Server) {
	type calendarInput struct {
		pageInput
		Date    string `json:"zeitraum,omitempty" jsonschema:"Buchungsdatum YYYY-MM-DD oder Kalendermonat YYYY-MM. Standard ist der aktuelle Monat."`
		Account string `json:"konto_id,omitempty" jsonschema:"Konto-ID aus konten."`
		Bank    string `json:"bank,omitempty" jsonschema:"Bankname aus konten."`
	}
	registerTool(a, server, "zahlungskalender", "Zahlungstermine lesen", "Zeigt gebuchte und vorgemerkte Zahlungen und Umbuchungen nach Bankdatum, mit optionalem Bank- oder Kontofilter. Von Cashloop geschätzte Termine werden in der Webansicht angezeigt.", toolMode{},
		func(ctx context.Context, uid int, in calendarInput) (object, error) {
			now := today()
			period := in.Date
			if period == "" {
				period = now[:7]
			}
			layout := "2006-01"
			if len(period) == 10 {
				layout = time.DateOnly
			}
			if _, err := time.Parse(layout, period); err != nil {
				return nil, bad("Zeitraum als YYYY-MM oder YYYY-MM-DD angeben.")
			}
			limit, offset, err := in.bounds()
			if err != nil {
				return nil, err
			}
			rows, err := a.jsonRows(ctx,
				`select json_object('id',b.id,'datum',b.day,'budgetmonat',`+budgetMonth+`,
				  'konto_id',b.acct,'konto',b.account,'bank',`+mcpBank+`,'betrag_cent',b.amount,
				  'kontakt',coalesce(e.party,b.party),'kategorie',coalesce(e.category,b.category),
				  'umbuchung',coalesce(e.transfer,b.transfer,0),'status',case when b.day>? then 'Vorgemerkt' else 'Gebucht' end)
				`+mcpLedger+` where b.uid=? and b.original=0 and b.amount<>0 and b.day like ?
				and (?='' or b.acct=?) and (?='' or `+mcpBank+`=?)
				order by b.day,b.rowid limit ? offset ?`, now, uid, period+"%", in.Account, in.Account, in.Bank, in.Bank, limit+1, offset)
			if err != nil {
				return nil, err
			}
			result := object{"zeitraum": period, "eintraege": rows}
			if len(rows) > limit {
				result["eintraege"], result["weiter_ab"] = rows[:limit], offset+limit
			}
			return result, nil
		})
	registerTool(a, server, "finanzuebersicht", "Einnahmen und Ausgaben auswerten", "Liefert Einnahmen, Ausgaben, Saldo und größte Ausgabenkategorien im Budgetzeitraum. Kann Bank, Konto und Kategorie filtern.", toolMode{},
		func(ctx context.Context, uid int, in ledgerInput) (object, error) {
			return a.mcpSummary(ctx, uid, in, false)
		})
	registerTool(a, server, "buchungen_suchen", "Buchungen suchen", "Sucht gebuchte Einnahmen und Ausgaben. Verwende Zeitraum, Konten, Kategorien oder einen Suchbegriff, etwa einen Lieferanten.", toolMode{},
		func(ctx context.Context, uid int, in ledgerInput) (object, error) {
			return a.ledgerList(ctx, uid, in, "")
		})
	registerTool(a, server, "kontenfluesse", "Umbuchungen lesen", "Zeigt als Umbuchung erfasste Buchungsseiten und vorhandene Gegenkonten. Enthält keine bestätigten Paare ohne Gegenkonto-ID.", toolMode{},
		func(ctx context.Context, uid int, in ledgerInput) (object, error) {
			return a.ledgerList(ctx, uid, in, "transfer")
		})
	registerTool(a, server, "dauerauftraege", "Importierte Daueraufträge lesen", "Zeigt im Export explizit mit Dauerauftrag oder Intervall gekennzeichnete Buchungen.", toolMode{},
		func(ctx context.Context, uid int, in ledgerInput) (object, error) {
			return a.ledgerList(ctx, uid, in, "standing")
		})
	type accountsInput struct {
		pageInput
		Day  string `json:"stichtag,omitempty" jsonschema:"Kontostand bis YYYY-MM-DD. Standard heute."`
		Bank string `json:"bank,omitempty" jsonschema:"Filtert nach dem exakten Banknamen."`
	}
	registerTool(a, server, "konten", "Konten und Salden lesen", "Zeigt Konten mit Bank, Kontogruppen, Favoriten und letztem bekannten Saldo bis zum Stichtag.", toolMode{},
		func(ctx context.Context, uid int, in accountsInput) (object, error) {
			if in.Day == "" {
				in.Day = today()
			}
			if _, err := time.Parse(time.DateOnly, in.Day); err != nil || in.Day > today() {
				return nil, invalid
			}
			limit, offset, err := in.bounds()
			if err != nil {
				return nil, err
			}
			rows, err := a.jsonRows(ctx, balanceSource+`, accounts as (
  select *,row_number() over(partition by acct order by balance is null, day desc, priority desc,seq desc) as rank from points)
  select json_object('id',acct,'konto',account,'bank',bank,'saldo_cent',balance,'stand',day,
  'merkmale',json(coalesce(meta,'{}')),'eigenanteil_prozent',bps/100.0)
  from accounts where rank=1 and (?='' or bank=?) order by bank,account,acct limit ? offset ?`,
				uid, in.Day, in.Bank, in.Bank, limit+1, offset)
			if err != nil {
				return nil, err
			}
			out := object{"konten": rows, "stichtag": in.Day}
			if len(rows) > limit {
				out["konten"] = rows[:limit]
				out["weiter_ab"] = offset + limit
			}
			return out, nil
		})
	type editInput struct {
		ID       string `json:"id" jsonschema:"Buchungs-ID aus buchungen_suchen."`
		Party    string `json:"kontakt" jsonschema:"Anzeigename des Kontakts."`
		Category string `json:"kategorie" jsonschema:"Kategorie der Buchung."`
		Role     string `json:"rolle" jsonschema:"Privat, Kunde oder Lieferant."`
		Transfer bool   `json:"umbuchung" jsonschema:"Ob die Buchung eine interne Umbuchung ist."`
	}
	registerTool(a, server, "buchung_bearbeiten", "Buchung zuordnen", "Ändert Kontakt, Kategorie, Rolle und Umbuchungsstatus für genau eine Buchung. Ändert keinen Betrag und keine Zahlung.", toolMode{write: true, destructive: true},
		func(ctx context.Context, uid int, in editInput) (object, error) {
			return endpointObject(a.callEndpoint(ctx, uid, edit,
				object{"Party": in.Party, "Category": in.Category, "Role": in.Role, "Transfer": in.Transfer}, map[string]string{"key": in.ID}))
		})
	registerTool(a, server, "sparhinweise", "Sparhinweise lesen", "Liest berechnete Vergleichshinweise für einen Budgetmonat oder ein Jahr.", toolMode{},
		func(_ context.Context, uid int, in periodInput) (object, error) {
			m, err := a.mcpPeriod(uid, in.Period)
			if err != nil {
				return nil, err
			}
			items, err := a.insights(uid, m, today())
			return object{"zeitraum": m, "hinweise": items, "hinweis": "saving ist eine Vergleichsschätzung in EUR-Cent."}, err
		})
}

func containsText(value, query string) bool {
	return strings.Contains(strings.ToLower(value), strings.ToLower(query))
}
