package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"encoding/xml"
	"fmt"
	"io"
	"math/big"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var amountPattern = regexp.MustCompile(`^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]{1,2})?$`)

func cents(s string) (int64, error) {
	s = strings.TrimSpace(strings.ReplaceAll(s, "€", ""))
	if strings.Contains(s, ",") {
		s = strings.ReplaceAll(strings.ReplaceAll(s, ".", ""), ",", ".")
	}
	if len(s) > 64 || !amountPattern.MatchString(s) {
		return 0, bad("Betrag ungültig.")
	}
	v, ok := new(big.Rat).SetString(s)
	if !ok {
		return 0, bad("Betrag ungültig.")
	}
	v.Mul(v, big.NewRat(100, 1))
	if !v.IsInt() || !v.Num().IsInt64() {
		return 0, bad("Betrag nicht centgenau.")
	}
	n := v.Num().Int64()
	if n < -1e13 || n > 1e13 {
		return 0, bad("Betrag zu groß.")
	}
	return n, nil
}

func parseDay(s string, epoch1904 bool) (string, error) {
	for _, layout := range []string{"2.1.2006", time.DateOnly, "2.1.2006 15:04:05", "2006-01-02T15:04:05", time.RFC3339} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.Format(time.DateOnly), nil
		}
	}
	// Excel's default calendar counts a fictitious 29 February 1900.
	if n, err := strconv.ParseFloat(s, 64); err == nil && n >= 0 && n < 2958466 {
		epoch := time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC)
		if epoch1904 {
			epoch = time.Date(1904, 1, 1, 0, 0, 0, 0, time.UTC)
		} else if n < 60 {
			n++
		} else if n < 61 {
			return "", bad("Datum ungültig.")
		}
		d := epoch.AddDate(0, 0, int(n))
		if d.Year() <= 9999 {
			return d.Format(time.DateOnly), nil
		}
	}
	return "", bad("Datum ungültig.")
}

type booking struct {
	id, day, acct, account, party, category             string
	bank, kind, cadence, contract, counterAcct, purpose string
	amount                                              int64
	balance                                             *int64
	transfer                                            bool
	parent                                              *string
}

// Deutsche Bundesbank, Bankleitzahlendatei 07.12.2026–07.03.2027, Feld 2 = 1,
// Felder 1 und 3. https://www.bundesbank.de/de/startseite/bankleitzahlendateien-926192
//
//go:embed banks.tsv
var bankDirectory string

var bankNames = func() map[string]string {
	names := make(map[string]string)
	for line := range strings.Lines(bankDirectory) {
		code, name, ok := strings.Cut(line, "\t")
		if ok {
			names[code] = strings.TrimSpace(name)
		}
	}
	return names
}()

func bankForAccount(ref string) string {
	iban := strings.ToUpper(strings.ReplaceAll(ref, " ", ""))
	if len(iban) != 22 || !strings.HasPrefix(iban, "DE") {
		return ""
	}
	// Verify the IBAN before treating positions 5–12 as a domestic bank code.
	remainder := 0
	for _, d := range iban[4:] + "1314" + iban[2:4] {
		if d < '0' || d > '9' {
			return ""
		}
		remainder = (remainder*10 + int(d-'0')) % 97
	}
	if remainder != 1 {
		return ""
	}
	return bankNames[iban[4:12]]
}

var notAlpha = regexp.MustCompile("[^a-z0-9]")
var umlauts = strings.NewReplacer("ä", "ae", "ö", "oe", "ü", "ue")

func header(s string) string {
	return notAlpha.ReplaceAllString(umlauts.Replace(strings.ToLower(s)), "")
}

func fallback(s, other string) string {
	if s == "" {
		return other
	}
	return s
}

