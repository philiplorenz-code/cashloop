package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
)

// All stored amounts are cents. Missing evidence is distinct from an explicit zero.
type taxInputs struct {
	Year                  int
	Base, Profit, WageTax *int64
	Joint, Quarterly, AI  bool
	Reserve, Source       string
	Payments              [4]string
}
type taxReport struct {
	Day, Period, BankDate                                string
	Input                                                taxInputs
	Salary, Ledger, Reserve, Annual, Extra, Balance, Gap *int64
	Paid, Pending                                        int64
	Missing                                              []string
	Quarters                                             []taxDate
	Review                                               string
}

// §32a Abs. 1, 5 EStG 2026. Integer numerators preserve rounding at bracket edges.
// https://www.gesetze-im-internet.de/estg/__32a.html
func tariff2026(income int64, joint bool) int64 {
	n := int64(1)
	if joint {
		n = 2
	}
	x := income / (100 * n)
	var euros int64
	switch {
	case x <= 12348:
	case x <= 17799:
		y := x - 12348
		euros = (91451*y + 1400000000) * y / 10000000000
	case x <= 69878:
		z := x - 17799
		euros = ((17310*z+2397000000)*z + 10348700000000) / 10000000000
	case x <= 277825:
		euros = (42*x - 1113563) / 100
	default:
		euros = (45*x - 1947038) / 100
	}
	return euros * 100 * n
}

func (in taxInputs) valid() bool {
	if in.Year < 2000 || in.Year > 2199 || len(in.Source) > 1200 || len(in.Reserve) > 128 || in.AI && !in.Quarterly {
		return false
	}
	for _, v := range []*int64{in.Base, in.Profit, in.WageTax} {
		if v != nil && (*v < -1e12 || *v > 1e12) {
			return false
		}
	}
	if in.WageTax != nil && *in.WageTax < 0 {
		return false
	}
	seen := map[string]bool{}
	for _, id := range in.Payments {
		if id != "" {
			if seen[id] || len(id) > 300 {
				return false
			}
			seen[id] = true
		}
	}
	return true
}

