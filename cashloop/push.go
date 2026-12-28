package main

import (
	"context"
	"crypto/ecdh"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/SherClockHolmes/webpush-go"
	"github.com/fernet/fernet-go"
)

const pushImportKind = "push-inbox"

var webPushClient = &http.Client{
	Timeout: 8 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

func validPushEndpoint(endpoint string) bool {
	if len(endpoint) > 2048 {
		return false
	}
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Fragment != "" ||
		(u.Port() != "" && u.Port() != "443") || len(u.Path) < 2 {
		return false
	}
	host := u.Hostname()
	return strings.HasSuffix(host, ".push.apple.com") ||
		host == "fcm.googleapis.com" || host == "updates.push.services.mozilla.com"
}

func validPushSubscription(sub webpush.Subscription) bool {
	if !validPushEndpoint(sub.Endpoint) || len(sub.Keys.Auth) > 24 || len(sub.Keys.P256dh) > 88 {
		return false
	}
	auth, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(sub.Keys.Auth, "="))
	if err != nil || len(auth) != 16 {
		return false
	}
	key, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(sub.Keys.P256dh, "="))
	if err != nil {
		return false
	}
	_, err = ecdh.P256().NewPublicKey(key)
	return err == nil
}

func (a *app) pushKeys() (config, error) {
	keys, err := a.secret(a.db, 0, "web-push")
	if err != nil || keys.Access != "" {
		return keys, err
	}
	err = a.write(func(tx *sql.Tx) error {
		keys, err = a.secret(tx, 0, "web-push")
		if err != nil || keys.Access != "" {
			return err
		}
		keys.Token, keys.Access, err = webpush.GenerateVAPIDKeys()
		if err != nil {
			return err
		}
		return a.save(tx, 0, "web-push", keys)
	})
	return keys, err
}

func pushSettings(r *request) (any, error) {
	keys, err := r.pushKeys()
	return object{"publicKey": keys.Access}, err
}

func pushDevice(r *request) (any, error) {
	var input struct {
		webpush.Subscription
		Imports bool
	}
	if err := r.decode(&input); err != nil || !validPushEndpoint(input.Endpoint) {
		return nil, bad("Das Gerät hat keine unterstützte Push-Adresse geliefert.")
	}
	id := digest(input.Endpoint)
	owner := []any{id, r.uid, r.site}
	switch r.PathValue("action") {
	case "status":
		var imports bool
		err := r.db.QueryRowContext(r.Context(),
			"select imports from push_devices where id=? and uid=? and origin=?", owner...).Scan(&imports)
		if errors.Is(err, sql.ErrNoRows) {
			return object{"enabled": false}, nil
		}
		return object{"enabled": true, "imports": imports}, err
	case "enable":
		return object{"enabled": true, "imports": input.Imports}, r.enablePush(id, input.Subscription, input.Imports)
	case "disable":
		_, err := r.db.ExecContext(r.Context(), "delete from push_devices where id=? and uid=? and origin=?", owner...)
		return object{"enabled": false}, err
	case "preferences":
		result, err := r.db.ExecContext(r.Context(), "update push_devices set imports=? where id=? and uid=? and origin=?",
			input.Imports, id, r.uid, r.site)
		if err != nil {
			return nil, err
		}
		count, err := result.RowsAffected()
		if err == nil && count == 0 {
			return nil, problem{404, "Aktiviere Push auf diesem Gerät erneut."}
		}
		return object{"enabled": true, "imports": input.Imports}, err
	case "test":
		return r.testPush(id)
	default:
		return nil, invalid
	}
}

func (r *request) enablePush(id string, subscription webpush.Subscription, imports bool) error {
	if !validPushSubscription(subscription) {
		return bad("Die Push-Registrierung des Browsers ist ungültig.")
	}
	raw, err := json.Marshal(subscription)
	if err != nil {
		return err
	}
	sealed, err := fernet.EncryptAndSign(raw, r.key)
	if err != nil {
		return err
	}
	return r.write(func(tx *sql.Tx) error {
		updated, err := tx.Exec("update push_devices set sealed=?,imports=? where id=? and uid=? and origin=?",
			sealed, imports, id, r.uid, r.site)
		if err != nil {
			return err
		}
		count, err := updated.RowsAffected()
		if err != nil || count > 0 {
			return err
		}
		created, err := tx.Exec(`insert into push_devices(id,uid,origin,sealed,imports)
			select ?,?,?,?,? where (select count(*) from push_devices where uid=?)<16
			on conflict do nothing`, id, r.uid, r.site, sealed, imports, r.uid)
		if err != nil {
			return err
		}
		count, err = created.RowsAffected()
		if err == nil && count == 0 {
			return problem{409, "Dieses Gerät ist bereits für ein anderes Profil registriert oder das Gerätelimit ist erreicht."}
		}
		return err
	})
}

