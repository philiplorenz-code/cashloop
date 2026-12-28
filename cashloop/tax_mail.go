package main

import (
	"context"
	"crypto/tls"
	"database/sql"
	"encoding/json"
	"errors"
	"html"
	"io"
	"net"
	"net/mail"
	"os"
	"strings"
	"time"

	"github.com/emersion/go-imap"
	imapclient "github.com/emersion/go-imap/client"
)

// An operator-provisioned mailbox is dedicated to one verified address and
// one firm. No host, port, password or folder can be supplied by a message.
type taxMailbox struct{ Host, User, Password, Address, Firm string }
type taxWatch struct {
	Validity, Next          uint32
	Mailbox, Sender, Thread string
}

const taxFollowText = "Guten Tag,\n\nkönnten Sie mir bitte kurz den Stand meiner Anfrage mitteilen?\n\nVielen Dank und freundliche Grüße"

var errMailbox = errors.New("Antwortpostfach prüfen")

func mailboxConfig() (taxMailbox, error) {
	var box taxMailbox
	f, e := os.ReadFile(os.Getenv("CASHLOOP_TAX_MAILBOX_FILE"))
	if e != nil || json.Unmarshal(f, &box) != nil || !validAddress(box.Address) || !validAddress(box.Firm) || box.Host == "" || box.User == "" || box.Password == "" {
		return box, errMailbox
	}
	return box, nil
}
func (b taxMailbox) fingerprint() string {
	return digest(b.Host + "\n" + b.User + "\n" + b.Address + "\n" + b.Firm)
}
func classifyTaxReply(h mail.Header, firm, thread string) string {
	from, e := mail.ParseAddress(h.Get("From"))
	refs := " " + strings.Join(strings.Fields(h.Get("References")+" "+h.Get("In-Reply-To")), " ") + " "
	auto := strings.ToLower(h.Get("Auto-Submitted"))
	if e == nil && strings.EqualFold(from.Address, firm) && (auto == "" || auto == "no") && strings.Contains(refs, " <"+thread+"> ") {
		return "Antwort erkannt · Inhalt im Postfach prüfen"
	}
	return "Unklarer Eingang · Nachfassen gestoppt"
}

