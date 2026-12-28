package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

// DynamicSection is an area of the vessel (deck, side, view) with a seat budget. Tables are
// not fixed: a booking gets its own table sized to the party, and the party's footprint
// (guests rounded up to table_step) is taken from the budget.
type DynamicSection struct {
	ID        string `json:"id"`
	NameTH    string `json:"name_th"`
	NameEN    string `json:"name_en"`
	Deck      string `json:"deck"`
	Side      string `json:"side"`
	View      string `json:"view"`
	Capacity  int    `json:"capacity"`
	TableStep int    `json:"table_step"`
	MaxParty  int    `json:"max_party"`
	SeatPrice int    `json:"seat_price"`
	SortOrder int    `json:"sort_order"`
	// Read-only, computed from live bookings.
	Remaining int `json:"remaining"`
}

// DynamicPlacement is stored with the reservation and shown to the customer and staff.
type DynamicPlacement struct {
	SectionID string `json:"section_id"`
	NameTH    string `json:"name_th"`
	NameEN    string `json:"name_en"`
	Deck      string `json:"deck"`
	Side      string `json:"side"`
	View      string `json:"view"`
	Table     string `json:"table"`
	Footprint int    `json:"footprint"`
	SeatPrice int    `json:"seat_price"`
}

type DynamicPreference struct {
	Deck string `json:"deck"`
	Side string `json:"side"`
	View string `json:"view"`
	// Section pins one section (the customer picked an alternative).
	Section string `json:"section_id"`
}

// DynamicProposal answers "can we seat this party here?" without holding anything.
type DynamicProposal struct {
	Possible     bool              `json:"possible"`
	Reason       string            `json:"reason"` // "", "no_section", "party_too_large", "full"
	Placement    *DynamicPlacement `json:"placement,omitempty"`
	SeatIDs      []string          `json:"seat_ids"`
	Guests       int               `json:"guests"`
	Total        int               `json:"total"`
	Matches      bool              `json:"matches_preference"`
	Alternatives []DynamicSection  `json:"alternatives"`
}

var sectionID = regexp.MustCompile(`^[A-Z][A-Z0-9]{0,5}$`)

var dynamicDecks = map[string]bool{"upper": true, "lower": true}
var dynamicSides = map[string]bool{"starboard": true, "port": true, "center": true}
var dynamicViews = map[string]bool{"": true, "stage": true, "river": true, "city": true}

// footprint is how many seats of the budget a party uses: guests rounded up to a whole table step.
func footprint(guests, step int) int {
	if step < 1 {
		step = 1
	}
	return (guests + step - 1) / step * step
}

func validDynamicSections(sections []DynamicSection, published bool) bool {
	if len(sections) > 24 || (published && len(sections) == 0) {
		return false
	}
	seen := map[string]bool{}
	for _, c := range sections {
		if !sectionID.MatchString(c.ID) || seen[c.ID] || strings.TrimSpace(c.NameTH) == "" || strings.TrimSpace(c.NameEN) == "" ||
			utf8.RuneCountInString(c.NameTH) > 60 || utf8.RuneCountInString(c.NameEN) > 60 ||
			!dynamicDecks[c.Deck] || !dynamicSides[c.Side] || !dynamicViews[c.View] ||
			c.Capacity < 1 || c.Capacity > 400 || (c.TableStep != 1 && c.TableStep != 2) || c.MaxParty < 1 || c.MaxParty > 20 ||
			c.SeatPrice < 0 || c.SeatPrice > 100000000 || (published && c.SeatPrice < 1) || c.SortOrder < 0 || c.SortOrder > 10000 ||
			footprint(c.MaxParty, c.TableStep) > c.Capacity {
			return false
		}
		seen[c.ID] = true
	}
	return true
}

type dbQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// loadSections reads a sailing's sections with the seats still free in each.
func loadSections(ctx context.Context, q dbQuerier, sailing string) ([]DynamicSection, error) {
	rows, err := q.Query(ctx, `SELECT c.id,c.name_th,c.name_en,c.deck,c.side,c.view,c.capacity,c.table_step,c.max_party,c.seat_price,c.sort_order,
		c.capacity-COALESCE((SELECT sum((r.dynamic->>'footprint')::int) FROM cruise_reservations r WHERE r.sailing_id=c.sailing_id AND r.dynamic->>'section_id'=c.id AND (r.status='confirmed' OR (r.status='held' AND r.expires_at>now()))),0)
		FROM sailing_sections c WHERE c.sailing_id=$1 ORDER BY c.sort_order,c.id`, sailing)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DynamicSection{}
	for rows.Next() {
		var c DynamicSection
		if err = rows.Scan(&c.ID, &c.NameTH, &c.NameEN, &c.Deck, &c.Side, &c.View, &c.Capacity, &c.TableStep, &c.MaxParty, &c.SeatPrice, &c.SortOrder, &c.Remaining); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// nextTable is the lowest table number in the section that no live booking uses.
func nextTable(ctx context.Context, q dbQuerier, sailing, section string) (string, error) {
	rows, err := q.Query(ctx, `SELECT r.dynamic->>'table' FROM cruise_reservations r WHERE r.sailing_id=$1 AND r.dynamic->>'section_id'=$2 AND (r.status='confirmed' OR (r.status='held' AND r.expires_at>now()))`, sailing, section)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	used := map[string]bool{}
	for rows.Next() {
		var t string
		if err = rows.Scan(&t); err != nil {
			return "", err
		}
		used[t] = true
	}
	if err = rows.Err(); err != nil {
		return "", err
	}
	for n := 1; n <= 400; n++ {
		id := fmt.Sprintf("%s-%d", section, n)
		if !used[id] {
			return id, nil
		}
	}
	return "", ErrConflict
}

func (c DynamicSection) placement(table string, guests int) DynamicPlacement {
	return DynamicPlacement{SectionID: c.ID, NameTH: c.NameTH, NameEN: c.NameEN, Deck: c.Deck, Side: c.Side, View: c.View, Table: table, Footprint: footprint(guests, c.TableStep), SeatPrice: c.SeatPrice}
}

func seatIDsFor(table string, guests int) []string {
	out := make([]string, guests)
	for i := range out {
		out[i] = fmt.Sprintf("%s:%d", table, i+1)
	}
	return out
}

func (c DynamicSection) fits(guests int) bool {
	return guests >= 1 && guests <= c.MaxParty && c.Remaining >= footprint(guests, c.TableStep)
}

func (p DynamicPreference) matches(c DynamicSection) bool {
	return (p.Section == "" || p.Section == c.ID) && (p.Deck == "" || p.Deck == c.Deck) && (p.Side == "" || p.Side == c.Side) && (p.View == "" || p.View == c.View)
}

// ErrNotDynamic is returned when the sailing sells fixed tables.
var ErrNotDynamic = errors.New("รอบนี้ไม่ได้เปิดจองแบบเลือกโซน")

// ProposeDynamicSeats checks whether a party fits and where it would sit. It holds nothing:
// booking re-checks everything and names the table it expects.
func (s *Service) ProposeDynamicSeats(ctx context.Context, sailing string, guests int, pref DynamicPreference) (DynamicProposal, error) {
	out := DynamicProposal{SeatIDs: []string{}, Alternatives: []DynamicSection{}, Guests: guests}
	if guests < 1 || guests > 20 || !validPref(pref) {
		return out, ErrConflict
	}
	var mode string
	err := s.DB.QueryRow(ctx, `SELECT s.booking_mode FROM sailings s JOIN vessels v ON v.id=s.vessel_id WHERE s.id=$1 AND s.status='published' AND s.verified AND s.departure_at>now() AND v.active`, sailing).Scan(&mode)
	if err != nil {
		return out, err
	}
	if mode != "dynamic" {
		return out, ErrNotDynamic
	}
	sections, err := loadSections(ctx, s.DB, sailing)
	if err != nil {
		return out, err
	}
	var matching, fitting []DynamicSection
	tooLarge := false
	for _, c := range sections {
		if pref.matches(c) {
			matching = append(matching, c)
			if guests > c.MaxParty {
				tooLarge = true
			}
		}
		if c.fits(guests) {
			fitting = append(fitting, c)
		}
	}
	var best *DynamicSection
	for _, c := range matching {
		if !c.fits(guests) {
			continue
		}
		// Best fit: leave the least unused budget, so large parties still find room.
		if best == nil || c.Remaining-footprint(guests, c.TableStep) < best.Remaining-footprint(guests, best.TableStep) {
			c := c
			best = &c
		}
	}
	if best != nil {
		table, err := nextTable(ctx, s.DB, sailing, best.ID)
		if err != nil {
			return out, err
		}
		p := best.placement(table, guests)
		out.Possible, out.Matches, out.Placement = true, true, &p
		out.SeatIDs = seatIDsFor(table, guests)
		out.Total = guests * best.SeatPrice
		return out, nil
	}
	switch {
	case len(matching) == 0:
		out.Reason = "no_section"
	case len(matching) > 0 && tooLarge && !anyFits(matching, guests):
		out.Reason = "party_too_large"
	default:
		out.Reason = "full"
	}
	// Offer sections elsewhere on the vessel that could take the party, nearest preference first.
	score := func(c DynamicSection) int {
		n := 0
		for _, ok := range []bool{pref.Deck == "" || pref.Deck == c.Deck, pref.Side == "" || pref.Side == c.Side, pref.View == "" || pref.View == c.View} {
			if ok {
				n++
			}
		}
		return n
	}
	sort.SliceStable(fitting, func(i, j int) bool { return score(fitting[i]) > score(fitting[j]) })
	if len(fitting) > 4 {
		fitting = fitting[:4]
	}
	if fitting != nil {
		out.Alternatives = fitting
	}
	return out, nil
}

func anyFits(sections []DynamicSection, guests int) bool {
	for _, c := range sections {
		if guests <= c.MaxParty {
			return true
		}
	}
	return false
}

func validPref(p DynamicPreference) bool {
	return (p.Deck == "" || dynamicDecks[p.Deck]) && (p.Side == "" || dynamicSides[p.Side]) && dynamicViews[p.View] && len(p.Section) <= 6
}

// allocateDynamic runs inside the booking transaction, with the sailing row locked, so two
// bookings cannot take the same budget or table.
func allocateDynamic(ctx context.Context, tx pgx.Tx, sailing, section string, guests int) (DynamicPlacement, []string, error) {
	sections, err := loadSections(ctx, tx, sailing)
	if err != nil {
		return DynamicPlacement{}, nil, err
	}
	for _, c := range sections {
		if c.ID != section {
			continue
		}
		if !c.fits(guests) {
			return DynamicPlacement{}, nil, ErrConflict
		}
		table, err := nextTable(ctx, tx, sailing, c.ID)
		if err != nil {
			return DynamicPlacement{}, nil, err
		}
		return c.placement(table, guests), seatIDsFor(table, guests), nil
	}
	return DynamicPlacement{}, nil, ErrConflict
}

func marshalPlacement(p *DynamicPlacement) ([]byte, error) {
	if p == nil {
		return nil, nil
	}
	return json.Marshal(p)
}
