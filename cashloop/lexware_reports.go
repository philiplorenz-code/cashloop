package main

import (
	"database/sql"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
)

// Annual snapshots preserve legitimate repeated supplier lines, while re-importing
// a corrected year cannot append a second copy of the same ledger.
type supplierLine struct {
	Number   string `json:"number"`
	Party    string `json:"party"`
	Day      string `json:"day"`
	Category string `json:"category"`
	Gross    int64  `json:"gross"`
	Tax      int64  `json:"tax"`
	PaidOn   string `json:"paidOn,omitempty"`
}
type ledgerLine struct {
	Day     string `json:"day"`
	Number  string `json:"number"`
	Account string `json:"account"`
	Name    string `json:"name"`
	Kind    string `json:"kind"`
	Amount  int64  `json:"amount"`
}
type lexSection struct {
	Year     string         `json:"year"`
	Kind     string         `json:"kind"`
	Count    int            `json:"count"`
	Expenses []supplierLine `json:"expenses,omitempty"`
	Ledger   []ledgerLine   `json:"ledger,omitempty"`
}
type lexBatch struct {
	items      []invoiceRecord
	refs, keys []string
	sections   []lexSection
}

var annualExport = regexp.MustCompile(`^export_(re|konten)_von_([0-9]{4})-?01-?01_bis_([0-9]{4})-?12-?31\.csv$`)

func (s *lexSection) expense(get, date func(string) string) error {
	line := supplierLine{Number: get("RG-Nr."), Party: get("Firmenname"), Day: date("RG-Datum"), Category: get("Kategorie"), PaidOn: date("bezahlt am")}
	if line.Party == "" {
		line.Party = strings.TrimSpace(get("Vorname") + " " + get("Nachname"))
	}
	gross, eg := cents(get("Gesamtbetrag"))
	tax, et := cents(get("Steuerbetrag"))
	if eg != nil || et != nil || get("Währung") != "EUR" || !strings.HasPrefix(line.Day, s.Year+"-") || line.PaidOn == "?" || line.Category == "" || line.Number == "" || !valid(line.Party, 250) || !valid(line.Category, 250) || !valid(line.Number, 250) {
		return bad("Eingangsbeleg prüfen. Erforderlich sind Datum, Kategorie, Nummer, Lieferant und EUR-Beträge.")
	}
	line.Gross, line.Tax = gross, tax
	s.Expenses = append(s.Expenses, line)
	return nil
}

func (s *lexSection) posting(get, date func(string) string) error {
	account := get("Konto")
	code, e := strconv.Atoi(account)
	debit, ed := cents(get("Soll"))
	credit, ec := cents(get("Haben"))
	line := ledgerLine{Account: account, Name: get("Kontobezeichnung"), Number: get("Belegnummer"), Day: date("Datum")}
	if e != nil || code < 0 || ed != nil || ec != nil || !strings.HasPrefix(line.Day, s.Year+"-") || !valid(line.Name, 300) || len(line.Number) > 500 {
		return bad("Kontenzeile mit ungültigem Konto, Datum oder Betrag.")
	}
	// SKR04. Only the ledger account itself contributes, never the offset
	// account. Debtor/creditor, bank and VAT accounts do not affect this result.
	line.Amount = debit - credit
	switch {
	case code >= 4000 && code < 5000:
		line.Kind = "other"
		if code < 4800 {
			line.Kind = "revenue"
		}
		line.Amount = -line.Amount
	case code >= 5000 && code < 7000:
		line.Kind = "cost"
	case code == 1370:
		line.Kind = "review"
	case code > 0 && code < 1000:
		line.Kind = "asset"
	default:
		return nil
	}
	s.Ledger = append(s.Ledger, line)
	return nil
}
func (b *lexBatch) addSection(s lexSection) error {
	if s.Count == 0 {
		return bad("Leeren Jahresstand bitte prüfen.")
	}
	for _, other := range b.sections {
		if other.Year == s.Year && other.Kind == s.Kind {
			return bad("Pro Jahr nur eine Datei je Exportart auswählen.")
		}
	}
	b.sections = append(b.sections, s)
	return nil
}
func saveLexSections(tx *sql.Tx, uid int, sections []lexSection) (int, error) {
	changed := 0
	for _, s := range sections {
		data, e := json.Marshal(s)
		if e != nil {
			return 0, e
		}
		res, e := tx.Exec(`insert into lexware_sections(uid,year,kind,payload) values(?,?,?,?)
    on conflict(uid,year,kind) do update set payload=excluded.payload where payload<>excluded.payload`, uid, s.Year, s.Kind, string(data))
		if e != nil {
			return 0, e
		}
		n, e := res.RowsAffected()
		if e != nil {
			return 0, e
		}
		changed += int(n)
	}
	return changed, nil
}
func lexReports(r *request) (any, error) {
	sections, e := r.jsonRows(r.Context(), "select payload from lexware_sections where uid=? order by year desc,kind", r.uid)
	return object{"uid": r.uid, "sections": sections}, e
}