// EXAMINE and BODY.PEEK only. Even one unrelated new message or a UID gap
// prevents unattended delivery. Never retrieve message bodies or attachments.
func inspectMailbox(ctx context.Context, b taxMailbox, w taxWatch) (taxWatch, string, error) {
	ctx, cancel := context.WithTimeout(ctx, 18*time.Second)
	defer cancel()
	dialer := tls.Dialer{Config: &tls.Config{MinVersion: tls.VersionTLS12}}
	conn, e := dialer.DialContext(ctx, "tcp", net.JoinHostPort(b.Host, "993"))
	if e != nil {
		return w, "", errMailbox
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	c, e := imapclient.New(conn)
	if e != nil || c.Login(b.User, b.Password) != nil {
		return w, "", errMailbox
	}
	box, e := c.Select("INBOX", true)
	if e != nil || box.UidValidity == 0 || box.UidNext == 0 {
		return w, "", errMailbox
	}
	if w.Validity == 0 {
		w.Validity = box.UidValidity
		w.Next = box.UidNext
		w.Mailbox = b.fingerprint()
		return w, "", nil
	}
	if w.Mailbox != b.fingerprint() || w.Validity != box.UidValidity || box.UidNext < w.Next {
		return w, "", errMailbox
	}
	if box.UidNext == w.Next {
		return w, "", nil
	}
	if box.UidNext-w.Next > 50 {
		return w, "", errMailbox
	}
	ids := new(imap.SeqSet)
	ids.AddRange(w.Next, box.UidNext-1)
	fields := &imap.BodySectionName{Peek: true, BodyPartName: imap.BodyPartName{Specifier: imap.HeaderSpecifier, Fields: []string{"From", "Auto-Submitted", "In-Reply-To", "References"}}}
	msgs := make(chan *imap.Message, 50)
	if e = c.UidFetch(ids, []imap.FetchItem{fields.FetchItem()}, msgs); e != nil {
		return w, "", errMailbox
	}
	result := "Unklarer Eingang · Nachfassen gestoppt"
	for m := range msgs {
		body := m.GetBody(fields)
		if body == nil {
			continue
		}
		msg, e := mail.ReadMessage(io.LimitReader(body, 32768))
		if e != nil {
			continue
		}
		if s := classifyTaxReply(msg.Header, b.Firm, w.Thread); strings.HasPrefix(s, "Antwort") {
			result = s
		}
	}
	return w, result, nil
}

type taxInspector func(context.Context, taxMailbox, taxWatch) (taxWatch, string, error)

func (a *app) followTax(ctx context.Context, uid int, now time.Time, inspect taxInspector) {
	d, e := a.loadTax(a.db, uid)
	if e != nil {
		return
	}
	day := now.Format(time.DateOnly)
	for _, v := range d.Cases {
		if v.Owner != "Bei der Kanzlei" || len(v.Messages) == 0 {
			continue
		}
		m := v.Messages[len(v.Messages)-1]
		if m.Watch == nil || m.Status != "An SMTP übergeben" {
			continue
		}
		due := day >= m.Follow
		box, e := mailboxConfig()
		result := "Postfach prüfen · Nachfassen gestoppt"
		if e == nil && m.Watch.Mailbox == box.fingerprint() {
			_, s, e := inspect(ctx, box, *m.Watch)
			if e == nil {
				result = s
			}
		}
		if day > m.Follow && result == "" {
			result = "Termin verpasst · Nachfassen gestoppt"
		}
		if result == "" && !due {
			continue
		}
		if ctx.Err() != nil {
			return
		}
		var cfg config
		var send, changed bool
		next := taxMessage{ID: token(), Day: day, Status: result}
		e = a.write(func(tx *sql.Tx) error {
			desk, e := a.loadTax(tx, uid)
			if e != nil {
				return e
			}
			live := desk.find(v.ID)
			if live == nil || live.Owner != "Bei der Kanzlei" || len(live.Messages) == 0 {
				return nil
			}
			last := &live.Messages[len(live.Messages)-1]
			if last.ID != m.ID || last.Watch == nil {
				return nil
			}
			if result == "" {
				cfg, e = a.secret(tx, 0, "smtp")
				if e != nil {
					return e
				}
				reply, e := a.secret(tx, uid, "mail")
				if e != nil {
					return e
				}
				var admin bool
				if e = tx.QueryRow("select admin from users where id=?", uid).Scan(&admin); e != nil {
					return e
				}
				if !admin || reply.Address != box.Address || cfg.Sender != m.Watch.Sender || m.To != box.Firm || cfg.Host == "" {
					next.Status = "Verbindung geändert · Nachfassen gestoppt"
				} else {
					send = true
					cfg.Address = box.Address
					cfg.Sub = m.Watch.Thread
					next.Subject = "Re: " + m.Subject
					next.Text = taxFollowText
					next.To = m.To
					next.Status = "Versand ungeklärt"
				}
			}
			last.Watch = nil
			live.Messages = append(live.Messages, next)
			if !send {
				live.Owner = "Bei mir"
			}
			changed = true
			return a.storeTax(tx, uid, &desk)
		})
		if e != nil || !changed {
			continue
		}
		if send {
			_ = a.dispatchTax(uid, v.ID, cfg, next)
		}
		a.taxPush(ctx, uid)
	}
}

func (a *app) dispatchTax(uid int, id string, cfg config, m taxMessage) error {
	start := time.Now()
	status := "An SMTP übergeben"
	if a.send(cfg, m.To, m.Subject, "<pre>"+html.EscapeString(m.Text)+"</pre>", m.Text) != nil {
		status = "Versand prüfen"
		a.metrics.job("tax_mail", "failed", start)
	} else {
		a.metrics.job("tax_mail", "success", start)
	}
	return a.write(func(tx *sql.Tx) error {
		next, e := a.loadTax(tx, uid)
		if e != nil {
			return e
		}
		v := next.find(id)
		if v == nil {
			return invalid
		}
		for i := range v.Messages {
			if v.Messages[i].ID == m.ID {
				v.Messages[i].Status = status
				if status == "Versand prüfen" {
					v.Messages[i].Watch = nil
					v.Owner = "Bei mir"
				}
			}
		}
		return a.storeTax(tx, uid, &next)
	})
}
