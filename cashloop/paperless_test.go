package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestPaperlessPaginationAndShare(t *testing.T) {
	var docsPages int
	fixture := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Token fixture" {
			w.WriteHeader(401)
			return
		}
		switch r.URL.Path {
		case "/api/tags/":
			if r.URL.Query().Get("page") == "1" {
				fmt.Fprint(w, `{"next":"https://other.invalid/must-not-follow","results":[{"id":2,"name":"other"}]}`)
			} else {
				fmt.Fprint(w, `{"next":null,"results":[{"id":7,"name":"cashloop"}]}`)
			}
		case "/api/correspondents/":
			fmt.Fprint(w, `{"results":[{"id":3,"name":"Musterkunde"}]}`)
		case "/api/document_types/":
			fmt.Fprint(w, `{"results":[{"id":4,"name":"Ausgangsrechnung"}]}`)
		case "/api/custom_fields/":
			fmt.Fprint(w, `{"results":[{"id":5,"name":"Rechnungsnummer"}]}`)
		case "/api/documents/":
			docsPages++
			if r.URL.Query().Get("tags__id__all") != "7" || r.URL.Query().Get("truncate_content") != "true" {
				w.WriteHeader(400)
				return
			}
			if r.URL.Query().Get("page") == "1" {
				fmt.Fprint(w, `{"next":"https://other.invalid","results":[{"id":10,"tags":[2],"title":"should not return"}]}`)
			} else {
				fmt.Fprint(w, `{"results":[{"id":11,"tags":[7],"title":"Fiktive Rechnung","created":"2026-03-05T00:00:00Z","correspondent":3,"document_type":4,"custom_fields":[{"field":5,"value":"RE-081"}]}]}`)
			}
		default:
			w.WriteHeader(404)
		}
	}))
	defer fixture.Close()
	docs, err := paperDocuments(context.Background(), config{URL: fixture.URL, Token: "fixture"})
	if err != nil {
		t.Fatal(err)
	}
	if len(docs) != 1 || docsPages != 2 || docs[0]["id"] != 11 || docs[0]["invoice"] != "RE-081" || docs[0]["day"] != "2026-03-05" || docs[0]["party"] != "Musterkunde" {
		t.Fatal("wrong list, pagination or metadata")
	}
}

func TestPaperlessLiveFixture(t *testing.T) {
	origin := os.Getenv("CASHLOOP_TEST_PAPERLESS_URL")
	if origin == "" {
		t.Skip("requires isolated Paperless fixtures")
	}
	token, err := os.ReadFile("/run/cashloop-paper-token")
	if err != nil {
		t.Fatal(err)
	}
	docs, err := paperDocuments(context.Background(), config{URL: origin, Token: strings.TrimSpace(string(token))})
	if err != nil {
		t.Fatal(err)
	}
	if len(docs) != 1 || docs[0]["invoice"] != "RE-081" || docs[0]["title"] != "Cashloop Freigabe" || docs[0]["type"] != "Ausgangsrechnung" {
		t.Fatal("Paperless tagged fixture or invoice field was not returned")
	}
}
