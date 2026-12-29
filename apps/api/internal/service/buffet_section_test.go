package service

import (
	"testing"
	"time"
)

func TestBuffetSectionValidation(t *testing.T) {
	for id, want := range map[string]bool{
		"": true, "A1": true, "A2": true, "B1": true, "B2": true, "C1": true, "C2": true, "D1": true, "D2": true,
		"A3": false, "E1": false, "a1": false, "S1": false, "B10": false, "B": false,
	} {
		if got := validBuffetSection(id); got != want {
			t.Errorf("validBuffetSection(%q)=%v want %v", id, got, want)
		}
	}
	for _, c := range []struct {
		section, side string
		want          bool
	}{
		// B, C and D: number 1 is the left side and number 2 the right. The bow (A) has no side.
		{"A1", "", true}, {"A2", "", true}, {"B1", "left", true}, {"B2", "right", true},
		{"C1", "left", true}, {"C2", "right", true}, {"D1", "left", true}, {"D2", "right", true},
		{"A1", "left", false}, {"A1", "right", false}, {"A2", "left", false}, {"A2", "right", false}, {"B1", "right", false}, {"B2", "left", false},
		{"C1", "right", false}, {"C2", "left", false}, {"D1", "right", false}, {"D2", "left", false},
		// A side may be left out (it is then the section's), but never be something else.
		{"B1", "", true}, {"A2", "", true},
		{"B1", "port", false}, {"B1", "Left", false}, {"", "left", false}, {"", "right", false}, {"", "", true},
	} {
		if got := validBuffetSide(c.section, c.side); got != c.want {
			t.Errorf("validBuffetSide(%q,%q)=%v want %v", c.section, c.side, got, c.want)
		}
	}
	dep := time.Now().Add(48 * time.Hour)
	board := dep.Add(-time.Hour)
	sailing := func(section, side string) Sailing {
		return Sailing{VesselID: "unicorn", Title: "Buffet", Status: "published", Verified: true, Departure: &dep, Boarding: &board, Pier: "Pier",
			BookingMode: "fixed", Tables: []SailingTable{{ID: "B1-01", Section: section, Side: side, Deck: "upper", Seats: 4, Price: 480000, X: 310, Y: 440}}}
	}
	if !validateSailing(sailing("B1", "left"), time.Now()) {
		t.Error("table B1-01 on the left of section B1 should be valid")
	}
	if !validateSailing(sailing("B2", "right"), time.Now()) {
		t.Error("a table on the right of section B2 should be valid")
	}
	if validateSailing(sailing("B1", "right"), time.Now()) {
		t.Error("B1 is the left side, so a right-side table in it must be rejected")
	}
	if validateSailing(sailing("D2", "left"), time.Now()) {
		t.Error("D2 is the right side, so a left-side table in it must be rejected")
	}
	for section, want := range map[string]string{"A1": "", "A2": "", "B1": "left", "B2": "right", "C1": "left", "C2": "right", "D1": "left", "D2": "right", "": ""} {
		if got := buffetSide(section); got != want {
			t.Errorf("buffetSide(%q)=%q want %q", section, got, want)
		}
	}
	if !validateSailing(sailing("", ""), time.Now()) {
		t.Error("table without a section should stay valid")
	}
	if validateSailing(sailing("S1", ""), time.Now()) {
		t.Error("old section code S1 must be rejected")
	}
	if validateSailing(sailing("B1", "port"), time.Now()) {
		t.Error("unknown side must be rejected")
	}
	if validateSailing(sailing("", "left"), time.Now()) {
		t.Error("a side without a section must be rejected")
	}
	if validTemplateTables([]SailingTable{{ID: "S9-01", Section: "S9", Deck: "upper", Seats: 4, Price: 1, X: 300, Y: 200}}) {
		t.Error("template with unknown section must be rejected")
	}
	if validTemplateTables([]SailingTable{{ID: "B1-01", Section: "B1", Side: "up", Deck: "upper", Seats: 4, Price: 1, X: 300, Y: 200}}) {
		t.Error("template with unknown side must be rejected")
	}
	if validTemplateTables([]SailingTable{{ID: "B1-01", Section: "B1", Side: "right", Deck: "upper", Seats: 4, Price: 1, X: 300, Y: 200}}) {
		t.Error("template with a side that contradicts its section must be rejected")
	}
	stored := storedTables([]SailingTable{{ID: "B2-01", Section: "B2", Side: "", Deck: "upper", Seats: 4, Price: 1, X: 300, Y: 200}})
	if stored[0].Section != "B2" || stored[0].Side != "right" {
		t.Error("template storage must keep the section and store its side")
	}
}

// Only 2-seat and 4-seat tables are sold, inside a section or not.
func TestTableSizes(t *testing.T) {
	for seats, want := range map[int]bool{0: false, 1: false, 2: true, 3: false, 4: true, 5: false, 6: false, 8: false, 10: false, 20: false, -2: false} {
		if got := validTableSeats(seats); got != want {
			t.Errorf("validTableSeats(%d)=%v want %v", seats, got, want)
		}
	}
	dep := time.Now().Add(48 * time.Hour)
	board := dep.Add(-time.Hour)
	sailing := func(section string, seats int) Sailing {
		return Sailing{VesselID: "unicorn", Title: "Buffet", Status: "published", Verified: true, Departure: &dep, Boarding: &board, Pier: "Pier",
			BookingMode: "fixed", Tables: []SailingTable{{ID: "T-01", Section: section, Deck: "upper", Seats: seats, Price: 480000, X: 310, Y: 440}}}
	}
	for _, section := range []string{"B1", "A2", ""} {
		if !validateSailing(sailing(section, 2), time.Now()) || !validateSailing(sailing(section, 4), time.Now()) {
			t.Errorf("2- and 4-seat tables must be accepted (section %q)", section)
		}
		for _, seats := range []int{1, 3, 6, 10} {
			if validateSailing(sailing(section, seats), time.Now()) {
				t.Errorf("a %d-seat table must be rejected (section %q)", seats, section)
			}
		}
	}
	tpl := func(section string, seats int) []SailingTable {
		return []SailingTable{{ID: "T-01", Section: section, Deck: "upper", Seats: seats, Price: 1, X: 300, Y: 200}}
	}
	if !validTemplateTables(tpl("B1", 2)) || !validTemplateTables(tpl("", 4)) {
		t.Error("a template with 2- or 4-seat tables must be accepted")
	}
	if validTemplateTables(tpl("B1", 3)) || validTemplateTables(tpl("", 6)) {
		t.Error("a template with any other table size must be rejected, in a section or not")
	}
}

func TestMinTableX(t *testing.T) {
	for section, want := range map[string]int{"A1": 140, "A2": 140, "B1": 200, "D2": 200, "": 200} {
		if got := minTableX(section); got != want {
			t.Errorf("minTableX(%q)=%d want %d", section, got, want)
		}
	}
}
