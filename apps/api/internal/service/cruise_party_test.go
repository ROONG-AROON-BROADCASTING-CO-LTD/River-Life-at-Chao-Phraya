package service

import (
	"context"
	"errors"
	"testing"
	"time"
)

// Adults and children are recorded with the booking and must add up to the guests; the
// ticket detail carries the seating plan so a ticket can show where the guest sits.
func TestBookingPartySplitAndTicketPlan(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES('staff','staff@party.test','admin'),('member','member@party.test','user')`); err != nil {
		t.Fatal(err)
	}
	dep := time.Now().Add(48 * time.Hour)
	board := dep.Add(-time.Hour)
	v, err := s.SaveSailing(ctx, Sailing{VesselID: "unicorn", Title: "Party QA", Status: "published", Verified: true, Departure: &dep, Boarding: &board, Pier: "QA", Tables: []SailingTable{
		{ID: "B1-01", Section: "B1", Side: "left", Deck: "upper", Seats: 4, Price: 400000, SeatPrice: 100000, X: 310, Y: 440},
		// No side sent: the server stores the section's, which is the right side for B2.
		{ID: "B2-01", Section: "B2", Deck: "upper", Seats: 4, Price: 400000, SeatPrice: 100000, X: 310, Y: 140},
	}}, "staff")
	if err != nil {
		t.Fatal(err)
	}
	seats := func(adults, children int, ids ...string) ReserveCruiseInput {
		return ReserveCruiseInput{SailingID: v.ID, SeatIDs: ids, Guests: len(ids), ExpectedTotal: 100000 * len(ids), Adults: adults, Children: children}
	}
	// The split must add up to the guests, with at least one adult.
	for _, bad := range []ReserveCruiseInput{
		seats(0, 3, "B1-01:1", "B1-01:2", "B1-01:3"),
		seats(1, 1, "B1-01:1", "B1-01:2", "B1-01:3"),
		seats(4, 0, "B1-01:1", "B1-01:2", "B1-01:3"),
		seats(3, -1, "B1-01:1", "B1-01:2"),
	} {
		if _, err = s.ReserveCruise(ctx, bad, "member", Token()); !errors.Is(err, ErrConflict) {
			t.Fatalf("bad party split accepted: %+v: %v", bad, err)
		}
	}
	held, err := s.ReserveCruise(ctx, seats(2, 1, "B1-01:1", "B1-01:2", "B1-01:3"), "member", Token())
	if err != nil || held.Adults != 2 || held.Children != 1 || held.Guests != 3 || held.Total != 300000 {
		t.Fatalf("party split not recorded: %+v %v", held, err)
	}
	reread, err := s.CruiseReservation(ctx, held.ID, "member")
	if err != nil || reread.Adults != 2 || reread.Children != 1 {
		t.Fatalf("party split not stored: %+v %v", reread, err)
	}
	// Older clients send no split: everyone is an adult.
	if err = s.CancelCruiseReservation(ctx, held.ID, "member"); err != nil {
		t.Fatal(err)
	}
	legacy, err := s.ReserveCruise(ctx, seats(0, 0, "B2-01:1", "B2-01:2"), "member", Token())
	if err != nil || legacy.Adults != 2 || legacy.Children != 0 {
		t.Fatalf("legacy booking not read as adults: %+v %v", legacy, err)
	}
	// The staff list and the payment results share one detail shape and carry no plan; only the
	// customer's own ticket does, and only for the account that owns the reservation.
	plain, err := s.CruiseReservationDetail(ctx, legacy.ID, "member")
	if err != nil || len(plain.Plan) != 0 {
		t.Fatalf("shared detail must not carry the plan: %+v %v", plain.Plan, err)
	}
	if _, err = s.CruiseReservationTicket(ctx, legacy.ID, "someone-else"); err == nil {
		t.Fatal("another account read this ticket and plan")
	}
	detail, err := s.CruiseReservationTicket(ctx, legacy.ID, "member")
	if err != nil || len(detail.Plan) != 2 {
		t.Fatalf("ticket detail has no plan: %+v %v", detail.Plan, err)
	}
	var found bool
	for _, p := range detail.Plan {
		if p.ID == "B2-01" && p.Section == "B2" && p.Side == "right" && p.Deck == "upper" && p.Seats == 4 && p.X == 310 && p.Y == 140 {
			found = true
		}
	}
	if !found {
		t.Fatalf("plan table missing section/side/position: %+v", detail.Plan)
	}
}
