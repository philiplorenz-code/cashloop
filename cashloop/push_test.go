package main

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type pushTestTransport func(*http.Request) (*http.Response, error)

func (transport pushTestTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	return transport(req)
}

func TestPushDeviceDelivery(t *testing.T) {
	c := setup(t)
	c.call("/api/push", nil, 401)
	c.call("/schnellzugriff", nil, 200)
	c.call("/freizeitkonto", nil, 200)
	c.call("/push-worker.js", nil, 200)
	c.call("/unbekannt", nil, 404)
	c.signup("erster", "", 200)
	firstSession := c.cookie
	first := c.call("/api/push", nil, 200)
	if first["publicKey"] == "" || first["publicKey"] != c.call("/api/push", nil, 200)["publicKey"] {
		t.Fatal("VAPID key was not persisted")
	}
	c.call("/api/push/enable", object{"endpoint": "https://127.0.0.1/push"}, 400)
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	endpoint := "https://web.push.apple.com/example-subscription"
	device := object{"endpoint": endpoint}
	subscribe := object{
		"endpoint": endpoint,
		"keys": object{
			"p256dh": base64.RawURLEncoding.EncodeToString(key.PublicKey().Bytes()),
			"auth":   base64.RawURLEncoding.EncodeToString(make([]byte, 16)),
		},
		"imports": true,
	}
	c.call("/api/push/enable", subscribe, 200)
	if c.call("/api/push/status", device, 200)["imports"] != true {
		t.Fatal("import notification preference was not stored")
	}

	invite := c.call("/api/access/invite", object{}, 200)["key"].(string)
	c.signup("zweiter", invite, 200)
	if c.call("/api/push/status", device, 200)["enabled"] != false {
		t.Fatal("device was disclosed to another user")
	}
	c.call("/api/push/disable", device, 200)
	c.call("/api/push/enable", subscribe, 409)
	c.cookie = firstSession

	var topics []string
	providerStatus := 201
	c.app.pushClient = &http.Client{Transport: pushTestTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() != endpoint || req.Method != "POST" ||
			req.Header.Get("Content-Encoding") != "aes128gcm" || req.Header.Get("Authorization") == "" {
			t.Fatal("incorrect push provider request")
		}
		topics = append(topics, req.Header.Get("Topic"))
		return &http.Response{StatusCode: providerStatus, Body: io.NopCloser(strings.NewReader("")), Header: make(http.Header)}, nil
	})}
	for _, alerts := range [][]string{{"proof", "tax"}, {"tax", "proof"}, {"tax"}, {}, {"proof"}} {
		if err := c.healthPush(t.Context(), 1, alerts); err != nil {
			t.Fatal(err)
		}
	}
	if strings.Join(topics, ",") != "cashloop-health,cashloop-health" {
		t.Fatal("health deduplication", topics)
	}
	topics = nil
	c.call("/api/push/test", device, 200)
	c.call("/api/push/test", device, 429)

	raw := sample(t)
	c.call("/api/import", raw, 200)
	c.call("/api/import", raw, 200)
	if !c.app.runWorkflow(context.Background(), time.Now().Unix()) {
		t.Fatal("new transactions did not queue a push")
	}
	if c.app.runWorkflow(context.Background(), time.Now().Unix()) || strings.Join(topics, ",") != "cashloop-test,cashloop-inbox" {
		t.Fatal("expected one test and one coalesced import notification", topics)
	}

	c.call("/api/push/preferences", object{"endpoint": endpoint, "imports": false}, 200)
	raw = excel(t, row{"2025-12-14", "z", "Giro", "DE1", "EUR", "-5", "4887", "Kiosk", "Einkauf"})
	c.call("/api/import", raw, 200)
	if c.app.runWorkflow(context.Background(), time.Now().Unix()) {
		t.Fatal("opted-out device was queued")
	}

	if _, err := c.db.Exec("update push_devices set last_test=0"); err != nil {
		t.Fatal(err)
	}
	providerStatus = 410
	c.call("/api/push/test", device, 410)
	if c.call("/api/push/status", device, 200)["enabled"] != false {
		t.Fatal("expired subscription was not removed")
	}
	c.call("/api/push/enable", subscribe, 200)
	c.call("/api/logout", object{"pushEndpoint": endpoint}, 200)
	var count int
	if err := c.db.QueryRow("select count(*) from push_devices").Scan(&count); err != nil || count != 0 {
		t.Fatal("logout did not remove the device binding", err, count)
	}
}

func TestPushEndpointAllowlist(t *testing.T) {
	for _, endpoint := range []string{
		"http://web.push.apple.com/subscription",
		"https://web.push.apple.com.evil.example/token",
		"https://evil.example/token",
		"https://web.push.apple.com@127.0.0.1/token",
		"https://web.push.apple.com:8080/token",
		"https://fcm.googleapis.com/",
	} {
		if validPushEndpoint(endpoint) {
			t.Fatal("accepted invalid endpoint", endpoint)
		}
	}
	for _, endpoint := range []string{
		"https://web.push.apple.com/subscription",
		"https://fcm.googleapis.com/fcm/send/subscription",
		"https://updates.push.services.mozilla.com/wpush/v2/subscription",
	} {
		if !validPushEndpoint(endpoint) {
			t.Fatal("rejected supported endpoint", endpoint)
		}
	}
}
