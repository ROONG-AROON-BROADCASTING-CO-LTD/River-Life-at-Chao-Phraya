package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

func TestWholeTableExtraSeatsAndConcert(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES('staff','staff@example.test','admin'),('member','member@example.test','user')`); err != nil {
		t.Fatal(err)
	}
	dep := time.Now().Add(48 * time.Hour)
	board := dep.Add(-15 * time.Minute)
	base := Sailing{VesselID: "unicorn", Title: "Concert night", Status: "published", Verified: true, Departure: &dep, Boarding: &board, Pier: "QA",
		Concert: CruiseConcert{Title: "Live on the river", Artists: []string{"Band A", "Band B"}, Description: "Two sets after dinner."},
		Tables: []SailingTable{
			{ID: "A1", Deck: "upper", Seats: 4, Price: 400000, SeatPrice: 100000, MaxExtraSeats: 2, X: 300, Y: 200},
			{ID: "A2", Deck: "upper", Seats: 4, Price: 400000, SeatPrice: 0, X: 400, Y: 200},
		}}
	// An extra-seat allowance needs a chair price to calculate from.
	bad := base
	bad.Tables = []SailingTable{{ID: "A1", Deck: "upper", Seats: 4, Price: 400000, SeatPrice: 0, MaxExtraSeats: 2, X: 300, Y: 200}}
	if _, err := s.SaveSailing(ctx, bad, "staff"); !errors.Is(err, ErrInvalidSailing) {
		t.Fatal("extra seats without a chair price accepted", err)
	}
	long := base
	long.Concert.Artists = make([]string, 13)
	if _, err := s.SaveSailing(ctx, long, "staff"); !errors.Is(err, ErrInvalidSailing) {
		t.Fatal("13 artists accepted", err)
	}
	v, err := s.SaveSailing(ctx, base, "staff")
	if err != nil {
		t.Fatal(err)
	}
	public, err := s.Sailings(ctx, "unicorn", false)
	if err != nil || len(public) != 1 || public[0].Concert.Title != "Live on the river" || len(public[0].Concert.Artists) != 2 || public[0].Tables[0].MaxExtraSeats != 2 {
		t.Fatalf("concert or allowance not returned: %+v %v", public, err)
	}

	reserve := func(in ReserveCruiseInput) (CruiseReservation, error) {
		in.SailingID = v.ID
		return s.ReserveCruise(ctx, in, "member", Token())
	}
	// Over the allowance, or on a table without a chair price, is refused.
	if _, err = reserve(ReserveCruiseInput{Tables: []string{"A1"}, ExtraSeats: map[string]int{"A1": 3}, Guests: 7, ExpectedTotal: 700000}); !errors.Is(err, ErrConflict) {
		t.Fatal("3 extra seats accepted", err)
	}
	if _, err = reserve(ReserveCruiseInput{Tables: []string{"A2"}, ExtraSeats: map[string]int{"A2": 1}, Guests: 5, ExpectedTotal: 500000}); !errors.Is(err, ErrConflict) {
		t.Fatal("extra seat accepted on unpriced table", err)
	}
	// An extra-seat entry for a table that is not in the booking is refused.
	if _, err = reserve(ReserveCruiseInput{Tables: []string{"A1"}, ExtraSeats: map[string]int{"A2": 1}, Guests: 4, ExpectedTotal: 400000}); !errors.Is(err, ErrConflict) {
		t.Fatal("stray extra-seat entry accepted", err)
	}
	// More guests than table plus extras is refused; the total must match table + chairs.
	if _, err = reserve(ReserveCruiseInput{Tables: []string{"A1"}, ExtraSeats: map[string]int{"A1": 1}, Guests: 6, ExpectedTotal: 500000}); !errors.Is(err, ErrConflict) {
		t.Fatal("guests above capacity accepted", err)
	}
	if _, err = reserve(ReserveCruiseInput{Tables: []string{"A1"}, ExtraSeats: map[string]int{"A1": 2}, Guests: 6, ExpectedTotal: 400000}); !errors.Is(err, ErrConflict) {
		t.Fatal("extra seats priced as free", err)
	}
	r, err := reserve(ReserveCruiseInput{Tables: []string{"A1"}, ExtraSeats: map[string]int{"A1": 2}, Guests: 6, ExpectedTotal: 600000})
	if err != nil {
		t.Fatal("table + 2 extra seats", err)
	}
	if r.TableTotal != 600000 || r.Guests != 6 || r.ExtraSeats["A1"] != 2 {
		t.Fatalf("reservation %+v", r)
	}
	detail, err := s.ConfirmCruisePayment(ctx, r.ID, "staff", "EXTRA-"+strings.ToLower(Token()[:8]), 600000)
	if err != nil {
		t.Fatal(err)
	}
	if len(detail.Tickets) != 6 {
		t.Fatalf("want a ticket for each of 6 guests, got %d", len(detail.Tickets))
	}
}

func TestCombineTables(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES('staff','staff@example.test','admin'),('member','member@example.test','user')`); err != nil {
		t.Fatal(err)
	}
	dep := time.Now().Add(48 * time.Hour)
	board := dep.Add(-15 * time.Minute)
	v, err := s.SaveSailing(ctx, Sailing{VesselID: "unicorn", Title: "Combine", Status: "published", Verified: true, Departure: &dep, Boarding: &board, Pier: "QA",
		Tables: []SailingTable{
			{ID: "A1", Deck: "upper", Seats: 4, Price: 400000, X: 300, Y: 200},
			{ID: "A2", Deck: "upper", Seats: 6, Price: 600000, X: 400, Y: 200},
			{ID: "B1", Deck: "lower", Seats: 2, Price: 200000, X: 300, Y: 300},
			{ID: "A3", Deck: "upper", Seats: 8, Price: 800000, X: 500, Y: 200},
		}}, "staff")
	if err != nil {
		t.Fatal(err)
	}
	reserve := func(in ReserveCruiseInput) (CruiseReservation, error) {
		in.SailingID = v.ID
		return s.ReserveCruise(ctx, in, "member", Token())
	}
	// One table, individual chairs, or tables on different decks cannot be combined.
	if _, err = reserve(ReserveCruiseInput{Tables: []string{"A1"}, CombineTables: true, Guests: 4, ExpectedTotal: 400000}); !errors.Is(err, ErrConflict) {
		t.Fatal("combining a single table accepted", err)
	}
	if _, err = reserve(ReserveCruiseInput{Tables: []string{"A1", "B1"}, CombineTables: true, Guests: 6, ExpectedTotal: 600000}); !errors.Is(err, ErrConflict) {
		t.Fatal("combining tables on different decks accepted", err)
	}
	if _, err = reserve(ReserveCruiseInput{SeatIDs: []string{"A1:1", "A2:1"}, CombineTables: true, Guests: 2, ExpectedTotal: 1}); !errors.Is(err, ErrConflict) {
		t.Fatal("combining individual chairs accepted", err)
	}
	// Different decks are fine when the tables stay separate.
	r, err := reserve(ReserveCruiseInput{Tables: []string{"A1", "B1"}, Guests: 6, ExpectedTotal: 600000})
	if err != nil || r.CombineTables {
		t.Fatalf("separate tables %+v %v", r, err)
	}
	if err = s.CancelCruiseReservation(ctx, r.ID, "member"); err != nil {
		t.Fatal(err)
	}
	// Two tables of different sizes on one deck, combined, priced as the sum.
	r, err = reserve(ReserveCruiseInput{Tables: []string{"A2", "A1"}, CombineTables: true, Guests: 10, ExpectedTotal: 1000000})
	if err != nil {
		t.Fatal("combined tables", err)
	}
	if !r.CombineTables || r.TableTotal != 1000000 || r.Guests != 10 || len(r.TableIDs) != 2 {
		t.Fatalf("reservation %+v", r)
	}
	got, err := s.CruiseReservation(ctx, r.ID, "member")
	if err != nil || !got.CombineTables {
		t.Fatalf("flag not stored: %+v %v", got, err)
	}
}