type pushRecipient struct {
	id, origin string
	sealed     []byte
}

func (a *app) deliverPush(ctx context.Context, recipient pushRecipient, kind string) (bool, error) {
	raw := fernet.VerifyAndDecrypt(recipient.sealed, 0, []*fernet.Key{a.key})
	var sub webpush.Subscription
	if json.Unmarshal(raw, &sub) != nil || !validPushSubscription(sub) {
		return false, errors.New("Push-Registrierung konnte nicht gelesen werden")
	}
	keys, err := a.pushKeys()
	if err != nil {
		return false, err
	}
	subscriber := a.origin
	if !strings.HasPrefix(subscriber, "https://") {
		subscriber = recipient.origin
	}
	if !strings.HasPrefix(subscriber, "https://") {
		subscriber = "cashloop@localhost"
	}
	payload, _ := json.Marshal(object{"kind": kind})
	client := a.pushClient
	if client == nil {
		client = webPushClient
	}
	// The message contains a fixed event type. Neither amounts, accounts nor names
	// are included in push payloads or written to delivery logs.
	response, err := webpush.SendNotificationWithContext(ctx, payload, &sub, &webpush.Options{
		HTTPClient: client, Subscriber: subscriber, VAPIDPublicKey: keys.Access, VAPIDPrivateKey: keys.Token,
		TTL: 3600, Topic: "cashloop-" + kind, Urgency: webpush.UrgencyNormal,
	})
	if err != nil {
		return false, errors.New("Push-Dienst nicht erreichbar")
	}
	defer response.Body.Close()
	if response.StatusCode == 404 || response.StatusCode == 410 {
		_, err = a.db.ExecContext(ctx, "delete from push_devices where id=? and sealed=?",
			recipient.id, recipient.sealed)
		return false, err
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return false, fmt.Errorf("Push-Dienst antwortete mit %d", response.StatusCode)
	}
	return true, nil
}

func (r *request) testPush(id string) (any, error) {
	device := pushRecipient{id: id, origin: r.site}
	err := r.db.QueryRowContext(r.Context(), `update push_devices set last_test=unixepoch()
		where id=? and uid=? and origin=? and last_test<=unixepoch()-15 returning sealed`,
		id, r.uid, r.site).Scan(&device.sealed)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, problem{429, "Aktiviere Push auf diesem Gerät oder warte 15 Sekunden vor dem nächsten Test."}
	}
	if err != nil {
		return nil, err
	}
	accepted, err := r.deliverPush(r.Context(), device, "test")
	if err != nil {
		return nil, problem{502, "Der Push-Dienst hat die Testnachricht nicht angenommen."}
	}
	if !accepted {
		return nil, problem{410, "Die Geräteanmeldung ist abgelaufen. Aktiviere Push erneut."}
	}
	return object{"accepted": true}, nil
}

func queueImportPush(tx *sql.Tx, uid int) error {
	_, err := tx.Exec(`insert into workflow_runs(uid,kind,status,created,ready)
		select ?,?,'queued',unixepoch(),unixepoch()
		where exists (select 1 from push_devices where uid=? and imports=1) on conflict do nothing`,
		uid, pushImportKind, uid)
	return err
}

func (a *app) pushImportStep(ctx context.Context, uid int) (string, bool, bool) {
	rows, err := a.db.QueryContext(ctx, "select id,origin,sealed from push_devices where uid=? and imports=1", uid)
	if err != nil {
		return "Push-Geräte konnten nicht geladen werden.", false, true
	}
	var recipients []pushRecipient
	for rows.Next() {
		var recipient pushRecipient
		if err = rows.Scan(&recipient.id, &recipient.origin, &recipient.sealed); err != nil {
			break
		}
		recipients = append(recipients, recipient)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return "Push-Geräte konnten nicht geladen werden.", false, true
	}
	sent, failed := 0, 0
	for _, recipient := range recipients {
		if ctx.Err() != nil {
			break
		}
		ok, err := a.deliverPush(ctx, recipient, "inbox")
		if err != nil {
			failed++
		} else if ok {
			sent++
		}
	}
	if failed > 0 {
		return fmt.Sprintf("%d angenommen, %d fehlgeschlagen.", sent, failed), false, false
	}
	if sent == 0 {
		return "Keine aktiven Geräte für Importmeldungen.", true, false
	}
	return fmt.Sprintf("Push-Dienst hat %d Meldungen angenommen.", sent), true, false
}
