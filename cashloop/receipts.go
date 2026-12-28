package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os/exec"
	"regexp"
	"strings"
	"time"
)

func imageType(b []byte) string {
	switch {
	case bytes.HasPrefix(b, []byte("\xff\xd8\xff")):
		return "jpeg"
	case bytes.HasPrefix(b, []byte("\x89PNG\r\n\x1a\n")):
		return "png"
	case len(b) >= 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		return "webp"
	case len(b) >= 12 && string(b[4:8]) == "ftyp":
		switch string(b[8:12]) {
		case "heic", "heix", "hevc", "hevx", "mif1", "msf1":
			return "heic"
		}
	}
	return ""
}

func photo(ctx context.Context, raw []byte) ([]byte, error) {
	invalid := bad("Bitte ein Bonfoto als JPEG, PNG, HEIC oder WebP wählen.")
	format := imageType(raw)
	if format == "" {
		return nil, invalid
	}
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	// Force a known decoder and a single frame, without user-supplied filenames.
	convert := func(args ...string) ([]byte, error) {
		limits := []string{"-limit", "memory", "128MiB", "-limit", "map", "128MiB", "-limit", "disk", "80MiB", "-limit", "width", "24000", "-limit", "height", "24000"}
		cmd := exec.CommandContext(ctx, "convert", append(limits, args...)...)
		cmd.Stdin = bytes.NewReader(raw)
		return cmd.Output()
	}
	input := format + ":-[0]"
	size, err := convert("-ping", input, "-format", "%w %h", "info:")
	var w, h int
	if _, e := fmt.Sscan(string(size), &w, &h); err != nil || e != nil || w <= 0 || h <= 0 {
		return nil, invalid
	}
	if w*h > 24000000 {
		return nil, bad("Bild zu groß.")
	}
	jpg, err := convert(input, "-auto-orient", "-thumbnail", "2200x3200>", "-background", "white", "-alpha", "remove", "-strip", "-quality", "92", "jpeg:-")
	if err != nil || imageType(jpg) != "jpeg" {
		return nil, invalid
	}
	return jpg, nil
}

var stamp = regexp.MustCompile(`\b\d\d\.\d\d\.\d{4}\b`)
var priceLine = regexp.MustCompile(`^(.+?)\s+(-?\d{1,5}[,.]\d{2})\s*[A-Z€]?\s*$`)
var totalLine = regexp.MustCompile(`(?i)^(summe|gesamt|total|zu zahlen|endbetrag)`)

type line struct {
	Name     string  `json:"name"`
	Price    *int64  `json:"price"`
	Quantity float64 `json:"quantity"`
	Unit     string  `json:"unit"`
}

type receipt struct {
	Party     string  `json:"party"`
	Day       string  `json:"day"`
	Items     []line  `json:"items"`
	Total     *int64  `json:"total"`
	Reviewed  bool    `json:"reviewed"`
	Booking   *string `json:"booking,omitempty"`
	MatchMode string  `json:"matchMode,omitempty"`
}

func parseReceipt(text string) receipt {
	lines := strings.Split(text, "\n")
	b := receipt{MatchMode: "auto", Party: shorten(lines[0], 100), Items: []line{}}
	for _, l := range lines {
		if day, e := time.Parse("02.01.2006", stamp.FindString(l)); e == nil {
			b.Day = day.Format(time.DateOnly)
		}
		if m := priceLine.FindStringSubmatch(l); m != nil {
			label := strings.TrimSpace(m[1])
			price, e := cents(m[2])
			if e != nil {
				continue
			}
			if totalLine.MatchString(label) {
				b.Total = &price
				break
			}
			if len(b.Items) < 150 {
				b.Items = append(b.Items, line{shorten(label, 100), &price, 1, "Stück"})
			}
		}
	}
	return b
}

