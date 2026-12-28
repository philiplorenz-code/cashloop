package main

import (
	"fmt"
	"slices"
	"strings"
	"time"
)

// All amounts are cents. Only disjoint expense categories contribute to Saving.
type Insight struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	Title    string `json:"title"`
	Body     string `json:"body"`
	Action   string `json:"action"`
	Category string `json:"category"`
	Party    string `json:"party"`
	Saving   int64  `json:"saving"`
}

type insightRow struct {
	month, day, category, party, account string
	amount                               int64
	split                                bool
}

// Use the same corrections, salary month and split exclusions as the report.
// Read at most two calendar years for an annual comparison.
func (a *app) insights(uid int, period, now string) ([]Insight, error) {
	layout := "2006-01"
	if len(period) == 4 {
		layout = "2006"
	}
	start, err := time.Parse(layout, period)
	if err != nil {
		return nil, bad("Ungültiger Zeitraum.")
	}
	today, err := time.Parse(time.DateOnly, now)
	if err != nil {
		return nil, bad("Ungültiger Datenstand.")
	}
	if start.After(today) {
		return []Insight{}, nil
	}
	var last string
	if err := a.db.QueryRow("select coalesce(max(day),'') from bookings where uid=? and day<=?", uid, now).Scan(&last); err != nil {
		return nil, err
	}
	end := start.AddDate(0, 1, 0)
	if len(period) == 4 {
		end = start.AddDate(1, 0, 0)
	}
	rows, err := a.db.Query(`select `+budgetMonth+`,b.day,coalesce(e.category,b.category),coalesce(e.party,b.party),b.acct,b.amount,b.parent is not null
 `+ledger+` left join bookings p on b.uid=p.uid and b.parent=p.id
 left join edits pe on p.uid=pe.uid and p.id=pe.id
 where b.uid=? and b.day>=? and b.day<? and b.day<=? and b.original=0
 and coalesce(e.transfer,b.transfer)=0 and coalesce(pe.transfer,p.transfer,0)=0`,
		uid, start.AddDate(-1, -1, 0).Format(time.DateOnly), end.Format(time.DateOnly), now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []insightRow
	for rows.Next() {
		var r insightRow
		if err := rows.Scan(&r.month, &r.day, &r.category, &r.party, &r.account, &r.amount, &r.split); err != nil {
			return nil, err
		}
		items = append(items, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return financialInsights(items, period, today, last), nil
}

type insightRank struct {
	Insight
	priority int
	impact   int64
}
type monthSummary struct {
	income, out int64
	byCategory  map[string]int64
}

func insightMedian(values []int64) int64 {
	slices.Sort(values)
	i := len(values) / 2
	if len(values)%2 == 1 {
		return values[i]
	}
	return values[i-1] + (values[i]-values[i-1]+1)/2
}

func financialInsights(items []insightRow, period string, today time.Time, last string) []Insight {
	var ranked []insightRank
	add := func(key string, priority int, impact int64, card Insight) {
		card.ID = digest(period + "|" + key)[:24]
		ranked = append(ranked, insightRank{card, priority, impact})
	}
	annual := len(period) == 4
	current := strings.HasPrefix(today.Format(time.DateOnly), period)
	cutoff := today.Format(time.DateOnly)
	fresh := true
	if current && last != "" {
		cutoff = last
		through, _ := time.Parse(time.DateOnly, last)
		if today.Sub(through) > 7*24*time.Hour {
			fresh = false
			add("stale", 5, 0, Insight{Kind: "Datenstand", Title: "Buchungen nur bis " + through.Format("02.01.2006"), Body: "Seit mehr als einer Woche ist keine neue Buchung erfasst. Der aktuelle Zeitraum kann unvollständig sein.", Action: "Importiere einen aktuellen Finanzguru-Export."})
		}
	}
	months := map[string]*monthSummary{}
	// Keyed per bank account to avoid combining different subscriptions.
	type seriesKey struct{ account, party string }
	type paymentKey struct {
		seriesKey
		day    string
		amount int64
	}
	duplicates := map[paymentKey]int{}
	regular := map[seriesKey]map[string][]insightRow{}
	salary := map[string]map[string]int{}
	var small, smallCount, weekend, spendCount, weekendCount int64
	var biggest insightRow
	spends := map[string]int64{}
	var totalSpend int64
	var currentIncome, currentOut, priorIncome, priorOut int64
	priorYear := today.Year() - 1
	if !current {
		d, _ := time.Parse("2006", period[:4])
		priorYear = d.Year() - 1
	}
	observed := [2]map[string]bool{{}, {}}
	for _, r := range items {
		if len(r.day) != 10 || len(r.month) != 7 || r.day > today.Format(time.DateOnly) {
			continue
		}
		m := months[r.month]
		if m == nil {
			m = &monthSummary{byCategory: map[string]int64{}}
			months[r.month] = m
		}
		if r.amount > 0 {
			m.income += r.amount
			switch strings.ToLower(strings.TrimSpace(r.category)) {
			case "lohn / gehalt", "lohn/gehalt", "gehalt", "lohn":
				if salary[r.party] == nil {
					salary[r.party] = map[string]int{}
				}
				d, _ := time.Parse(time.DateOnly, r.day)
				salary[r.party][r.day[:7]] = max(salary[r.party][r.day[:7]], d.Day())
			}
		} else if r.amount < 0 {
			m.out -= r.amount
			m.byCategory[r.category] -= r.amount
			if !r.split && r.party != "Ohne Name" && r.party != "" {
				k := seriesKey{r.account, r.party}
				if regular[k] == nil {
					regular[k] = map[string][]insightRow{}
				}
				regular[k][r.month] = append(regular[k][r.month], r)
			}
		}
		inPeriod := strings.HasPrefix(r.month, period)
		if inPeriod && r.amount < 0 {
			spends[r.category] -= r.amount
			totalSpend -= r.amount
			spendCount++
			if d, e := time.Parse(time.DateOnly, r.day); e == nil && (d.Weekday() == time.Saturday || d.Weekday() == time.Sunday) {
				weekend -= r.amount
				weekendCount++
			}
			if r.amount > -1000 {
				small -= r.amount
				smallCount++
			}
			if !r.split && r.party != "Ohne Name" && r.party != "" {
				duplicates[paymentKey{seriesKey{r.account, r.party}, r.day, r.amount}]++
			}
			if r.amount < biggest.amount || (r.amount == biggest.amount && r.party < biggest.party) {
				biggest = r
			}
		}
		// Compare annual totals through the same date, including salaries moved into the budget month.
		if annual && (!current || (r.month[5:] <= cutoff[5:7] && (r.month != r.day[:7] || r.day[5:] <= cutoff[5:]))) {
			if inPeriod {
				observed[0][r.month[5:]] = true
				currentIncome += max(r.amount, 0)
				currentOut += max(-r.amount, 0)
			} else if r.month[:4] == fmt.Sprint(priorYear) {
				observed[1][r.month[5:]] = true
				priorIncome += max(r.amount, 0)
				priorOut += max(-r.amount, 0)
			}
		}
	}
	if smallCount >= 5 {
		add("small", 1, small, Insight{Kind: "Kleinausgaben", Title: fmt.Sprintf("%d Ausgaben unter 10 €", smallCount), Body: "Zusammen waren das " + eur(small) + ". Auch kleine Einzelbeträge können sich summieren.", Action: "Prüfe, welche dieser Käufe du wiederholen würdest."})
	}
	for key, n := range duplicates {
		if n < 2 {
			continue
		}
		add(fmt.Sprintf("dup:%q:%q:%s:%d", key.account, key.party, key.day, key.amount), 4, -key.amount, Insight{Kind: "Prüfen", Title: "Mögliche Doppelzahlung bei " + key.party, Party: key.party, Body: fmt.Sprintf("%d Abbuchungen über je %s am %s.%s.%s vom selben Konto.", n, eur(-key.amount), key.day[8:], key.day[5:7], key.day[:4]), Action: "Vergleiche die Belege und prüfe, ob es getrennte Einkäufe waren."})
	}
	if biggest.amount < 0 {
		var values []int64
		for _, r := range items {
			if r.month < period && r.category == biggest.category && r.amount < 0 {
				values = append(values, -r.amount)
			}
		}
		if len(values) >= 5 {
			median := insightMedian(values)
			if -biggest.amount >= 3*median && -biggest.amount-median >= 5000 {
				add("unusual", 2, -biggest.amount, Insight{Kind: "Prüfen", Category: biggest.category, Party: biggest.party, Title: "Ungewöhnlich hohe Ausgabe bei " + biggest.party, Body: eur(-biggest.amount) + " in „" + biggest.category + "“. Der mittlere Einzelbetrag früherer Buchungen dieser Kategorie lag bei " + eur(median) + ".", Action: "Prüfe, ob die Ausgabe einmalig oder künftig regelmäßig anfällt."})
			}
		}
	}
	if annual {
		same := len(observed[0]) >= 3 && len(observed[0]) == len(observed[1])
		for month := range observed[0] {
			same = same && observed[1][month]
		}
		if same && currentIncome > priorIncome && currentIncome-currentOut < priorIncome-priorOut {
			add("lifestyle", 3, currentOut-priorOut, Insight{Kind: "Entwicklung", Title: "Mehr Einnahmen, weniger übrig", Body: "Gegenüber dem gleichen Vorjahreszeitraum stiegen deine Einnahmen um " + eur(currentIncome-priorIncome) + ", die Ausgaben um " + eur(currentOut-priorOut) + ". Dein Saldo sank um " + eur((priorIncome-priorOut)-(currentIncome-currentOut)) + ".", Action: "Vergleiche die größten Ausgabenkategorien beider Jahre und trenne einmalige Anschaffungen von laufenden Kosten."})
		}
	} else {
		start, _ := time.Parse("2006-01", period)
		shift := func(i int) string { return start.AddDate(0, i, 0).Format("2006-01") }
		m := months[period]
		if m == nil {
			m = &monthSummary{}
		}
		if current && fresh && strings.HasPrefix(cutoff, period) {
			for party, history := range salary {
				a, b, c := history[shift(-1)], history[shift(-2)], history[shift(-3)]
				through, _ := time.Parse(time.DateOnly, cutoff)
				if history[period] == 0 && min(a, b, c) > 0 && max(a, b, c)-min(a, b, c) <= 4 && through.Day() > max(a, b, c)+3 {
					add("salary:"+party, 4, 0, Insight{Kind: "Gehalt", Party: party, Title: "Gehalt noch nicht erfasst", Body: fmt.Sprintf("In den letzten drei Monaten ging das Gehalt von %s jeweils bis zum %d. ein. Für diesen Kalendermonat fehlt die Gutschrift im Export.", party, max(a, b, c)), Action: "Prüfe den tatsächlichen Zahlungseingang und den Stand des Exports."})
				}
			}
		}
		for k, history := range regular {
			x, y, z := history[period], history[shift(-1)], history[shift(-2)]
			if len(x) != 1 || len(y) != 1 || len(z) != 1 {
				continue
			}
			dx, _ := time.Parse(time.DateOnly, x[0].day)
			dy, _ := time.Parse(time.DateOnly, y[0].day)
			dz, _ := time.Parse(time.DateOnly, z[0].day)
			if max(dx.Day(), dy.Day(), dz.Day())-min(dx.Day(), dy.Day(), dz.Day()) > 4 || y[0].amount != z[0].amount {
				continue
			}
			price, prev := -x[0].amount, -y[0].amount
			if price < prev {
				continue
			}
			key := fmt.Sprintf("regular:%q:%q", k.account, k.party)
			if price > prev {
				add(key, 3, price-prev, Insight{Kind: "Fixkosten", Party: k.party, Title: k.party + " bucht mehr ab", Body: "Nach zweimal " + eur(prev) + " wurden jetzt " + eur(price) + " abgebucht. Bleibt die Differenz bestehen, sind das " + eur((price-prev)*12) + " mehr im Jahr.", Action: "Prüfe Rechnung, Preis und Verbrauch vor einem Tarifwechsel."})
			} else {
				add(key, 1, price, Insight{Kind: "Fixkosten", Party: k.party, Title: "Regelmäßige Zahlung an " + k.party, Body: "Drei Monate in Folge jeweils " + eur(price) + " vom selben Konto. Bei gleichbleibendem Betrag sind das " + eur(price*12) + " im Jahr.", Action: "Prüfe, ob du die Leistung weiterhin benötigst."})
			}
		}
		// A historical month counts only if it has outflows. A gap stops the series.
		n := 0
		for i := 1; i <= 6; i++ {
			if months[shift(-i)] == nil || months[shift(-i)].out == 0 {
				break
			}
			n++
		}
		if n >= 3 && m.out > 0 && (!current || strings.HasPrefix(cutoff, period)) {
			earlier := map[string][]int64{}
			remaining := make([]int64, n)
			offset := map[string]int{}
			for i := 1; i <= n; i++ {
				offset[shift(-i)] = i
			}
			for _, r := range items {
				i := offset[r.month]
				if i == 0 || r.amount >= 0 {
					continue
				}
				if current && r.day[8:] > cutoff[8:] {
					remaining[i-1] -= r.amount
					continue
				}
				if earlier[r.category] == nil {
					earlier[r.category] = make([]int64, n)
				}
				earlier[r.category][i-1] -= r.amount
			}
			through := ""
			if current {
				through = " bis zum " + cutoff[8:] + "."
			}
			for category, amount := range m.byCategory {
				baseline := earlier[category]
				if len(baseline) == 0 {
					continue
				}
				median := insightMedian(baseline)
				if median == 0 || amount-median < 1000 || amount*10 < median*11 {
					continue
				}
				delta := amount - median
				add("save:"+category, 3, delta, Insight{Kind: "Sparpotenzial", Category: category, Saving: delta, Title: category + " · " + eur(delta) + " über dem Vergleichswert", Body: fmt.Sprintf("Du hast%s %s ausgegeben. Der mittlere Wert der letzten %d Monate%s lag bei %s. Die Differenz ist ein möglicher Ansatzpunkt für den nächsten Monat.", through, eur(amount), n, through, eur(median)), Action: "Prüfe, welche Ausgaben einmalig oder unvermeidbar waren, bevor du den Vergleichswert als Ziel nutzt."})
			}
			if current && fresh && cutoff < start.AddDate(0, 1, -1).Format(time.DateOnly) {
				rest := insightMedian(remaining)
				estimate := m.income - m.out - rest
				add("forecast", 2, rest, Insight{Kind: "Prognose", Title: "Geschätzter Monatssaldo " + eur(estimate), Body: fmt.Sprintf("In den letzten %[2]d Monaten lagen die restlichen Ausgaben nach dem %[1]s. im Median bei %[3]s. Diese Schätzung zieht den Betrag vom bisherigen Saldo ab und rechnet ohne weitere Einnahmen.", cutoff[8:], n, eur(rest)), Action: "Prüfe noch ausstehende Zahlungen. Der Monatssaldo ist kein Kontostand."})
			}
		} else if m.out > 0 && n > 0 && !current {
			prev := months[shift(-1)]
			for category, amount := range m.byCategory {
				if delta := amount - prev.byCategory[category]; delta >= 1000 {
					add("driver:"+category, 2, delta, Insight{Kind: "Entwicklung", Category: category, Title: category + " · " + eur(delta) + " mehr", Body: eur(amount) + " gegenüber " + eur(prev.byCategory[category]) + " im Vormonat.", Action: "Vergleiche die Einzelbuchungen auf einmalige Käufe."})
				}
			}
		}
	}
	if spendCount >= 10 && weekendCount*2 >= spendCount {
		add("weekend", 1, weekend, Insight{Kind: "Kaufverhalten", Title: fmt.Sprintf("%d von %d Ausgaben am Wochenende", weekendCount, spendCount), Body: "Auf Samstag und Sonntag entfielen " + eur(weekend) + ". Maßgeblich ist der Buchungstag, der vom Einkaufstag abweichen kann.", Action: "Vergleiche die Wochenenden anhand deiner Belege."})
	}
	if totalSpend > 0 && len(ranked) < 3 {
		var top string
		for category, amount := range spends {
			if amount > spends[top] || (amount == spends[top] && category < top) {
				top = category
			}
		}
		add("top:"+top, 1, spends[top], Insight{Kind: "Entwicklung", Category: top, Title: "Größter Posten · " + top, Body: fmt.Sprintf("%s von %s entfallen auf diese Kategorie. Das sind %.0f %% deiner Ausgaben.", eur(spends[top]), eur(totalSpend), float64(spends[top])*100/float64(totalSpend)), Action: "Prüfe, welche Einzelzahlungen den größten Anteil haben."})
	}
	slices.SortFunc(ranked, func(a, b insightRank) int {
		if a.priority != b.priority {
			return b.priority - a.priority
		}
		if a.impact > b.impact {
			return -1
		}
		if a.impact < b.impact {
			return 1
		}
		return strings.Compare(a.ID, b.ID)
	})
	result := make([]Insight, 0, len(ranked))
	for _, r := range ranked {
		result = append(result, r.Insight)
	}
	return result
}