func parseBooking(v map[string]string, i int, epoch bool) (booking, error) {
	var b booking
	if strings.ToUpper(v["waehrung"]) != "EUR" {
		return b, bad(fmt.Sprintf("Zeile %d enthält keine EUR-Buchung.", i))
	}
	if v["referenzkonto"] == "" || v["buchungsid"] == "" {
		return b, bad(fmt.Sprintf("Zeile %d ohne Kontoreferenz oder Buchungs-ID.", i))
	}
	b.acct = digest(v["referenzkonto"])
	b.id = digest(b.acct + v["buchungsid"])
	b.account = fallback(v["namereferenzkonto"], "Konto "+b.acct[:5])
	b.bank = fallback(v["bankreferenzkonto"], fallback(v["bank"], bankForAccount(v["referenzkonto"])))
	b.kind = v["analyseumsatzart"]
	b.cadence = v["analysevertragsturnus"]
	b.purpose = v["verwendungszweck"]
	if ref := v["ibanbeguenstigterauftraggeber"]; ref != "" {
		b.counterAcct = digest(strings.ToUpper(strings.ReplaceAll(ref, " ", "")))
	}
	if id := v["analysevertragsid"]; id != "" {
		b.contract = digest(id)
	}
	b.party = fallback(v["beguenstigterauftraggeber"], "Ohne Name")
	b.category = fallback(v["analyseunterkategorie"], fallback(v["analysehauptkategorie"], "Unsortiert"))
	var err error
	if b.day, err = parseDay(v["buchungstag"], epoch); err != nil {
		return b, err
	}
	if b.amount, err = cents(v["betrag"]); err != nil {
		return b, err
	}
	if v["kontostand"] != "" {
		n, e := cents(v["kontostand"])
		if e != nil {
			return b, e
		}
		b.balance = &n
	}
	switch strings.ToLower(v["analyseumbuchung"]) {
	case "1", "ja", "wahr", "true", "yes", "x":
		b.transfer = true
	case "", "0", "nein", "falsch", "false", "no":
	default:
		return b, bad(fmt.Sprintf("Umbuchungsmerkmal in Zeile %d unklar.", i))
	}
	switch strings.ToLower(v["splittyp"]) {
	case "child", "teilbuchung", "split-child", "split_child", "kind":
		if v["referenzoriginalid"] == "" {
			return b, bad(fmt.Sprintf("Split ohne Original in Zeile %d.", i))
		}
		p := digest(b.acct + v["referenzoriginalid"])
		b.parent = &p
	case "", "none", "keine", "normal", "0", "parent", "original", "hauptbuchung", "split-parent", "split_parent", "eltern":
	default:
		return b, bad(fmt.Sprintf("Split-Typ in Zeile %d unbekannt.", i))
	}
	return b, nil
}

// Read only the single worksheet, shared strings and date epoch. Ignore styles,
// drawings and unrelated ZIP parts. Never extract files or follow relationships.
var unreadable = bad("Export nicht lesbar. Bitte Buchungsdaten und Beträge prüfen.")

type richText struct {
	Text string `xml:"t"`
	Runs []struct {
		Text string `xml:"t"`
	} `xml:"r"`
}

func (t richText) value() string {
	if len(t.Runs) == 0 {
		return t.Text
	}
	var s strings.Builder
	for _, run := range t.Runs {
		s.WriteString(run.Text)
	}
	return s.String()
}

type cell struct {
	Ref     string   `xml:"r,attr"`
	Type    string   `xml:"t,attr"`
	Formula *string  `xml:"f"`
	Value   string   `xml:"v"`
	Inline  richText `xml:"is"`
}

func (c cell) value(shared []string) (string, error) {
	if c.Formula != nil {
		return "", bad("Formeln sind nicht erlaubt.")
	}
	switch c.Type {
	case "inlineStr":
		return c.Inline.value(), nil
	case "s":
		i, err := strconv.Atoi(c.Value)
		if err != nil || i < 0 || i >= len(shared) {
			return "", unreadable
		}
		return shared[i], nil
	case "e":
		return "", unreadable
	default:
		return c.Value, nil
	}
}

func readPart(file *zip.File, visit func(*xml.Decoder, xml.StartElement) error) error {
	if file == nil {
		return unreadable
	}
	stream, e := file.Open()
	if e != nil {
		return unreadable
	}
	defer stream.Close()
	d := xml.NewDecoder(stream)
	for {
		t, err := d.Token()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return unreadable
		}
		if start, ok := t.(xml.StartElement); ok {
			if err = visit(d, start); err != nil {
				return err
			}
		}
	}
}

