package service

import (
	"context"
	"errors"
	"testing"
	"time"
)

func demoFixture(t *testing.T, s *Service) (Sailing, CruiseReservation) {
	t.Helper()
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,name,role) VALUES('staff','staff@example.test','Admin','admin'),('member','member@example.test','Guest','user'),('other','other@example.test','Other','user'),('operator','operator@example.test','Crew','operator')`); err != nil {
		t.Fatal(err)
	}
	dep := time.Now().Add(24 * time.Hour)
	board := dep.Add(-15 * time.Minute)
	sailing, err := s.SaveSailing(ctx, Sailing{VesselID: "unicorn", Title: "QA only", Status: "published", Verified: true, Departure: &dep, Boarding: &board, Pier: "ICONSIAM Pier 4", Tables: []SailingTable{{ID: "U01", Deck: "upper", Seats: 4, Price: 480000, X: 280, Y: 150}}}, "staff")
	if err != nil {
		t.Fatal(err)
	}
	r, err := s.ReserveCruise(ctx, ReserveCruiseInput{SailingID: sailing.ID, Tables: []string{"U01"}, Guests: 2, ExpectedTotal: 480000, CustomerName: "Guest", CustomerPhone: "000-test"}, "member", Token())
	if err != nil {
		t.Fatal(err)
	}
	return sailing, r
}

func TestDemoPayConfirmsOwnHoldOnlyWhenEnabled(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	_, r := demoFixture(t, s)

	// Off by default: nothing is confirmed, no payment is recorded.
	if _, err := s.DemoPayCruiseReservation(ctx, r.ID, "member"); !errors.Is(err, ErrConflict) {
		t.Fatal("demo payment worked while disabled", err)
	}
	s.DemoConfirmation = true
	s.DemoPaymentBypass = true
	// Another customer cannot pay for it.
	if _, err := s.DemoPayCruiseReservation(ctx, r.ID, "other"); !errors.Is(err, ErrConflict) {
		t.Fatal("foreign reservation paid", err)
	}
	if _, err := s.DemoPayCruiseReservation(ctx, "missing", "member"); !errors.Is(err, ErrConflict) {
		t.Fatal("unknown reservation paid", err)
	}
	var n int
	if err := s.DB.QueryRow(ctx, `SELECT count(*) FROM cruise_payments`).Scan(&n); err != nil || n != 0 {
		t.Fatal("payment recorded by a refused request", n, err)
	}

	paid, err := s.DemoPayCruiseReservation(ctx, r.ID, "member")
	if err != nil {
		t.Fatal(err)
	}
	if paid.Status != "confirmed" || !paid.DemoPayment || len(paid.Tickets) != 2 || len(paid.Emails) != 2 {
		t.Fatal("demo confirmation incomplete", paid)
	}
	for _, ticket := range paid.Tickets {
		if !IsTicketNumber(ticket.Number) {
			t.Fatal("ticket has no short number", ticket)
		}
	}
	var provider string
	if err = s.DB.QueryRow(ctx, `SELECT provider FROM cruise_payments WHERE reservation_id=$1`, r.ID).Scan(&provider); err != nil || provider != "demo" {
		t.Fatal("payment not labelled demo", provider, err)
	}
	// Repeating the click is idempotent.
	again, err := s.DemoPayCruiseReservation(ctx, r.ID, "member")
	if err != nil || len(again.Tickets) != 2 || again.Tickets[0].ID != paid.Tickets[0].ID {
		t.Fatal("repeat demo payment changed tickets", err)
	}
	// Turning the flag off again stops further use.
	s.DemoPaymentBypass = false
	if _, err = s.DemoPayCruiseReservation(ctx, r.ID, "member"); !errors.Is(err, ErrConflict) {
		t.Fatal("demo payment worked after disabling", err)
	}
}

func TestCheckInAcceptsQRCodeOrBarcodeNumber(t *testing.T) {
	s := isolatedTableService(t)
	s.DemoConfirmation = true
	s.DemoPaymentBypass = true
	ctx := context.Background()
	sailing, r := demoFixture(t, s)
	paid, err := s.DemoPayCruiseReservation(ctx, r.ID, "member")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.DB.Exec(ctx, `UPDATE sailings SET boarding_at=now()-interval '1 minute' WHERE id=$1`, sailing.ID); err != nil {
		t.Fatal(err)
	}
	first, second := paid.Tickets[0], paid.Tickets[1]
	if _, err = s.CheckInCruiseTicket(ctx, first.Number, "another-round", "operator"); err == nil {
		t.Fatal("barcode admitted on the wrong sailing")
	}
	if _, err = s.CheckInCruiseTicket(ctx, "000000000000", sailing.ID, "operator"); err == nil {
		t.Fatal("unknown number admitted")
	}
	if _, err = s.CheckInCruiseTicket(ctx, first.Number, sailing.ID, "member"); !errors.Is(err, ErrConflict) {
		t.Fatal("customer scanned a barcode", err)
	}
	got, err := s.CheckInCruiseTicket(ctx, " "+first.Number+"\n", sailing.ID, "operator")
	if err != nil || got.ID != first.ID || got.CheckedIn == nil {
		t.Fatal("barcode check-in failed", got, err)
	}
	// The same ticket cannot be admitted again by either code.
	if _, err = s.CheckInCruiseTicket(ctx, first.ID, sailing.ID, "operator"); !errors.Is(err, ErrConflict) {
		t.Fatal("QR reused after barcode", err)
	}
	if _, err = s.CheckInCruiseTicket(ctx, first.Number, sailing.ID, "operator"); !errors.Is(err, ErrConflict) {
		t.Fatal("barcode reused", err)
	}
	// QR still works for the other guest.
	if got, err = s.CheckInCruiseTicket(ctx, second.ID, sailing.ID, "operator"); err != nil || got.Number != second.Number {
		t.Fatal("QR check-in failed", got, err)
	}
}
