package main

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"io"
	"path"
	"strings"
	"time"
	"unicode/utf8"
)

// Preview reads the same archives as commit, without creating bank transactions.
func previewLexware(r *request) (any, error) {
	raw, err := readUpload(r.Body)
	if err != nil {
		return nil, err
	}
	var batch lexBatch
	budget := int64(10 << 20)
	if err = batch.parse(raw, &budget); err != nil {
		return nil, err
	}
	return object{"items": batch.items, "keys": batch.keys, "refs": batch.refs, "sections": batch.sections}, nil
}

func (b *lexBatch) parse(raw []byte, budget *int64) error {
	start := len(b.items) + len(b.refs) + len(b.sections)
	z, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil || len(z.File) > 32 {
		return bad("Ungültiges Lexware-Archiv.")
	}
	for _, file := range z.File {
		name := strings.ToLower(path.Base(file.Name))
		accounts := strings.HasPrefix(name, "export_konten_")
		var section lexSection
		if m := annualExport.FindStringSubmatch(name); m != nil && m[2] == m[3] {
			section = lexSection{Kind: m[1], Year: m[2]}
		}
		if !strings.HasSuffix(name, ".csv") || (!accounts && section.Kind != "re" && !strings.HasPrefix(name, "export_ra_")) {
			continue
		}
		f, err := file.Open()
		if err != nil {
			return invalid
		}
		data, err := io.ReadAll(io.LimitReader(f, *budget+1))
		f.Close()
		*budget -= int64(len(data))
		if err != nil || *budget < 0 || !utf8.Valid(data) {
			return bad("CSV beschädigt oder größer als 10 MB.")
		}
		reader := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))))
		reader.Comma = ';'
		header, e := reader.Read()
		if e != nil || len(header) > 100 {
			return invalid
		}
		cols := map[string]int{}
		for i, key := range header {
			if _, ok := cols[key]; ok {
				return invalid
			}
			cols[key] = i
		}
		required := []string{"RG-Nr.", "RG-Datum", "Gesamtbetrag", "Währung", "Kundenummer", "Firmenname", "bezahlt am", "Fällig"}
		if accounts {
			required = []string{"Konto", "Datum", "Belegnummer"}
			if section.Kind == "konten" {
				required = append(required, "Kontobezeichnung", "Soll", "Haben")
			}
		} else if section.Kind == "re" {
			required = []string{"RG-Nr.", "RG-Datum", "Gesamtbetrag", "Steuerbetrag", "Währung", "Firmenname", "Kategorie", "bezahlt am"}
		}
		for _, key := range required {
			if _, ok := cols[key]; !ok {
				return bad("Spalte fehlt im Lexware-Export: " + key)
			}
		}
		for {
			row, e := reader.Read()
			if e == io.EOF {
				break
			}
			if e != nil || len(b.refs) >= 100000 || len(b.items) > 5000 || section.Count >= 50000 {
				return bad("Lexware-CSV beschädigt oder zu umfangreich.")
			}
			get := func(key string) string {
				if i, ok := cols[key]; ok {
					return strings.TrimSpace(row[i])
				}
				return ""
			}
			date := func(key string) string {
				if get(key) == "" {
					return ""
				}
				d, e := time.Parse("2.1.2006", get(key))
				if e != nil {
					return "?"
				}
				return d.Format(time.DateOnly)
			}
			section.Count++
			if section.Kind == "re" {
				if err := section.expense(get, date); err != nil {
					return err
				}
				continue
			}
			if accounts {
				if section.Kind == "konten" {
					if err := section.posting(get, date); err != nil {
						return err
					}
				}
				if get("Belegnummer") != "" && len(get("Konto")) == 5 {
					b.refs = append(b.refs, ledgerKey(get("Belegnummer"), get("Konto"), date("Datum")))
				}
				continue
			}
			item := invoiceRecord{Number: get("RG-Nr."), Customer: get("Kundenummer"), Party: get("Firmenname"), Day: date("RG-Datum"), Due: date("Fällig"), PaidOn: date("bezahlt am")}
			if item.Party == "" {
				item.Party = strings.TrimSpace(get("Vorname") + " " + get("Nachname"))
			}
			item.Gross, err = cents(get("Gesamtbetrag"))
			if err != nil || item.Gross <= 0 || get("Währung") != "EUR" || item.Customer == "" || item.Party == "" || item.Number == "" || len(item.Day) != 10 || item.PaidOn == "?" || item.Due == "?" {
				return bad("Nur vollständige positive EUR-Ausgangsrechnungen mit Kunden- und Rechnungsnummer importieren.")
			}
			if _, ok := cols["Steuerbetrag"]; ok {
				tax, e := cents(get("Steuerbetrag"))
				if e != nil || tax < 0 || tax > item.Gross {
					return bad("Steuerbetrag der Ausgangsrechnung prüfen.")
				}
				item.Tax = &tax
			}
			if item.PaidOn != "" {
				item.Open = new(int64)
			}
			b.items = append(b.items, item)
			b.keys = append(b.keys, ledgerKey(item.Number, item.Customer, item.Day))
		}
		if section.Kind != "" {
			if section.Kind == "konten" {
				found := false
				for _, l := range section.Ledger {
					if l.Kind == "revenue" && strings.Contains(strings.ToLower(l.Name), "erlös") {
						found = true
						break
					}
				}
				if !found {
					return bad("Für die Auswertung ist ein SKR04-Jahreskontenexport mit Erlöskonto erforderlich.")
				}
			}
			if e := b.addSection(section); e != nil {
				return e
			}
		}
	}
	if len(b.items)+len(b.refs)+len(b.sections) == start {
		return bad("Keine unterstützten Lexware-Daten gefunden. Bitte Jahres-ZIP auswählen.")
	}
	return nil
}

func ledgerKey(number, customer, day string) string {
	return digest(number + "\x00" + customer + "\x00" + day)
}
