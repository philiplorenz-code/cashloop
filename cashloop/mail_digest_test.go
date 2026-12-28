package main

import (
	"strings"
	"testing"
)

func TestDigestPrivacyAndWeek(t *testing.T) {
	c := setup(t)
	c.signup("test", "", 200)
	c.call("/api/import", excel(t, row{"45658", "a", "Giro", "a", "EUR", "-3", "100", "Shop", "Kategorie", "False"}), 200)
	for _, tc := range []struct {
		period   string
		schedule digestSchedule
		expect   string
	}{
		{"2025-01-05", digestSchedule{Amounts: true}, "Ausgaben 3,00 €"},
		{"2025-01", digestSchedule{Insights: true}, "Dein Rückblick ist bereit."},
		{"2025-01-12", digestSchedule{Amounts: true}, ""},
	} {
		body, plain, e := c.digest(1, tc.period, tc.schedule)
		if e != nil || !strings.Contains(plain, tc.expect) || (tc.expect == "" && body+plain != "") || (!tc.schedule.Amounts && strings.Contains(body+plain, "€")) {
			t.Fatal(tc, plain, e)
		}
	}
}
