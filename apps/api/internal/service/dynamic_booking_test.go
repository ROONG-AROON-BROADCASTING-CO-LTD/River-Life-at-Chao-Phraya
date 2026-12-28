package service

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

func TestDynamicSectionBooking(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES('staff','staff@dyn.test','admin'),('a','a@dyn.test','user'),('b','b@dyn.test','user'),('c','c@dyn.test','user'),('d','d@dyn.test','user'),('e','e@dyn.test','user')`); err != nil {
		t.Fatal(err)
	}
	dep, board := time.Now().Add(time.Hour), time.Now().Add(-time.Minute)
	sections := []DynamicSection{
		{ID: "UP", NameTH: "ชั้นบน กราบขวา", NameEN: "Upper starboard", Deck: "upper", Side: "starboard", View: "stage", Capacity: 8, TableStep: 2, MaxParty: 6, SeatPrice: 100000, SortOrder: 10},
		{ID: "LO", NameTH: "ชั้นล่าง กราบซ้าย", NameEN: "Lower port", Deck: "lower", Side: "port", View: "river", Capacity: 4, TableStep: 2, MaxParty: 4, SeatPrice: 80000, SortOrder: 20},
	}
	base := Sailing{VesselID: "unicorn", Title: "Dynamic QA", Status: "published", Verified: true, Departure: &dep, Boarding: &board, Pier: "QA", BookingMode: "dynamic", Sections: sections}

	// A sailing sells fixed tables or sections, never both, and sections must be well formed.
	mixed := base
	mixed.Tables = []SailingTable{{ID: "A1", Deck: "upper", Seats: 4, Price: 400000, X: 300, Y: 150}}
	fixedWithSections := base
	fixedWithSections.BookingMode = "fixed"
	badID, badStep, freeSeat := base, base, base
	badID.Sections = []DynamicSection{{ID: "up", NameTH: "ก", NameEN: "x", Deck: "upper", Side: "port", Capacity: 8, TableStep: 2, MaxParty: 4, SeatPrice: 1}}
	badStep.Sections = []DynamicSection{{ID: "UP", NameTH: "ก", NameEN: "x", Deck: "upper", Side: "port", Capacity: 8, TableStep: 3, MaxParty: 4, SeatPrice: 1}}
	freeSeat.Sections = []DynamicSection{{ID: "UP", NameTH: "ก", NameEN: "x", Deck: "upper", Side: "port", Capacity: 8, TableStep: 2, MaxParty: 4, SeatPrice: 0}}
	for name, bad := range map[string]Sailing{"mixed": mixed, "fixed with sections": fixedWithSections, "lowercase id": badID, "step 3": badStep, "free published": freeSeat} {
		if _, err := s.SaveSailing(ctx, bad, "staff"); !errors.Is(err, ErrInvalidSailing) {
			t.Fatalf("%s accepted: %v", name, err)
		}
	}
	v, err := s.SaveSailing(ctx, base, "staff")
	if err != nil || v.BookingMode != "dynamic" {
		t.Fatal("save dynamic sailing", v, err)
	}
	public, err := s.Sailings(ctx, "unicorn", false)
	if err != nil || len(public) != 1 || len(public[0].Sections) != 2 || public[0].Sections[0].Remaining != 8 || len(public[0].Tables) != 0 {
		t.Fatalf("public sections: %+v %v", public, err)
	}

	// Proposal: fits where asked, best fit when no preference, and holds nothing.
	p, err := s.ProposeDynamicSeats(ctx, v.ID, 3, DynamicPreference{Deck: "upper"})
	if err != nil || !p.Possible || p.Placement.Table != "UP-1" || p.Placement.Footprint != 4 || p.Total != 300000 || len(p.SeatIDs) != 3 || p.SeatIDs[2] != "UP-1:3" {
		t.Fatalf("upper proposal: %+v %v", p, err)
	}
	if p, _ = s.ProposeDynamicSeats(ctx, v.ID, 3, DynamicPreference{}); !p.Possible || p.Placement.SectionID != "LO" {
		t.Fatalf("best fit should use the section it fills exactly: %+v", p)
	}
	if p, _ = s.ProposeDynamicSeats(ctx, v.ID, 7, DynamicPreference{Deck: "upper"}); p.Possible || p.Reason != "party_too_large" {
		t.Fatalf("party over the section limit: %+v", p)
	}
	if p, _ = s.ProposeDynamicSeats(ctx, v.ID, 2, DynamicPreference{Deck: "lower", Side: "starboard"}); p.Possible || p.Reason != "no_section" || len(p.Alternatives) == 0 {
		t.Fatalf("no such section should suggest alternatives: %+v", p)
	}
	if _, err = s.ProposeDynamicSeats(ctx, v.ID, 0, DynamicPreference{}); !errors.Is(err, ErrConflict) {
		t.Fatal("zero guests accepted", err)
	}
	if _, err = s.ProposeDynamicSeats(ctx, v.ID, 2, DynamicPreference{Deck: "roof"}); !errors.Is(err, ErrConflict) {
		t.Fatal("unknown deck accepted", err)
	}

	book := func(user, section, table string, guests int) (CruiseReservation, error) {
		price := map[string]int{"UP": 100000, "LO": 80000}[section]
		return s.ReserveCruise(ctx, ReserveCruiseInput{SailingID: v.ID, SectionID: section, ExpectedTable: table, Guests: guests, ExpectedTotal: price * guests}, user, Token())
	}
	// The customer must name the table they confirmed, and may not pick seats themselves.
	if _, err = book("a", "UP", "", 3); !errors.Is(err, ErrConflict) {
		t.Fatal("booking without a confirmed table", err)
	}
	if _, err = s.ReserveCruise(ctx, ReserveCruiseInput{SailingID: v.ID, SectionID: "UP", ExpectedTable: "UP-1", SeatIDs: []string{"UP-1:1"}, Guests: 1, ExpectedTotal: 100000}, "a", Token()); !errors.Is(err, ErrConflict) {
		t.Fatal("seat ids with a section", err)
	}
	if _, err = s.ReserveCruise(ctx, ReserveCruiseInput{SailingID: v.ID, Tables: []string{"UP-1"}, Guests: 2, ExpectedTotal: 200000}, "a", Token()); !errors.Is(err, ErrConflict) {
		t.Fatal("a dynamic sailing must be booked by section", err)
	}
	if _, err = s.ReserveCruise(ctx, ReserveCruiseInput{SailingID: v.ID, SectionID: "UP", ExpectedTable: "UP-1", Guests: 3, ExpectedTotal: 1}, "a", Token()); !errors.Is(err, ErrConflict) {
		t.Fatal("wrong total accepted", err)
	}
	first, err := book("a", "UP", "UP-1", 3)
	if err != nil || first.Total != 300000 || first.Dynamic == nil || first.Dynamic.Table != "UP-1" || first.Dynamic.Footprint != 4 || len(first.SeatIDs) != 3 || first.SeatIDs[0] != "UP-1:1" {
		t.Fatalf("first booking: %+v %v", first, err)
	}
	if _, err = book("b", "UP", "UP-1", 2); !errors.Is(err, ErrConflict) {
		t.Fatal("a stale confirmed table must be refused", err)
	}
	if p, _ = s.ProposeDynamicSeats(ctx, v.ID, 2, DynamicPreference{Section: "UP"}); !p.Possible || p.Placement.Table != "UP-2" {
		t.Fatalf("next proposal should move on to table 2: %+v", p)
	}
	second, err := book("b", "UP", "UP-2", 4)
	if err != nil || second.Dynamic.Footprint != 4 {
		t.Fatal("second booking", second, err)
	}
	// Upper starboard is now full: no more bookings, and the customer is pointed elsewhere.
	if _, err = book("c", "UP", "UP-3", 1); !errors.Is(err, ErrConflict) {
		t.Fatal("full section oversold", err)
	}
	if p, _ = s.ProposeDynamicSeats(ctx, v.ID, 1, DynamicPreference{Deck: "upper"}); p.Possible || p.Reason != "full" || len(p.Alternatives) != 1 || p.Alternatives[0].ID != "LO" {
		t.Fatalf("full section: %+v", p)
	}
	// Payment and tickets use the existing seat flow: one ticket per guest, per seat.
	paid, err := s.ConfirmCruisePayment(ctx, first.ID, "staff", "TEST-DYN-PAY-1", first.Total)
	if err != nil || len(paid.Tickets) != 3 || paid.Tickets[0].TableID != "UP-1:1" || paid.Dynamic == nil {
		t.Fatalf("payment: %+v %v", paid, err)
	}
	// A cancelled booking gives its budget and table number back.
	if err = s.CancelCruiseReservation(ctx, second.ID, "b"); err != nil {
		t.Fatal(err)
	}
	if p, _ = s.ProposeDynamicSeats(ctx, v.ID, 4, DynamicPreference{Section: "UP"}); !p.Possible || p.Placement.Table != "UP-2" {
		t.Fatalf("budget not released: %+v", p)
	}

	// Two customers racing for the last table: exactly one wins.
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for _, user := range []string{"d", "e"} {
		wg.Add(1)
		go func(user string) {
			defer wg.Done()
			_, e := book(user, "LO", "LO-1", 4)
			results <- e
		}(user)
	}
	wg.Wait()
	close(results)
	wins := 0
	for e := range results {
		if e == nil {
			wins++
		} else if !errors.Is(e, ErrConflict) {
			t.Fatal(e)
		}
	}
	if wins != 1 {
		t.Fatalf("expected exactly one winner, got %d", wins)
	}

	// Fixed sailings reject section bookings, and sections are locked once booked.
	fixed, err := s.SaveSailing(ctx, Sailing{VesselID: "unicorn", Title: "Fixed QA", Status: "published", Verified: true, Departure: &dep, Boarding: &board, Pier: "QA", Tables: []SailingTable{{ID: "A1", Deck: "upper", Seats: 4, Price: 400000, X: 300, Y: 150}}}, "staff")
	if err != nil || fixed.BookingMode != "fixed" {
		t.Fatal("fixed sailing", fixed, err)
	}
	if _, err = s.ReserveCruise(ctx, ReserveCruiseInput{SailingID: fixed.ID, SectionID: "UP", ExpectedTable: "UP-1", Guests: 2, ExpectedTotal: 200000}, "c", Token()); !errors.Is(err, ErrConflict) {
		t.Fatal("section booking on a fixed sailing", err)
	}
	if _, err = s.ProposeDynamicSeats(ctx, fixed.ID, 2, DynamicPreference{}); !errors.Is(err, ErrNotDynamic) {
		t.Fatal("proposal on a fixed sailing", err)
	}
	v.Sections[0].Capacity = 100
	if _, err = s.SaveSailing(ctx, v, "staff"); !errors.Is(err, ErrConflict) {
		t.Fatal("sections editable after bookings", err)
	}
}
