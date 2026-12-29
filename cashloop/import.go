package main

import (
	"bytes"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"runtime/debug"
	"strings"
)

func readUpload(src io.Reader) ([]byte, error) {
	raw, e := io.ReadAll(io.LimitReader(src, maxFile+1))
	if e != nil || len(raw) == 0 || len(raw) > maxFile {
		return nil, bad("Datei fehlt oder größer als 16 MB.")
	}
	return raw, nil
}

func (a *app) seed() error {
	for _, file := range []*os.File{os.Stdin, os.Stdout} {
		info, err := file.Stat()
		if err != nil || info.Mode()&os.ModeCharDevice != 0 {
			return errors.New("Eingabe und Ausgabe auf Dateien umleiten.")
		}
	}
	raw, e := readUpload(os.Stdin)
	if e != nil {
		return e
	}
	code := token()
	e = a.write(func(tx *sql.Tx) error {
		var first, protected bool
		if err := tx.QueryRow(setupQuery).Scan(&first, &protected); err != nil {
			return err
		}
		if !first || protected {
			return errors.New("Bereits eingerichtet. Bitte den Eingang verwenden.")
		}
		_, err := tx.Exec("insert into bootstrap values(?)", digest(code))
		return err
	})
	if e != nil {
		return e
	}
	if _, e = fmt.Println(code); e != nil {
		return e
	}
	_, e = a.importExcel(1, raw)
	return e
}

func share(r *request) (any, error) {
	key, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || key == "" {
		return nil, problem{401, "Upload-Schlüssel ungültig."}
	}
	err := r.db.QueryRow("select id from users where upload=?", digest(key)).Scan(&r.uid)
	if err == sql.ErrNoRows {
		return nil, problem{401, "Upload-Schlüssel ungültig."}
	}
	if err != nil {
		return nil, err
	}
	if r.Method == "POST" {
		_, err = upload(r)
	}
	return object{"ok": true}, err
}

func upload(r *request) (any, error) {
	r.imports.Lock()
	defer r.imports.Unlock()
	if r.ContentLength < 0 {
		raw, e := readUpload(r.Body)
		if e != nil {
			return nil, e
		}
		if len(raw) >= 1<<20 {
			defer debug.FreeOSMemory()
		}
		return r.ingest(raw)
	}
	if r.ContentLength == 0 || r.ContentLength > maxFile {
		return nil, bad("Datei fehlt oder größer als 16 MB.")
	}
	if r.ContentLength >= 1<<20 {
		defer debug.FreeOSMemory()
	}
	raw := make([]byte, r.ContentLength)
	if _, err := io.ReadFull(r.Body, raw); err != nil {
		return nil, bad("Datei unvollständig.")
	}
	return r.ingest(raw)
}
func (r *request) ingest(raw []byte) (any, error) {
	if bytes.HasPrefix(raw, []byte("PK")) {
		return r.importExcel(r.uid, raw)
	}
	return r.readReceipt(raw)
}

const upsert = `insert into bookings values(?,?,?,?,?,?,?,?,?,?,?,0) on conflict(uid,id) do update set
 day=excluded.day,account=excluded.account,amount=excluded.amount,balance=excluded.balance,
 party=excluded.party,category=excluded.category,transfer=excluded.transfer,parent=excluded.parent`
const applyRules = `insert or ignore into edits(uid,id,role,category,transfer,party)
 select b.uid,b.id,r.role,r.category,r.transfer,r.party from bookings b
 join rules r on r.source=b.party and r.uid=b.uid where b.uid=? and b.rowid>?`
const badSplit = `select exists(select 1 from
 (select uid,parent,sum(amount) as total from bookings where uid=? and parent is not null group by uid,parent) c
 left join bookings p on c.uid=p.uid and c.parent=p.id
 where p.id is null or p.parent is not null or p.amount!=c.total)`
const markParents = `update bookings set original=(id in
 (select parent from bookings where uid=? and parent is not null)) where uid=?`
const detach = `update receipts set booking=null where uid=? and booking is not null
 and not exists(select 1 from bookings b where b.uid=receipts.uid and b.id=receipts.booking
 and b.original=0 and b.amount=-json_extract(receipts.content,'$.total'))`

const insertDetails = `insert into booking_details(uid,id,bank,kind,cadence,contract,counter_acct,purpose)
 values(?,?,?,?,?,?,?,?)`

func saveDetails(stmt *sql.Stmt, uid int, b booking) (sql.Result, error) {
	return stmt.Exec(uid, b.id, b.bank, b.kind, b.cadence, b.contract, b.counterAcct, b.purpose)
}

