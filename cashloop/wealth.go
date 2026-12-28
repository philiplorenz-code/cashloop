package main

import (
	"context"
	"database/sql"
	"math"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type ownershipRule struct {
	BPS     int64  `json:"bps"`
	Purpose string `json:"purpose"`
}

// Account keys match Finanzguru and bunq. On the same day prefer the
// observed balance over ledger rows, then use export order.
const balanceSource = `with args(uid,until) as (values(?,?)), raw as (
 select b.uid,b.acct,b.account,b.day,b.balance,coalesce(d.bank,'') imported,0 priority,b.rowid seq
 from bookings b join args a on a.uid=b.uid left join booking_details d on b.uid=d.uid and b.id=d.id
 where b.day<=a.until and coalesce(b.parent,'')=''
 union all
 select b.uid,b.acct,b.account,b.day,b.balance,'bunq',1,0 from bank_snapshots b join args a on a.uid=b.uid where b.day<=a.until
), points as (
 select b.*, coalesce(nullif(u.prefs ->> ('$."bankNames"."'||b.acct||'"'),''),nullif(b.imported,''),'Bank unbekannt') as bank,
 u.prefs -> ('$."accountMeta"."'||b.acct||'"') as meta,
 coalesce(u.prefs ->> ('$."ownership"."'||b.acct||'".bps'),10000) as bps
 from raw b join users u on b.uid=u.id
)`

func (a *app) registerWealth(s *mcp.Server) {
	type input struct {
		Months int    `json:"monate,omitempty" jsonschema:"Anzahl Monate 1 bis 120. Standard 12."`
		End    string `json:"bis,omitempty" jsonschema:"Letzter Monat YYYY-MM, standardmäßig laufender Monat."`
	}
	registerTool(a, s, "vermoegensverlauf", "Eigenes Vermögen im Verlauf", "Monatliche letzte Salden in EUR-Cent mit Fremdanteilen und manuellen Werten inklusive Schulden. Frühere Salden werden fortgeschrieben. Fehlende Werte sind keine Null.", toolMode{},
		func(ctx context.Context, uid int, in input) (object, error) {
			if in.Months == 0 {
				in.Months = 12
			}
			if in.End == "" {
				in.End = today()[:7]
			}
			end, e := time.Parse("2006-01", in.End)
			if e != nil || in.End > today()[:7] || in.Months < 1 || in.Months > 120 {
				return nil, invalid
			}
			return a.wealthHistory(ctx, uid, end, in.Months)
		})
}

func (a *app) wealthHistory(ctx context.Context, uid int, end time.Time, count int) (object, error) {
	tx, e := a.db.BeginTx(ctx, nil)
	if e != nil {
		return nil, e
	}
	defer tx.Rollback()
	type asset struct {
		Name, Day string
		Value     float64
	}
	assets, e := readPref(tx, uid, "$.assets", []asset{})
	if e != nil {
		return nil, e
	}
	until := min(today(), end.AddDate(0, 1, -1).Format(time.DateOnly))
	rows, e := tx.QueryContext(ctx, balanceSource+` select acct,day,balance,bps from points order by day,priority,seq`, uid, until)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	type point struct {
		acct, day string
		amount    sql.NullInt64
		bps       int64
	}
	var points []point
	for rows.Next() {
		var p point
		if e = rows.Scan(&p.acct, &p.day, &p.amount, &p.bps); e != nil {
			return nil, e
		}
		if len(p.day) == 10 {
			points = append(points, p)
		}
	}
	if e = rows.Err(); e != nil {
		return nil, e
	}
	latest := map[string]point{}
	var history []object
	for i := 1 - count; i <= 0; i++ {
		month := end.AddDate(0, i, 0).Format("2006-01")
		for len(points) > 0 && points[0].day[:7] <= month {
			p := points[0]
			points = points[1:]
			if p.amount.Valid || !latest[p.acct].amount.Valid {
				latest[p.acct] = p
			}
		}
		var gross, own int64
		known, old := 0, 0
		for _, p := range latest {
			if !p.amount.Valid {
				continue
			}
			known++
			if p.day[:7] < month {
				old++
			}
			amount := p.amount.Int64
			gross += amount
			adjustment := int64(5000)
			if amount < 0 {
				adjustment = -5000
			}
			own += (amount*p.bps + adjustment) / 10000
		}
		manual := map[string]asset{}
		for _, v := range assets {
			if len(v.Day) == 10 && v.Day <= until && v.Day[:7] <= month && manual[v.Name].Day <= v.Day {
				manual[v.Name] = v
			}
		}
		var other int64
		for _, v := range manual {
			other += int64(math.Round(v.Value * 100))
		}
		row := object{"monat": month, "konten_mit_saldo": known, "konten_ohne_saldo": len(latest) - known, "aeltere_salden": old, "eigenes_vermoegen_cent": nil}
		if known+len(manual) > 0 {
			row["kontosalden_cent"] = gross
			row["manuell_cent"] = other
			row["fremdanteil_cent"] = gross - own
			row["eigenes_vermoegen_cent"] = own + other
		}
		history = append(history, row)
	}
	return object{"monate": history, "stichtag": until}, nil
}