func (r *request) readReceipt(raw []byte) (object, error) {
	key := fileHash(raw)
	out := object{"receipt": key, "info": "Bon schon vorhanden."}
	var exists bool
	if err := r.db.QueryRow("select exists(select 1 from receipts where uid=? and id=?)", r.uid, key).Scan(&exists); err != nil || exists {
		return out, err
	}
	jpg, e := photo(r.Context(), raw)
	if e != nil {
		return nil, e
	}
	ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "tesseract", "stdin", "stdout", "-l", "deu+eng", "--psm", "6")
	cmd.Stdin = bytes.NewReader(jpg)
	text, err := cmd.Output()
	if err != nil {
		text = nil
	}
	content, e := json.Marshal(parseReceipt(string(text)))
	if e != nil {
		return nil, e
	}
	e = r.write(func(tx *sql.Tx) error {
		if _, err := tx.Exec("insert into receipts(uid,id,image,content) values(?,?,?,?)", r.uid, key, jpg, string(content)); err != nil {
			return err
		}
		if err := autoMatchReceipts(tx, r.uid); err != nil {
			return err
		}
		return queueImportPush(tx, r.uid)
	})
	out["info"] = "Erkennung prüfen."
	return out, e
}

func picture(r *request) (any, error) {
	var img []byte
	err := r.db.QueryRow("select image from receipts where uid=? and id=?", r.uid, r.PathValue("key")).Scan(&img)
	if err == sql.ErrNoRows {
		return nil, problem{404, "Bon nicht gefunden."}
	}
	if err != nil {
		return nil, err
	}
	r.w.Header().Set("Content-Type", "image/jpeg")
	r.w.Write(img)
	return nil, nil
}

func saveReceipt(r *request) (any, error) {
	var b receipt
	if r.decode(&b) != nil {
		return nil, invalid
	}
	return updateReceipt(r, b, "")
}

func updateReceipt(r *request, b receipt, expected string) (object, error) {
	if !valid(b.Party, 180) || b.Total == nil || *b.Total < 0 || *b.Total > 1e8 || b.Items == nil || len(b.Items) > 180 {
		return nil, invalid
	}
	if _, err := time.Parse(time.DateOnly, b.Day); err != nil {
		return nil, invalid
	}
	for _, l := range b.Items {
		if !valid(l.Name, 120) || !valid(l.Unit, 24) || l.Price == nil || *l.Price < -1e8 || *l.Price > 1e8 || l.Quantity <= 0 || l.Quantity > 10000 {
			return nil, invalid
		}
	}
	ref := b.Booking
	if b.MatchMode == "" {
		b.MatchMode = "none"
		if ref != nil {
			b.MatchMode = "manual"
		}
	}
	switch b.MatchMode {
	case "auto", "none":
		ref = nil
	case "manual":
		if ref == nil {
			return nil, invalid
		}
	default:
		return nil, invalid
	}
	b.Booking = nil
	b.Reviewed = true
	content, err := json.Marshal(b)
	if err != nil {
		return nil, err
	}
	err = r.write(func(tx *sql.Tx) error {
		if ref != nil {
			var ok bool
			if e := tx.QueryRow("select exists(select 1 from bookings where id=? and uid=? and amount=? and original=0)", *ref, r.uid, -*b.Total).Scan(&ok); e != nil {
				return e
			}
			if !ok {
				return bad("Betrag passt nicht zur Buchung.")
			}
		}
		// Editing line items should not release an existing automatic match.
		res, e := tx.Exec(`update receipts set content=case when ?='auto' and json_extract(content,'$.matchMode')='auto'
		 and booking is not null and json_extract(content,'$.day')=? and json_extract(content,'$.total')=?
		 then json_set(?,'$.matchedAt',json_extract(content,'$.matchedAt')) else ? end,
		 booking=case when ?='auto' and json_extract(content,'$.matchMode')='auto'
		 and json_extract(content,'$.day')=? and json_extract(content,'$.total')=?
		 then booking else ? end
		 where uid=? and id=? and (?='' or content=?)`,
			b.MatchMode, b.Day, *b.Total, string(content), string(content), b.MatchMode, b.Day, *b.Total, ref, r.uid, r.PathValue("key"), expected, expected)
		if isUnique(e) {
			return bad("Buchung ist bereits einem Bon zugeordnet.")
		}
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n == 0 {
			if expected != "" {
				return problem{409, "Bon wurde geändert. Bitte neu laden."}
			}
			return problem{404, "Bon fehlt."}
		}
		return autoMatchReceipts(tx, r.uid)
	})
	return object{}, err
}