func (a *app) taxSnapshot(tx *sql.Tx, uid int, in taxInputs, now time.Time) (taxReport, error) {
	year := strconv.Itoa(in.Year)
	r := taxReport{Day: now.Format(time.DateOnly), Period: fmt.Sprintf("%d-Q%d", now.Year(), (now.Month()-1)/3+1), Input: in}
	missing := func(msg string) { r.Missing = append(r.Missing, msg) }
	var salary sql.NullInt64
	if err := tx.QueryRow("select sum(b.amount) "+ledger+" where b.uid=? and b.day like ? and b.day<=? and b.amount>0 and b.original=0 and coalesce(e.transfer,b.transfer)=0 and lower(trim(coalesce(e.category,b.category))) in ('lohn / gehalt','lohn/gehalt','gehalt','lohn')", uid, year+"-%", r.Day).Scan(&salary); err != nil {
		return r, err
	}
	if salary.Valid {
		r.Salary = &salary.Int64
	} else {
		missing("Keine Gehaltseingänge erkannt. Lohnabrechnung prüfen.")
	}
	var raw string
	err := tx.QueryRow("select payload from lexware_sections where uid=? and year=? and kind='konten'", uid, year).Scan(&raw)
	if err == sql.ErrNoRows {
		missing("Lexware-Kontenexport fehlt.")
	} else if err != nil {
		return r, err
	} else {
		var section lexSection
		if err = json.Unmarshal([]byte(raw), &section); err != nil {
			return r, err
		}
		var result int64
		review := false
		for _, l := range section.Ledger {
			if l.Day > r.Day {
				continue
			}
			switch l.Kind {
			case "revenue", "other":
				result += l.Amount
			case "cost":
				result -= l.Amount
			case "review", "asset":
				review = true
			}
		}
		r.Ledger = &result
		if review {
			missing("Anlagen oder Konto 1370 im Export prüfen.")
		}
	}
	if in.Source == "" {
		missing("Fundstelle für Bescheid und Abrechnung ergänzen.")
	}
	if in.Profit == nil {
		missing("Geprüften EÜR-Gewinn ergänzen.")
	}
	if in.Base == nil {
		missing("Zu versteuerndes Einkommen ohne Nebentätigkeit fehlt.")
	}
	if in.WageTax == nil {
		missing("Anrechenbare Lohnsteuer fehlt.")
	}
	if in.Year != 2026 {
		missing("Nur der Tarif für 2026 ist hinterlegt.")
	} else if in.Base != nil && in.Profit != nil {
		t := tariff2026(*in.Base+*in.Profit, in.Joint)
		extra := t - tariff2026(*in.Base, in.Joint)
		r.Annual = &t
		r.Extra = &extra
	}
	cal, err := readCalendar(tx, uid)
	if err != nil {
		return r, err
	}
	cal.schedule(in.Year)
	complete := true
	for _, d := range cal.Dates {
		if !strings.HasPrefix(d.Key, year+"-") {
			continue
		}
		r.Quarters = append(r.Quarters, d)
		id := in.Payments[len(r.Quarters)-1]
		if d.Cents == nil {
			missing(d.Key + " · Vorauszahlung im Kalender prüfen.")
			complete = false
			continue
		}
		if id == "" {
			if *d.Cents > 0 {
				r.Pending += *d.Cents
				if d.Day <= r.Day {
					missing(d.Key + " · Zahlungsnachweis prüfen.")
					complete = false
				}
			}
			continue
		}
		var amount int64
		err = tx.QueryRow("select -b.amount "+ledger+" where b.uid=? and b.id=? and b.day<=? and b.day like ? and b.amount<0 and b.original=0 and coalesce(e.transfer,b.transfer)=0 and not exists(select 1 from bookings parent left join edits correction on correction.uid=parent.uid and correction.id=parent.id where parent.uid=b.uid and parent.id=b.parent and coalesce(correction.transfer,parent.transfer)=1)", uid, id, r.Day, year+"-%").Scan(&amount)
		if err != nil && err != sql.ErrNoRows {
			return r, err
		}
		if err != nil || amount != *d.Cents {
			missing(d.Key + " · Betrag, Buchung oder geänderten Bescheid prüfen.")
			complete = false
			continue
		}
		r.Paid += amount
	}
	c, err := a.secret(tx, uid, "bunq")
	if err != nil {
		return r, err
	}
	var b bunqState
	if c.Token != "" {
		if err = json.Unmarshal([]byte(c.Token), &b); err != nil {
			return r, err
		}
	}
	if in.Reserve != "" && slices.Contains(b.Selected, in.Reserve) {
		for _, acc := range b.Accounts {
			if acc.ID == in.Reserve {
				r.BankDate = b.Last
				r.Reserve = &acc.Balance
			}
		}
	}
	if r.Reserve == nil {
		missing("bunq-Rücklagenkonto zuordnen.")
	} else if last, e := time.Parse(time.RFC3339, r.BankDate); e != nil || b.Error != "" || now.Sub(last) > 7*24*time.Hour || last.After(now) {
		missing("bunq aktualisieren. Deckung vorerst offen.")
		r.Reserve = nil
	}
	if complete && r.Annual != nil && in.WageTax != nil {
		balance := *r.Annual - *in.WageTax - r.Paid - r.Pending
		r.Balance = &balance
		if r.Reserve != nil {
			gap := max(int64(0), max(balance, 0)+r.Pending-max(*r.Reserve, 0))
			r.Gap = &gap
		}
	}
	return r, nil
}

// Never expose document excerpts, account identifiers, questions or payees to the model.
func (r taxReport) summary() string {
	raw, _ := json.Marshal(object{"Jahr": r.Input.Year, "Stand": r.Day, "Tarif": r.Annual, "Mehrsteuer": r.Extra, "Gehaltseingänge": r.Salary, "Lexware": r.Ledger, "EÜR": r.Input.Profit, "Lohnsteuer": r.Input.WageTax, "Bestätigt": r.Paid, "Ausstehend": r.Pending, "Saldo": r.Balance, "Rücklage": r.Reserve, "Lücke": r.Gap, "Prüfliste": r.Missing})
	return string(raw)
}
