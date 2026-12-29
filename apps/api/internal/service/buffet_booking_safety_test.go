package service

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"
)

// Money and seats for a Cruise Buffet sailing, in both ways of buying: single chairs and a whole
// table. Twelve accounts race for the same chair and the same table, a wrong total never holds
// anything, an expired hold cannot be paid, and its seats can be sold again and paid exactly once.
func TestBuffetSectionBookingSafety(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES('staff','staff@safety.test','admin')`); err != nil {
		t.Fatal(err)
	}
	const racers = 12
	users := make([]string, racers)
	for i := range users {
		users[i] = fmt.Sprintf("guest%02d", i)
		if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES($1,$2,'user')`, users[i], users[i]+"@safety.test"); err != nil {
			t.Fatal(err)
		}
	}
	dep := time.Now().Add(48 * time.Hour)
	board := dep.Add(-time.Hour)
	const tablePrice, seatPrice = 400000, 100000
	v, err := s.SaveSailing(ctx, Sailing{VesselID: "unicorn", Title: "Safety QA", Status: "published", Verified: true, Departure: &dep, Boarding: &board, Pier: "QA", Tables: []SailingTable{
		{ID: "B1-01", Section: "B1", Side: "left", Deck: "upper", Seats: 4, Price: tablePrice, SeatPrice: seatPrice, X: 310, Y: 440},
		{ID: "B1-02", Section: "B1", Side: "left", Deck: "upper", Seats: 4, Price: tablePrice, SeatPrice: seatPrice, X: 410, Y: 440},
		{ID: "B2-01", Section: "B2", Side: "right", Deck: "upper", Seats: 4, Price: tablePrice, SeatPrice: seatPrice, X: 310, Y: 140},
	}}, "staff")
	if err != nil {
		t.Fatal(err)
	}
	chairs := func(total int, ids ...string) ReserveCruiseInput {
		return ReserveCruiseInput{SailingID: v.ID, SeatIDs: ids, Guests: len(ids), ExpectedTotal: total, Adults: len(ids)}
	}
	table := func(total, guests int, id string) ReserveCruiseInput {
		return ReserveCruiseInput{SailingID: v.ID, Tables: []string{id}, Guests: guests, ExpectedTotal: total, Adults: guests}
	}
	untouched := func(step string) {
		t.Helper()
		public, e := s.Sailings(ctx, "unicorn", false)
		if e != nil || len(public) != 1 {
			t.Fatal(step, "sailing not listed", e)
		}
		for _, tb := range public[0].Tables {
			if !tb.Available || len(tb.AvailableSeats) != 4 {
				t.Fatalf("%s: a refused booking held %s: %+v", step, tb.ID, tb)
			}
		}
	}

	// A wrong total is refused and holds nothing, for chairs and for a table.
	for name, bad := range map[string]ReserveCruiseInput{
		"chairs one baht short":      chairs(2*seatPrice-1, "B1-01:1", "B1-01:2"),
		"chairs priced for one":      chairs(seatPrice, "B1-01:1", "B1-01:2"),
		"table at the chair price":   table(3*seatPrice, 3, "B1-02"),
		"table one baht short":       table(tablePrice-1, 3, "B1-02"),
		"table above the real price": table(tablePrice+1, 3, "B1-02"),
	} {
		if _, err = s.ReserveCruise(ctx, bad, users[0], Token()); !errors.Is(err, ErrConflict) {
			t.Fatalf("%s accepted: %v", name, err)
		}
	}
	untouched("wrong totals")

	// Twelve accounts race for one chair, then for one whole table: one hold each time.
	race := func(in ReserveCruiseInput) (winner string, id string) {
		t.Helper()
		var wg sync.WaitGroup
		var mu sync.Mutex
		wins := 0
		for _, user := range users {
			wg.Add(1)
			go func(user string) {
				defer wg.Done()
				r, e := s.ReserveCruise(ctx, in, user, Token())
				mu.Lock()
				defer mu.Unlock()
				switch {
				case e == nil:
					wins++
					winner, id = user, r.ID
				case !errors.Is(e, ErrConflict):
					t.Error("unexpected error in race:", e)
				}
			}(user)
		}
		wg.Wait()
		if wins != 1 {
			t.Fatalf("%d holds for one place, want 1", wins)
		}
		return winner, id
	}
	chairWinner, chairHold := race(chairs(seatPrice, "B2-01:1"))
	tableWinner, tableHold := race(table(tablePrice, 3, "B1-02"))
	// A whole table cannot be sold over a held chair, nor a chair over a held table.
	if _, err = s.ReserveCruise(ctx, table(tablePrice, 3, "B2-01"), users[0], Token()); !errors.Is(err, ErrConflict) {
		t.Fatal("whole table sold over a held chair", err)
	}
	if _, err = s.ReserveCruise(ctx, chairs(seatPrice, "B1-02:4"), users[0], Token()); !errors.Is(err, ErrConflict) {
		t.Fatal("chair sold inside a held table", err)
	}
	// ...while the other chairs of that table stay on sale.
	if _, err = s.ReserveCruise(ctx, chairs(seatPrice, "B2-01:2"), users[1], Token()); err != nil {
		t.Fatal("free chair at a shared table refused", err)
	}

	// An expired hold cannot be paid, and a late payment does not take seats back.
	if _, err = s.DB.Exec(ctx, `UPDATE cruise_reservations SET expires_at=now()-interval '1 second' WHERE id=ANY($1)`, []string{chairHold, tableHold}); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{chairHold, tableHold} {
		if _, err = s.ConfirmCruisePayment(ctx, id, "staff", "LATE-"+id, map[string]int{chairHold: seatPrice, tableHold: tablePrice}[id]); !errors.Is(err, ErrConflict) {
			t.Fatal("expired hold was paid", id, err)
		}
	}

	// The released chair and table sell again, to someone else, and are paid exactly once.
	pay := func(buyer string, in ReserveCruiseInput, tickets int) CruiseReservationDetail {
		t.Helper()
		r, e := s.ReserveCruise(ctx, in, buyer, Token())
		if e != nil {
			t.Fatal("released place could not be sold again:", e)
		}
		if r.Total != in.ExpectedTotal || r.Guests != in.Guests {
			t.Fatalf("hold total %d/%d guests, want %d/%d", r.Total, r.Guests, in.ExpectedTotal, in.Guests)
		}
		if _, e = s.ConfirmCruisePayment(ctx, r.ID, "staff", "SHORT-"+r.ID, r.Total-1); !errors.Is(e, ErrConflict) {
			t.Fatal("short payment confirmed", e)
		}
		if _, e = s.ConfirmCruisePayment(ctx, r.ID, "staff", "OVER-"+r.ID, r.Total+1); !errors.Is(e, ErrConflict) {
			t.Fatal("overpayment confirmed", e)
		}
		done, e := s.ConfirmCruisePayment(ctx, r.ID, "staff", "PAID-"+r.ID, r.Total)
		if e != nil || done.Status != "confirmed" || len(done.Tickets) != tickets {
			t.Fatalf("payment did not confirm %d tickets: %+v %v", tickets, done, e)
		}
		again, e := s.ConfirmCruisePayment(ctx, r.ID, "staff", "PAID-"+r.ID, r.Total)
		if e != nil || len(again.Tickets) != tickets || again.Tickets[0].ID != done.Tickets[0].ID {
			t.Fatal("paying twice issued different tickets", e)
		}
		return done
	}
	other := users[2]
	if other == chairWinner || other == tableWinner {
		other = users[3]
	}
	seat := pay(other, chairs(seatPrice, "B2-01:1"), 1)
	if seat.Tickets[0].TableID != "B2-01:1" {
		t.Fatalf("chair ticket names %q, want the chair", seat.Tickets[0].TableID)
	}
	whole := pay(other, table(tablePrice, 3, "B1-02"), 3)
	for _, tk := range whole.Tickets {
		if tk.TableID != "B1-02" {
			t.Fatalf("table ticket names %q, want the table", tk.TableID)
		}
	}
	// What is paid for stays sold: no one can hold it again.
	if _, err = s.ReserveCruise(ctx, chairs(seatPrice, "B2-01:1"), users[4], Token()); !errors.Is(err, ErrConflict) {
		t.Fatal("paid chair sold twice", err)
	}
	if _, err = s.ReserveCruise(ctx, table(tablePrice, 3, "B1-02"), users[4], Token()); !errors.Is(err, ErrConflict) {
		t.Fatal("paid table sold twice", err)
	}
}