func workbook(raw []byte, add func(booking) error) error {
	z, e := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if e != nil {
		return unreadable
	}
	var book, sheet, stringsFile *zip.File
	remaining := uint64(80000000)
	for _, f := range z.File {
		if len(z.File) > 256 || f.UncompressedSize64 > remaining {
			return bad("Excel-Datei ist zu groß.")
		}
		remaining -= f.UncompressedSize64
		name := strings.ToLower(f.Name)
		switch {
		case strings.Contains(name, "externallinks/") || strings.HasSuffix(name, ".bin"):
			return bad("Verknüpfungen und Makros sind nicht erlaubt.")
		case name == "xl/workbook.xml":
			book = f
		case name == "xl/sharedstrings.xml":
			stringsFile = f
		case strings.HasPrefix(name, "xl/worksheets/") && strings.HasSuffix(name, ".xml"):
			if sheet != nil {
				return bad("Bitte den unveränderten Finanzguru-Export verwenden.")
			}
			sheet = f
		}
	}
	epoch := false
	sheets := 0
	e = readPart(book, func(d *xml.Decoder, s xml.StartElement) error {
		switch s.Name.Local {
		case "sheet":
			sheets++
		case "workbookPr":
			for _, a := range s.Attr {
				if a.Name.Local == "date1904" {
					epoch = a.Value == "1" || a.Value == "true"
				}
			}
		}
		return nil
	})
	if e != nil || sheets != 1 {
		return unreadable
	}
	var shared []string
	if stringsFile != nil {
		e = readPart(stringsFile, func(d *xml.Decoder, s xml.StartElement) error {
			if s.Name.Local == "si" {
				var t richText
				if len(shared) >= 1000000 || d.DecodeElement(&t, &s) != nil {
					return unreadable
				}
				shared = append(shared, t.value())
			}
			return nil
		})
		if e != nil {
			return e
		}
	}
	cols := map[int]string{}
	seen := map[string]bool{}
	row := 0
	e = readPart(sheet, func(d *xml.Decoder, s xml.StartElement) error {
		if s.Name.Local != "row" {
			return nil
		}
		row++
		if row > 60001 {
			return bad("Zu viele Zeilen.")
		}
		values := make(map[string]string, len(cols))
		prev := 0
		for {
			t, err := d.Token()
			if err != nil {
				return unreadable
			}
			if end, ok := t.(xml.EndElement); ok && end.Name.Local == "row" {
				break
			}
			start, ok := t.(xml.StartElement)
			if !ok || start.Name.Local != "c" {
				continue
			}
			var c cell
			if d.DecodeElement(&c, &start) != nil {
				return unreadable
			}
			col := 0
			for _, ch := range c.Ref {
				if ch < 'A' || ch > 'Z' {
					break
				}
				col = col*26 + int(ch-'A'+1)
				if col > 80 {
					break
				}
			}
			if c.Ref == "" {
				col = prev + 1
			}
			if col <= prev || col > 80 {
				return bad("Spaltenfolge oder Spaltenanzahl ungültig.")
			}
			prev = col
			val, err := c.value(shared)
			if len(val) > 131072 {
				return bad("Excel-Zelle zu groß.")
			}
			if err != nil {
				return err
			}
			if row == 1 {
				cols[col] = header(val)
			} else if val != "" && cols[col] != "" {
				values[cols[col]] = strings.TrimSpace(val)
			}
		}
		if row == 1 {
			for _, k := range []string{"betrag", "buchungstag", "referenzkonto", "waehrung"} {
				found := false
				for _, v := range cols {
					if v == k {
						found = true
						break
					}
				}
				if !found {
					return bad("Finanzguru-Spalten fehlen. Bitte den Buchungsexport wählen.")
				}
			}
			return nil
		}
		if len(values) == 0 {
			return nil
		}
		b, err := parseBooking(values, row, epoch)
		if err != nil {
			return err
		}
		if seen[b.id] {
			return bad(fmt.Sprintf("Doppelte Buchungs-ID in Zeile %d.", row))
		}
		seen[b.id] = true
		return add(b)
	})
	if e != nil {
		return e
	}
	if len(seen) == 0 {
		return bad("Keine Buchungen gefunden.")
	}
	return nil
}
