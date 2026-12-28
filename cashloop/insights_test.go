package main

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestInsightLedger(t *testing.T) {
	c := setup(t)
	_, err := c.db.Exec(`insert into users(id,name,prefs) values(1,'one','{"nextMonthSalary":["Arbeit"]}'),(2,'two','{}');
 insert into bookings(uid,id,day,acct,party,category,amount,transfer,parent,original) values
 (1,'a','2025-11-25','X','Arbeit','Gehalt',90000,0,null,0),
 (1,'b','2025-12-10','X','Markt','Alt',-4000,0,null,0),
 (1,'c','2025-12-11','X','Eigen','Eigen',-12000,0,null,1),
 (1,'d','2025-12-11','X','Eigen','Eigen',-12000,0,'c',0),
 (1,'e','2025-12-19','X','Zukunft','Zukunft',-40000,0,null,0),
 (2,'b','2025-12-11','X','Fremd','Fremd',-20000,0,null,0);
 insert into edits(uid,id,category,transfer) values (1,'b','Einkauf',0),(1,'c','Eigen',1);`)
	if err != nil {
		t.Fatal(err)
	}
	for i := 9; i <= 11; i++ {
		_, err := c.db.Exec(`insert into bookings(uid,id,day,acct,party,category,amount,transfer,original) values(1,?,?,'X','Markt','Einkauf',-2000,0,0)`, fmt.Sprint(i), fmt.Sprintf("2025-%02d-05", i))
		if err != nil {
			t.Fatal(err)
		}
	}
	got, err := c.insights(1, "2025-12", "2025-12-11")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(got, func(i Insight) bool { return i.Kind == "Sparpotenzial" && i.Saving == 2000 && i.Category == "Einkauf" }) || !slices.ContainsFunc(got, func(i Insight) bool { return i.Kind == "Prognose" && strings.Contains(i.Title, "860,00 €") }) {
		t.Fatalf("salary, split, correction or isolation: %+v", got)
	}
	if _, err := c.insights(1, "2025-13", "2025-12-11"); err == nil {
		t.Fatal("invalid month")
	}
}

func TestInsightComparisons(t *testing.T) {
	now, _ := time.Parse(time.DateOnly, "2025-05-15")
	var rows []insightRow
	for i := 1; i <= 5; i++ {
		month := fmt.Sprintf("2025-%02d", i)
		rows = append(rows, insightRow{day: month + "-03", month: month, amount: -1000, party: "Stream", category: "Medien"})
		if i == 5 {
			rows[len(rows)-1].amount = -1300
			break
		}
		rows = append(rows, insightRow{day: month + "-04", month: month, amount: -int64(i * 1000), party: "Markt", category: "Essen"}, insightRow{day: month + "-20", month: month, amount: -20000, party: "Markt", category: "Essen"}, insightRow{day: month + "-05", month: month, amount: 90000, party: "Studio", category: "Gehalt"})
	}
	duplicate := insightRow{month: "2025-05", day: "2025-05-15", amount: -2000, party: "Markt", category: "Essen"}
	rows = append(rows, duplicate, duplicate)
	got := financialInsights(rows, "2025-05", now, "2025-05-15")
	for kind, text := range map[string]string{"Sparpotenzial": "15,00 €", "Prognose": "-253,00 €", "Fixkosten": "36,00 €", "Gehalt": "Studio", "Prüfen": "Doppelzahlung"} {
		if !slices.ContainsFunc(got, func(i Insight) bool { return i.Kind == kind && strings.Contains(i.Title+i.Body, text) }) {
			t.Errorf("%s missing from %+v", kind, got)
		}
	}
	old := financialInsights(rows, "2025-05", now.AddDate(0, 0, 9), "2025-05-15")
	if old[0].Kind != "Datenstand" || slices.ContainsFunc(old, func(i Insight) bool { return i.Kind == "Prognose" || i.Kind == "Gehalt" }) {
		t.Fatal(old)
	}
}

func TestLifestylePeriod(t *testing.T) {
	now, _ := time.Parse(time.DateOnly, "2026-03-19")
	var rows []insightRow
	for i := 1; i <= 3; i++ {
		for year := 2025; year <= 2026; year++ {
			m := fmt.Sprintf("%d-%02d", year, i)
			delta := int64(year-2025) * 10000
			rows = append(rows, insightRow{month: m, day: m + "-02", amount: 200000 + delta}, insightRow{month: m, day: m + "-08", amount: -90000 - 2*delta})
		}
	}
	rows = append(rows, insightRow{month: "2025-03", day: "2025-03-31", amount: -100000})
	got := financialInsights(rows, "2026", now, "2026-03-19")
	if !slices.ContainsFunc(got, func(i Insight) bool {
		return i.Title == "Mehr Einnahmen, weniger übrig" && strings.Contains(i.Body, "300,00 €")
	}) {
		t.Fatal(got)
	}
}
