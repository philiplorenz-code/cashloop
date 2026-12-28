package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
)

type invoiceRecord struct {
	LegacyLink bool     `json:"legacyLink,omitempty"`
	Customer   string   `json:"customer,omitempty"`
	PaidOn     string   `json:"paidOn,omitempty"`
	Number     string   `json:"number"`
	Party      string   `json:"party"`
	Day        string   `json:"day"`
	Tax        *int64   `json:"tax,omitempty"`
	Gross      int64    `json:"gross"`
	Due        string   `json:"due"`
	Open       *int64   `json:"open"`
	Links      []string `json:"links"`
}

type invoiceKey struct{ number, customer, year string }

func (v invoiceRecord) key() invoiceKey {
	key := invoiceKey{number: v.Number, customer: v.Customer}
	if v.Customer != "" && len(v.Day) >= 4 {
		key.year = v.Day[:4]
	}
	return key
}

func invoiceWorkflowMessage(n int) string {
	return fmt.Sprintf("%d Ausgangsrechnungen übernommen oder aktualisiert.", n)
}

func importInvoiceWorkflow(r *request) (any, error) {
	var input struct {
		Rev      *int
		Archives [][]byte
		Items    []invoiceRecord
	}
	if r.decode(&input) != nil || input.Rev == nil || len(input.Archives) > 16 {
		return nil, invalid
	}
	var batch lexBatch
	if len(input.Archives) > 0 {
		if len(input.Items) != 0 {
			return nil, invalid
		}
		budget := int64(32 << 20)
		for _, raw := range input.Archives {
			if len(raw) > maxFile {
				return nil, invalid
			}
			if err := batch.parse(raw, &budget); err != nil {
				return nil, err
			}
		}
		input.Items = batch.items
	}
	if (len(input.Items) == 0 && len(batch.sections) == 0) || len(input.Items) > 5000 {
		return nil, invalid
	}
	seen := map[invoiceKey]bool{}
	for i := range input.Items {
		v := &input.Items[i]
		v.Number = strings.TrimSpace(v.Number)
		v.Party = strings.TrimSpace(v.Party)
		_, dayErr := time.Parse(time.DateOnly, v.Day)
		v.Customer = strings.TrimSpace(v.Customer)
		_, paidErr := time.Parse(time.DateOnly, v.PaidOn)
		if (v.Tax != nil && (*v.Tax < 0 || *v.Tax > v.Gross)) || len(v.Customer) > 90 || (v.PaidOn != "" && (paidErr != nil || v.Open == nil || *v.Open != 0)) {
			return nil, invalid
		}
		_, dueErr := time.Parse(time.DateOnly, v.Due)
		if !valid(v.Number, 90) || !valid(v.Party, 200) || seen[v.key()] || v.Gross <= 0 || v.Gross > 1e13 || dayErr != nil || (v.Due != "" && dueErr != nil) || (v.Open != nil && (*v.Open < 0 || *v.Open > v.Gross)) {
			return nil, bad(fmt.Sprintf("Rechnung %d prüfen.", i+1))
		}
		seen[v.key()] = true
	}
	changed, reports := 0, 0
	err := r.write(func(tx *sql.Tx) error {
		var current int
		var raw string
		if e := tx.QueryRow("select rev,coalesce(json_extract(prefs,'$.invoices'),'[]') from users where id=?", r.uid).Scan(&current, &raw); e != nil {
			return e
		}
		if current != *input.Rev {
			return problem{409, "Anderes Fenster hat Änderungen gespeichert. Bitte neu laden."}
		}
		var old []invoiceRecord
		if e := json.Unmarshal([]byte(raw), &old); e != nil {
			return e
		}
		merged := make(map[invoiceKey]invoiceRecord, len(old)+len(input.Items))
		byNumber := map[string][]invoiceRecord{}
		for _, v := range old {
			byNumber[v.Number] = append(byNumber[v.Number], v)
			merged[v.key()] = v
		}
		for _, v := range input.Items {
			prior, exists := merged[v.key()]
			// A generic CSV upload cannot disambiguate customer-specific entries.
			if v.Customer == "" {
				for _, other := range byNumber[v.Number] {
					if other.Customer != "" {
						return bad("Diese Nummer hat eine Kundennummer. Bitte das Lexware-Archiv verwenden.")
					}
				}
			} else if seen[invoiceKey{number: v.Number}] {
				return bad("Rechnung ohne Kundennummer bereits vorhanden. Zuordnung zuerst prüfen.")
			}
			if legacy, ok := merged[invoiceKey{number: v.Number}]; v.Customer != "" && ok {
				if legacy.Party != v.Party || legacy.Day != v.Day || legacy.Gross != v.Gross || exists {
					return bad("Rechnung ohne Kundennummer bereits vorhanden. Zuordnung zuerst prüfen.")
				}
				prior = legacy
				prior.LegacyLink = true
				delete(merged, legacy.key())
			}
			same := prior.Party == v.Party && prior.Gross == v.Gross && prior.Day == v.Day
			if len(prior.Links) > 0 && !same {
				return bad("Eine geänderte Rechnung hat bereits verknüpfte Zahlungen. Prüfe zuerst die Zuordnung für " + v.Number + ".")
			}
			openSame := (prior.Open == nil && v.Open == nil) || (prior.Open != nil && v.Open != nil && *prior.Open == *v.Open)
			if exists && same && v.Tax == nil {
				v.Tax = prior.Tax
			}
			taxSame := (v.Tax == nil && prior.Tax == nil) || (v.Tax != nil && prior.Tax != nil && *v.Tax == *prior.Tax)
			if exists && same && taxSame && openSame && prior.Due == v.Due && prior.PaidOn == v.PaidOn {
				continue
			}
			v.LegacyLink = prior.LegacyLink
			v.Links = append([]string{}, prior.Links...)
			merged[v.key()] = v
			changed++
		}
		var saveErr error
		reports, saveErr = saveLexSections(tx, r.uid, batch.sections)
		if saveErr != nil {
			return saveErr
		}
		if changed == 0 && reports == 0 {
			return nil
		}
		result := make([]invoiceRecord, 0, len(merged))
		for _, v := range merged {
			result = append(result, v)
		}
		slices.SortFunc(result, func(a, b invoiceRecord) int {
			if a.Day != b.Day {
				return strings.Compare(b.Day, a.Day)
			}
			if a.Number == b.Number {
				return strings.Compare(a.Customer, b.Customer)
			}
			return strings.Compare(a.Number, b.Number)
		})
		bytes, e := json.Marshal(result)
		if e != nil {
			return e
		}
		var size int
		if e = tx.QueryRow("select length(cast(json_set(prefs,'$.invoices',json(?)) as blob)) from users where id=?", string(bytes), r.uid).Scan(&size); e != nil {
			return e
		}
		if size > 500000 {
			return bad("Das Profil hat zu viele Daten. Wähle einen kleineren Zeitraum.")
		}
		if _, e = tx.Exec("update users set prefs=json_set(prefs,'$.invoices',json(?)),rev=rev+1 where id=?", string(bytes), r.uid); e != nil {
			return e
		}
		return recordInvoiceWorkflow(tx, r.uid, changed)
	})
	return object{"changed": changed, "reports": reports}, err
}
