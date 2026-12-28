package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"time"

	"github.com/fernet/fernet-go"
)

type policyDocument struct {
	Name    string   `json:"name"`
	Pages   []string `json:"pages"`
	Scanned []int    `json:"scanned,omitempty"`
}
type policy struct {
	ID        string            `json:"id"`
	Rev       int               `json:"rev"`
	Name      string            `json:"name"`
	Kind      string            `json:"kind"`
	Docs      []policyDocument  `json:"docs,omitempty"`
	Values    map[string]string `json:"values"`
	Notes     string            `json:"notes"`
	Confirmed bool              `json:"confirmed"`
	Analysis  *policyAnalysis   `json:"analysis,omitempty"`
}
type policyRequest struct {
	Policy policy `json:"policy"`
}

var policyFields = map[string]string{
	"start": "Versicherungsbeginn", "end": "Ende des Versicherungsschutzes für neue Fälle", "until": "Ende der BU-Rentenzahlung", "retirement": "Rentenbeginn", "asof": "Stand der Angaben",
	"bu": "vertragliche BU-Rente monatlich", "pension": "garantierte Altersrente monatlich", "projected": "unverbindliche Altersrente monatlich", "capital": "garantierte Kapitaloption bei Ablauf", "balance": "aktueller Fondswert", "surrender": "aktueller Rückkaufswert", "saving": "monatliche Fonds-Sparrate nach Kosten", "premium": "monatlicher Beitrag",
}

func (p policy) validate() error {
	if p.Values == nil || !valid(strings.TrimSpace(p.Name), 150) || len(p.Notes) > 8000 || len(p.Docs) > 20 {
		return invalid
	}
	switch p.Kind {
	case "bu", "pension", "fund", "other":
	default:
		return invalid
	}
	size := 0
	for _, d := range p.Docs {
		if !valid(d.Name, 240) || len(d.Pages) == 0 || len(d.Pages) > 250 || len(d.Scanned) > 250 {
			return invalid
		}
		for _, s := range d.Pages {
			size += len(s)
		}
	}
	if size > 700000 {
		return bad("Bitte die relevanten Unterlagen auf 700 KB Text pro Vertrag begrenzen.")
	}
	for key, v := range p.Values {
		if _, ok := policyFields[key]; !ok {
			return invalid
		}
		if v == "" {
			continue
		}
		if policyDate(key) {
			if _, err := time.Parse(time.DateOnly, v); err != nil {
				return invalid
			}
		} else if n, err := cents(v); err != nil || n < 0 || strings.Contains(v, ",") {
			return invalid
		}
	}
	if p.Values["start"] != "" && p.Values["end"] != "" && p.Values["start"] > p.Values["end"] {
		return bad("Versicherungsbeginn und Ende prüfen.")
	}
	return nil
}
func policyDate(key string) bool {
	return key == "start" || key == "end" || key == "until" || key == "retirement" || key == "asof"
}

func (a *app) unsealPolicy(raw []byte, uid int, id string) (policy, error) {
	var record struct {
		UID    int
		Policy policy
	}
	text := fernet.VerifyAndDecrypt(raw, 0, []*fernet.Key{a.key})
	if text == nil || json.Unmarshal(text, &record) != nil || record.UID != uid || record.Policy.ID != id {
		return policy{}, errors.New("Vertragsdaten ungültig")
	}
	return record.Policy, nil
}

func (a *app) loadPolicy(uid int, id string) (policy, error) {
	var raw []byte
	e := a.db.QueryRow("select sealed from policies where uid=? and id=?", uid, id).Scan(&raw)
	if e == sql.ErrNoRows {
		return policy{}, problem{404, "Vertrag nicht gefunden."}
	}
	if e != nil {
		return policy{}, e
	}
	return a.unsealPolicy(raw, uid, id)
}

func listPolicies(r *request) (any, error) {
	if id := r.URL.Query().Get("id"); id != "" {
		p, e := r.loadPolicy(r.uid, id)
		return object{"policy": p, "uid": r.uid}, e
	}
	rows, e := r.db.Query("select id,sealed from policies where uid=? order by rowid desc", r.uid)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	items := []policy{}
	for rows.Next() {
		var id string
		var raw []byte
		if e = rows.Scan(&id, &raw); e != nil {
			return nil, e
		}
		p, e := r.unsealPolicy(raw, r.uid, id)
		if e != nil {
			return nil, e
		}
		p.Docs = nil
		p.Notes = ""
		if p.Analysis != nil {
			p.Analysis = &policyAnalysis{}
		}
		items = append(items, p)
	}
	return object{"items": items, "uid": r.uid}, rows.Err()
}

var policyConflict = problem{409, "Der Vertrag wurde geändert. Bitte neu öffnen."}

func (a *app) storePolicy(uid int, p policy, grant string) (policy, error) {
	create := p.ID == ""
	if create {
		p.ID = token()
		p.Rev = 0
	}
	p.Rev++
	raw, e := json.Marshal(object{"UID": uid, "Policy": p})
	if e != nil {
		return p, e
	}
	sealed, e := fernet.EncryptAndSign(raw, a.key)
	if e != nil {
		return p, e
	}
	if create {
		_, e = a.db.Exec("insert into policies(uid,id,rev,sealed) values(?,?,?,?)", uid, p.ID, p.Rev, sealed)
	} else {
		res, err := a.db.Exec("update policies set rev=?,sealed=?,grant_hash=null,expires=null where uid=? and id=? and rev=? and (?='' or (grant_hash=? and expires>unixepoch()))", p.Rev, sealed, uid, p.ID, p.Rev-1, grant, grant)
		if err != nil {
			return p, err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return p, policyConflict
		}
	}
	return p, e
}

func policyAction(r *request) (any, error) {
	var b policyRequest
	if r.decode(&b) != nil {
		return nil, invalid
	}
	p := b.Policy
	action := r.PathValue("action")
	if action == "delete" || action == "revoke" || action == "share" {
		code := ""
		query := "delete from policies where uid=? and id=? and rev=?"
		args := []any{r.uid, p.ID, p.Rev}
		if action == "share" {
			code = token()[:18]
			query = "update policies set grant_hash=?,expires=unixepoch()+900 where uid=? and id=? and rev=?"
			args = append([]any{digest(code)}, args...)
		} else if action == "revoke" {
			query = "update policies set grant_hash=null,expires=null where uid=? and id=? and rev=?"
		}
		res, e := r.db.Exec(query, args...)
		if e != nil {
			return nil, e
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return nil, policyConflict
		}
		return object{"code": code}, nil
	}
	if action == "analyze" {
		prior, e := r.loadPolicy(r.uid, p.ID)
		if e != nil {
			return nil, e
		}
		if prior.Rev != p.Rev {
			return nil, policyConflict
		}
		return r.analyzePolicy(prior)
	}
	if action != "save" {
		return nil, invalid
	}
	if e := p.validate(); e != nil {
		return nil, e
	}
	p.Analysis = nil
	if p.ID != "" {
		prior, e := r.loadPolicy(r.uid, p.ID)
		if e != nil {
			return nil, e
		}
		if prior.Rev != p.Rev {
			return nil, policyConflict
		}
		if reflect.DeepEqual(prior.Docs, p.Docs) && prior.Kind == p.Kind {
			p.Analysis = prior.Analysis
		} else {
			p.Confirmed = false
		}
	} else if len(p.Docs) > 0 {
		p.Confirmed = false
	}
	saved, e := r.storePolicy(r.uid, p, "")
	return object{"policy": saved}, e
}