// The CLI can only enrich an exact previous import with one unambiguous owner.
func (a *app) enrich(raw []byte) (string, error) {
	var info string
	err := a.write(func(tx *sql.Tx) error {
		var uid, matches int
		if err := tx.QueryRow("select count(*),coalesce(min(uid),0) from imports where id=?", fileHash(raw)).Scan(&matches, &uid); err != nil {
			return err
		}
		if matches != 1 {
			return errors.New("Kein eindeutig zugeordneter Import. Bitte im eigenen Eingang hochladen.")
		}
		var e error
		info, e = addMissingDetails(tx, uid, raw)
		return e
	})
	return info, err
}

func addMissingDetails(tx *sql.Tx, uid int, raw []byte) (string, error) {
	const duplicate = "Dieser Export wurde bereits importiert."
	var missing bool
	err := tx.QueryRow(`select exists(select 1 from bookings b where b.uid=? and
	 not exists(select 1 from booking_details d where b.uid=d.uid and b.id=d.id))`, uid).Scan(&missing)
	if err != nil || !missing {
		return duplicate, err
	}
	stmt, err := tx.Prepare(insertDetails + " on conflict(uid,id) do nothing")
	if err != nil {
		return "", err
	}
	defer stmt.Close()
	var added int64
	if err = workbook(raw, func(b booking) error {
		res, e := saveDetails(stmt, uid, b)
		if e != nil {
			return e
		}
		n, e := res.RowsAffected()
		added += n
		return e
	}); err != nil {
		return "", err
	}
	if added == 0 {
		return duplicate, nil
	}
	return fmt.Sprintf("%d Buchungen ergänzt.", added), nil
}

func (a *app) importExcel(uid int, raw []byte) (object, error) {
	key := fileHash(raw)
	info := "Dieser Export wurde bereits importiert."
	var count, added int
	var duplicate bool
	err := a.write(func(tx *sql.Tx) error {
		err := tx.QueryRow("select count from imports where uid=? and id=?", uid, key).Scan(&count)
		if err != nil && err != sql.ErrNoRows {
			return err
		}
		duplicate = err == nil
		if duplicate {
			info, err = addMissingDetails(tx, uid, raw)
			if err != nil {
				return err
			}
			return autoMatchReceipts(tx, uid)
		}
		var last int64
		if e := tx.QueryRow("select coalesce(max(rowid),0) from bookings").Scan(&last); e != nil {
			return e
		}
		stmt, e := tx.Prepare(upsert)
		if e != nil {
			return e
		}
		defer stmt.Close()
		details, e := tx.Prepare(insertDetails + ` on conflict(uid,id) do update set
		 bank=excluded.bank,kind=excluded.kind,cadence=excluded.cadence,
		 contract=excluded.contract,counter_acct=excluded.counter_acct,purpose=excluded.purpose`)
		if e != nil {
			return e
		}
		defer details.Close()
		e = workbook(raw, func(b booking) error {
			count++
			_, err := stmt.Exec(uid, b.id, b.day, b.acct, b.account, b.amount, b.balance, b.party, b.category, b.transfer, b.parent)
			if err != nil {
				return err
			}
			_, err = saveDetails(details, uid, b)
			return err
		})
		if e != nil {
			return e
		}
		var invalid bool
		if e = tx.QueryRow(badSplit, uid).Scan(&invalid); e != nil {
			return e
		}
		if invalid {
			return bad("Unvollständige oder verschachtelte Aufteilung. Bitte einen vollständigen Export nutzen.")
		}
		if e = reconcileBunq(tx, uid); e != nil {
			return e
		}
		if _, e = tx.Exec(markParents, uid, uid); e != nil {
			return e
		}
		if _, e = tx.Exec(applyRules, uid, last); e != nil {
			return e
		}
		if _, e = tx.Exec(detach, uid); e != nil {
			return e
		}
		if e = autoMatchReceipts(tx, uid); e != nil {
			return e
		}
		if e = tx.QueryRow("select count(*) from bookings where uid=? and rowid>?", uid, last).Scan(&added); e != nil {
			return e
		}
		_, e = tx.Exec("insert into imports(uid,id,count,added) values(?,?,?,?)", uid, key, count, added)
		info = fmt.Sprintf("%d Buchungen geprüft, %d neu.", count, added)
		if e != nil || added == 0 {
			return e
		}
		return queueImportPush(tx, uid)
	})
	outcome := "committed"
	var invalidFile problem
	switch {
	case errors.As(err, &invalidFile) && invalidFile.status == 400:
		outcome = "rejected"
	case err != nil:
		outcome = "failed"
	case duplicate:
		outcome = "duplicate"
		a.metrics.rows.WithLabelValues("duplicate").Add(float64(count))
	default:
		a.metrics.rows.WithLabelValues("new").Add(float64(added))
		a.metrics.rows.WithLabelValues("existing").Add(float64(count - added))
	}
	a.metrics.excel.WithLabelValues(outcome).Inc()
	return object{"info": info}, err
}
