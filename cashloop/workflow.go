package main

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"time"
)

func workflowStatus(r *request) (any, error) {
	var paper bool
	if err := r.db.QueryRow("select coalesce(json_extract(prefs,'$.paperlessWorkflow'),0)=1 from users where id=?", r.uid).Scan(&paper); err != nil {
		return nil, err
	}
	bunq, err := r.loadBunq(r.uid)
	if err != nil {
		return nil, err
	}
	rows, err := r.db.Query("select kind,status,created,coalesce(finished,0),attempt,message from workflow_runs where uid=? order by id desc limit 24", r.uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	runs := []object{}
	for rows.Next() {
		var created, finished, attempt int64
		var kind, status, message string
		if err := rows.Scan(&kind, &status, &created, &finished, &attempt, &message); err != nil {
			return nil, err
		}
		runs = append(runs, object{"kind": kind, "status": status, "created": created, "finished": finished, "attempt": attempt, "message": message})
	}
	return object{"runs": runs, "paperSchedule": paper, "bunqReady": bunq.Access != "" && len(bunq.Selected) > 0, "bunqSchedule": bunq.Automatic}, rows.Err()
}

func queueWorkflow(r *request) (any, error) {
	kind := r.PathValue("kind")
	switch kind {
	case "bunq":
		s, err := r.loadBunq(r.uid)
		if err != nil {
			return nil, err
		}
		if s.Access == "" || len(s.Selected) == 0 {
			return nil, bad("Verbinde bunq und wähle Konten aus.")
		}
	case "paperless":
		s, err := r.secret(r.db, r.uid, "paper")
		if err != nil {
			return nil, err
		}
		if s.URL == "" || s.Token == "" {
			return nil, bad("Verbinde zuerst Paperless.")
		}
	default:
		return nil, invalid
	}
	return object{"queued": true}, r.enqueue(r.Context(), r.uid, kind, time.Now().Unix())
}

func (a *app) enqueue(ctx context.Context, uid int, kind string, now int64) error {
	_, err := a.db.ExecContext(ctx, "insert into workflow_runs(uid,kind,status,created,ready) values(?,?,'queued',?,?) on conflict do nothing", uid, kind, now, now)
	return err
}

// The deployment uses one replica. Repeating an interrupted bunq import is
// idempotent and Paperless workflows are read-only.
func (a *app) workflowScheduler(ctx context.Context) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	next := time.Time{}
	for {
		now := time.Now()
		if now.After(next) {
			a.db.ExecContext(ctx, "update workflow_runs set status='queued', ready=0 where status='running' and attempt<3")
			a.db.ExecContext(ctx, "update workflow_runs set status='failed',finished=?,message='Lauf nach Neustart unterbrochen.' where status='running'", time.Now().Unix())
			a.scheduleWorkflows(ctx, now.Unix())
			next = now.Add(time.Minute)
		}
		for ctx.Err() == nil && a.runWorkflow(ctx, time.Now().Unix()) {
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (a *app) scheduleWorkflows(ctx context.Context, now int64) {
	a.db.ExecContext(ctx, `insert into workflow_runs(uid,kind,status,created,ready)
      select uid,'articles','queued',?,? from article_grants g
      where not exists(select 1 from workflow_runs w where w.uid=g.uid and w.kind='articles' and w.created>?) on conflict do nothing`, now, now, now-21600)
	for _, spec := range []struct {
		kind, key string
		every     int64
	}{
		{"bunq", "bunq", 3600}, {"paperless", "paper", 21600},
	} {
		rows, err := a.db.QueryContext(ctx, "select i.uid from integrations i join users u on u.id=i.uid where i.key=? and i.uid>0 and (?!='paperless' or json_extract(u.prefs,'$.paperlessWorkflow')=1) and not exists(select 1 from workflow_runs w where w.uid=i.uid and w.kind=? and w.created>?)", spec.key, spec.kind, spec.kind, now-spec.every)
		if err != nil {
			continue
		}
		var candidates []int
		for rows.Next() {
			var uid int
			if rows.Scan(&uid) == nil {
				candidates = append(candidates, uid)
			}
		}
		rows.Close()
		for _, uid := range candidates {
			if spec.kind == "bunq" {
				s, err := a.loadBunq(uid)
				if err != nil || !s.Automatic || s.Access == "" || len(s.Selected) == 0 {
					continue
				}
			}
			a.enqueue(ctx, uid, spec.kind, now)
		}
	}
}

func (a *app) runWorkflow(ctx context.Context, now int64) bool {
	var id int64
	var uid, attempt int
	var kind string
	err := a.db.QueryRowContext(ctx, "update workflow_runs set status='running',attempt=attempt+1 where id=(select id from workflow_runs where status='queued' and ready<=? order by ready,id limit 1) returning id,uid,kind,attempt", now).Scan(&id, &uid, &kind, &attempt)
	if err != nil {
		return false
	}
	started := time.Now()
	outcome := "failed"
	defer func() { a.metrics.job(kind, outcome, started) }()
	message, success, retry := a.workflowStep(ctx, uid, kind)
	if ctx.Err() != nil {
		outcome = "cancelled"
		return false
	}
	status := "done"
	ready := now
	var finished any = time.Now().Unix()
	if !success {
		status = "failed"
		if retry && attempt < 3 {
			status = "queued"
			ready = time.Now().Unix() + int64(attempt)*60
			finished = nil
			message += " Neuer Versuch eingeplant."
		}
	}
	_, err = a.db.ExecContext(ctx, "update workflow_runs set status=?,message=?,ready=?,finished=? where id=?", status, message, ready, finished, id)
	if err != nil {
		return false
	}
	if success {
		outcome = "success"
	} else if status == "queued" {
		outcome = "retry"
	}
	_, _ = a.db.ExecContext(ctx, "delete from workflow_runs where uid=? and status in ('done','failed') and id not in (select id from workflow_runs where uid=? order by id desc limit 100)", uid, uid)
	return true
}

func (a *app) workflowStep(ctx context.Context, uid int, kind string) (message string, success, retry bool) {
	switch kind {
	case "articles":
		if err := a.refreshArticles(ctx, uid); err != nil {
			return "Notion-Abruf fehlgeschlagen. Artikelfreigabe prüfen.", false, true
		}
		return "Artikelabgleich abgeschlossen.", true, false
	case pushImportKind:
		return a.pushImportStep(ctx, uid)
	case "bunq":
		l := &bunqLocks[uid%len(bunqLocks)]
		l.Lock()
		defer l.Unlock()
		s, err := a.loadBunq(uid)
		if err != nil {
			return "bunq-Verbindung konnte nicht gelesen werden.", false, true
		}
		if s.Access == "" || len(s.Selected) == 0 {
			return "bunq verbinden und Konten auswählen.", false, false
		}
		if err = a.refreshBunq(ctx, uid, &s, true); err != nil {
			return "Abruf fehlgeschlagen. Prüfe Freigabe und Kontoauswahl.", false, true
		}
		return "Buchungen synchronisiert.", true, false
	case "paperless":
		p, err := a.secret(a.db, uid, "paper")
		if err != nil {
			return "Paperless-Verbindung konnte nicht gelesen werden.", false, true
		}
		if p.URL == "" || p.Token == "" {
			return "Paperless verbinden.", false, false
		}
		result, err := documents(&request{app: a, Request: (&http.Request{}).WithContext(ctx), uid: uid})
		if err != nil {
			return "Dokumente konnten nicht gelesen werden. Prüfe Adresse und Token.", false, true
		}
		docs, _ := result.([]object)
		return fmt.Sprintf("%d freigegebene Dokumente gefunden.", len(docs)), true, false
	default:
		return "Unbekannter Ablauf.", false, false
	}
}

func recordInvoiceWorkflow(tx *sql.Tx, uid, count int) error {
	now := time.Now().Unix()
	if _, err := tx.Exec("insert or replace into health_imports values(?,?)", uid, now); err != nil {
		return err
	}
	_, err := tx.Exec("insert into workflow_runs(uid,kind,status,created,ready,finished,attempt,message) values(?,'lexware','done',?,?,?,1,?)", uid, now, now, now, invoiceWorkflowMessage(count))
	if err != nil {
		return err
	}
	_, err = tx.Exec("delete from workflow_runs where uid=? and status in ('done','failed') and id not in (select id from workflow_runs where uid=? order by id desc limit 100)", uid, uid)
	return err
}
