package service

import (
	"context"
	"errors"
	"testing"
)

func TestTicketNumberFormat(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		n := TicketNumber()
		if !IsTicketNumber(n) {
			t.Fatalf("not a 12-digit number: %q", n)
		}
		seen[n] = true
	}
	if len(seen) < 199 {
		t.Fatalf("ticket numbers collided: %d unique of 200", len(seen))
	}
	for _, bad := range []string{"", "12345678901", "1234567890123", "12345678901a", "RLC1.abcdef"} {
		if IsTicketNumber(bad) {
			t.Fatalf("%q accepted", bad)
		}
	}
}

// The bypass must refuse before touching the database unless both flags are on.
func TestDemoPayRefusedUnlessExplicitlyEnabled(t *testing.T) {
	for _, s := range []*Service{
		{},
		{DemoConfirmation: true},
		{DemoPaymentBypass: true},
	} {
		if _, err := s.DemoPayCruiseReservation(context.Background(), "any", "user"); !errors.Is(err, ErrConflict) {
			t.Fatalf("expected ErrConflict, got %v", err)
		}
	}
}
