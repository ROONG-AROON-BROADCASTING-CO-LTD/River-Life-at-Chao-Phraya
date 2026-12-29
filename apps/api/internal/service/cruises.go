package service

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var ErrInvalidSailing = errors.New("กรุณาตรวจสอบวัน เวลา ท่าเรือ หมายเลขโต๊ะ ที่นั่ง ราคา ตำแหน่ง X/Y และเมนูเสริม พร้อมรับรองข้อมูลก่อนเปิดรับจอง")

// Closing stops new holds without changing existing customers' sailing terms.
func (s *Service) CloseSailing(ctx context.Context, id, actor string, revision int) error {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `UPDATE sailings SET status='closed',revision=revision+1 WHERE id=$1 AND revision=$2`, id, revision)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return ErrConflict
	}
	if _, err = tx.Exec(ctx, `INSERT INTO cruise_admin_audit(actor_id,sailing_id,action) VALUES($1,$2,'close')`, actor, id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

type Vessel struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Thai        string `json:"th"`
	Pier        string `json:"pier"`
	Time        string `json:"time"`
	Crop        string `json:"crop"`
	Description string `json:"description"`
	English     string `json:"english"`
}
type SailingTable struct {
	// Section is the Cruise Buffet section (A1, A2, B1, B2, C1, C2, D1, D2) the table belongs
	// to, or "" for a table that is not assigned to a section.
	Section string `json:"section"`
	// Side is "left" or "right" (facing the bow) for sections that have two sides, else "".
	Side           string   `json:"side"`
	SeatPrice      int      `json:"seat_price"`
	MaxExtraSeats  int      `json:"max_extra_seats"`
	AvailableSeats []string `json:"available_seats"`
	ID             string   `json:"id"`
	Deck           string   `json:"deck"`
	Seats          int      `json:"seats"`
	Price          int      `json:"price"`
	Available      bool     `json:"available"`
	X              int      `json:"x"`
	Y              int      `json:"y"`
}
type CruiseExtra struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Category    string `json:"category"`
	Description string `json:"description"`
	Image       string `json:"image"`
	Price       int    `json:"price"`
	Stock       int    `json:"stock"`
	Remaining   int    `json:"remaining"`
	Enabled     bool   `json:"enabled"`
}
type Sailing struct {
	ID        string         `json:"id"`
	VesselID  string         `json:"vessel_id"`
	Title     string         `json:"title"`
	Departure *time.Time     `json:"departure_at"`
	Boarding  *time.Time     `json:"boarding_at"`
	Pier      string         `json:"pier"`
	Status    string         `json:"status"`
	Revision  int            `json:"revision"`
	Tables    []SailingTable `json:"tables"`
	Verified  bool           `json:"verified"`
	Extras    []CruiseExtra  `json:"extras"`
	Concert   CruiseConcert  `json:"concert"`
	// BookingMode is "fixed" (customers pick tables or chairs) or "dynamic" (customers give a
	// party size and preferences and the system places them in a section).
	BookingMode string           `json:"booking_mode"`
	Sections    []DynamicSection `json:"sections"`
}

// CruiseConcert is optional text about a concert on board; all fields may be empty.
type CruiseConcert struct {
	Title       string   `json:"title"`
	Artists     []string `json:"artists"`
	Description string   `json:"description"`
}
type CruiseReservation struct {
	SeatIDs       []string       `json:"seat_ids"`
	ExtraSeats    map[string]int `json:"extra_seats"`
	CombineTables bool           `json:"combine_tables"`
	ID            string         `json:"id"`
	SailingID     string         `json:"sailing_id"`
	Title         string         `json:"title"`
	Vessel        string         `json:"vessel"`
	Departure     *time.Time     `json:"departure_at"`
	Pier          string         `json:"pier"`
	TableIDs      []string       `json:"table_ids"`
	Guests        int            `json:"guest_count"`
	Total         int            `json:"total"`
	Status        string         `json:"status"`
	Expires       time.Time      `json:"expires_at"`
	TableTotal    int            `json:"table_total"`
	ExtrasTotal   int            `json:"extras_total"`
	Notes         string         `json:"notes"`
	Requests      []string       `json:"requests"`
	CustomerName  string         `json:"customer_name"`
	CustomerPhone string         `json:"customer_phone"`
	// Adults and Children add up to Guests; every guest takes a seat.
	Adults   int              `json:"adults"`
	Children int              `json:"children"`
	Items    []CruiseLineItem `json:"items"`
	// Dynamic is set for bookings placed by section; empty for fixed-table bookings.
	Dynamic *DynamicPlacement `json:"dynamic,omitempty"`
}
type CruiseLineItem struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Category  string `json:"category"`
	Quantity  int    `json:"quantity"`
	UnitPrice int    `json:"unit_price"`
}

func (s *Service) Vessels(ctx context.Context) ([]Vessel, error) {
	rows, err := s.DB.Query(ctx, `SELECT id,name,name_th,pier,sailing_time,image_crop,description,description_en FROM vessels WHERE active ORDER BY CASE id WHEN 'unicorn' THEN 0 ELSE 1 END,id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Vessel{}
	for rows.Next() {
		var v Vessel
		if err = rows.Scan(&v.ID, &v.Name, &v.Thai, &v.Pier, &v.Time, &v.Crop, &v.Description, &v.English); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (s *Service) Sailings(ctx context.Context, vessel string, admin bool) ([]Sailing, error) {
	rows, err := s.DB.Query(ctx, `SELECT s.id,s.vessel_id,s.title,s.departure_at,s.boarding_at,s.pier,s.status,s.revision,s.verified,s.extras,s.concert,s.booking_mode FROM sailings s JOIN vessels v ON v.id=s.vessel_id WHERE ($1='' OR s.vessel_id=$1) AND ($2 OR (v.active AND s.verified AND s.status='published' AND s.departure_at>now())) ORDER BY s.departure_at NULLS LAST,s.created_at DESC LIMIT 200`, vessel, admin)
	if err != nil {
		return nil, err
	}
	out := []Sailing{}
	for rows.Next() {
		var v Sailing
		var extraJSON, concertJSON []byte
		if err = rows.Scan(&v.ID, &v.VesselID, &v.Title, &v.Departure, &v.Boarding, &v.Pier, &v.Status, &v.Revision, &v.Verified, &extraJSON, &concertJSON, &v.BookingMode); err != nil {
			rows.Close()
			return nil, err
		}
		if err = json.Unmarshal(concertJSON, &v.Concert); err != nil {
			rows.Close()
			return nil, err
		}
		if v.Concert.Artists == nil {
			v.Concert.Artists = []string{}
		}
		if err = json.Unmarshal(extraJSON, &v.Extras); err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, v)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	for i := range out {
		out[i].Tables = []SailingTable{}
		if sections, e := loadSections(ctx, s.DB, out[i].ID); e != nil {
			return nil, e
		} else {
			out[i].Sections = sections
		}
		r, e := s.DB.Query(ctx, `SELECT t.id,t.deck,t.seats,t.price,NOT EXISTS(SELECT 1 FROM cruise_reservations r WHERE r.sailing_id=t.sailing_id AND t.id=ANY(r.table_ids) AND (r.status='confirmed' OR (r.status='held' AND r.expires_at>now()))),t.x,t.y,t.seat_price,t.max_extra_seats,t.section,t.side FROM sailing_tables t WHERE t.sailing_id=$1 ORDER BY t.deck,t.id`, out[i].ID)
		if e != nil {
			return nil, e
		}
		for r.Next() {
			var t SailingTable
			if e = r.Scan(&t.ID, &t.Deck, &t.Seats, &t.Price, &t.Available, &t.X, &t.Y, &t.SeatPrice, &t.MaxExtraSeats, &t.Section, &t.Side); e != nil {
				r.Close()
				return nil, e
			}
			out[i].Tables = append(out[i].Tables, t)
		}
		e = r.Err()
		r.Close()
		if e != nil {
			return nil, e
		}
		// Read occupied inventory once per sailing, rather than once per chair.
		occupied, e := s.DB.Query(ctx, `SELECT table_ids,seat_ids FROM cruise_reservations WHERE sailing_id=$1 AND (status='confirmed' OR (status='held' AND expires_at>now()))`, out[i].ID)
		if e != nil {
			return nil, e
		}
		blockedTables, blockedSeats := map[string]bool{}, map[string]bool{}
		for occupied.Next() {
			var tables, seats []string
			if e = occupied.Scan(&tables, &seats); e != nil {
				occupied.Close()
				return nil, e
			}
			if len(seats) == 0 {
				for _, id := range tables {
					blockedTables[id] = true
				}
			}
			for _, id := range seats {
				blockedSeats[id] = true
			}
		}
		e = occupied.Err()
		occupied.Close()
		if e != nil {
			return nil, e
		}
		for j := range out[i].Tables {
			table := &out[i].Tables[j]
			table.AvailableSeats = []string{}
			for n := 1; n <= table.Seats; n++ {
				id := table.ID + ":" + strconv.Itoa(n)
				if table.SeatPrice > 0 && !blockedTables[table.ID] && !blockedSeats[id] {
					table.AvailableSeats = append(table.AvailableSeats, id)
				}
			}
		}
		stock, e := s.DB.Query(ctx, `SELECT i.extra_id,sum(i.quantity) FROM cruise_reservation_items i JOIN cruise_reservations r ON r.id=i.reservation_id WHERE r.sailing_id=$1 AND (r.status='confirmed' OR (r.status='held' AND r.expires_at>now())) GROUP BY i.extra_id`, out[i].ID)
		if e != nil {
			return nil, e
		}
		used := map[string]int{}
		for stock.Next() {
			var id string
			var n int
			if e = stock.Scan(&id, &n); e != nil {
				stock.Close()
				return nil, e
			}
			used[id] = n
		}
		e = stock.Err()
		stock.Close()
		if e != nil {
			return nil, e
		}
		visible := []CruiseExtra{}
		for _, item := range out[i].Extras {
			item.Remaining = max(0, item.Stock-used[item.ID])
			if admin || item.Enabled {
				visible = append(visible, item)
			}
		}
		out[i].Extras = visible
	}
	return out, nil
}

func validConcert(c CruiseConcert) bool {
	if utf8.RuneCountInString(c.Title) > 120 || utf8.RuneCountInString(c.Description) > 2000 || len(c.Artists) > 12 {
		return false
	}
	for _, a := range c.Artists {
		if strings.TrimSpace(a) == "" || utf8.RuneCountInString(a) > 80 {
			return false
		}
	}
	return true
}

// Drafts may be incomplete. Publication requires a future sailing and a priced seating plan.
// buffetSections are the eight Cruise Buffet deck sections and the side of the boat each one is
// on, as seen facing the bow. A is the bow, B the upper deck without a backrest, C the upper
// deck with one, D the lower deck. In B, C and D number 1 is the left side and number 2 the
// right. The bow is not split by side: A1 is the outer tables (the rim of the bow) and A2 the
// inner tables (the middle), and a table in A has no side (""). The web app keeps the same list
// (buffetSections.ts).
var buffetSections = map[string]string{
	"A1": "", "A2": "", "B1": "left", "B2": "right",
	"C1": "left", "C2": "right", "D1": "left", "D2": "right",
}

// minTableX is the left edge of the plan area a table may sit in: the bow sections (A1, A2) reach
// further towards the nose than the rest.
func minTableX(section string) int {
	if section == "A1" || section == "A2" {
		return 140
	}
	return 200
}

// validBuffetSection accepts "" (no section) or one of the eight Cruise Buffet sections.
func validBuffetSection(id string) bool {
	_, ok := buffetSections[id]
	return id == "" || ok
}

// validBuffetSide accepts a table with no side, or with the side its section is on. A table that
// belongs to no section has no side.
func validBuffetSide(section, side string) bool {
	if section == "" {
		return side == ""
	}
	return side == "" || side == buffetSections[section]
}

// validTableSeats accepts only a table of 2 seats or of 4 seats, in a Cruise Buffet section or
// not: those are the only table sizes the business sells.
func validTableSeats(seats int) bool {
	return seats == 2 || seats == 4
}

// buffetSide is the side a table is stored with: its section's side, "" outside a section. The
// side is never taken from the client, so a table cannot be stored on the wrong side.
func buffetSide(section string) string { return buffetSections[section] }

func validateSailing(v Sailing, now time.Time) bool {
	if strings.TrimSpace(v.Title) == "" || len(v.Title) > 240 || len(v.Pier) > 240 || len(v.Tables) > 150 || (v.Status != "draft" && v.Status != "published" && v.Status != "closed") {
		return false
	}
	if v.BookingMode == "" {
		v.BookingMode = "fixed"
	}
	if (v.BookingMode != "fixed" && v.BookingMode != "dynamic") || !validDynamicSections(v.Sections, v.Status == "published" && v.BookingMode == "dynamic") {
		return false
	}
	// A sailing sells either fixed tables or dynamic sections, never both.
	if (v.BookingMode == "dynamic" && len(v.Tables) > 0) || (v.BookingMode == "fixed" && len(v.Sections) > 0) {
		return false
	}
	seen := map[string]bool{}
	for _, t := range v.Tables {
		if !validBuffetSection(t.Section) || !validBuffetSide(t.Section, t.Side) || !validTableSeats(t.Seats) || strings.TrimSpace(t.ID) == "" || len(t.ID) > 20 || strings.Contains(t.ID, ":") || t.SeatPrice < 0 || t.SeatPrice > 100000000 || t.MaxExtraSeats < 0 || t.MaxExtraSeats > 10 || (t.MaxExtraSeats > 0 && t.SeatPrice <= 0) || seen[t.ID] || (t.Deck != "upper" && t.Deck != "lower") || t.Seats < 1 || t.Seats > 20 || t.Price < 1 || t.Price > 100000000 || t.X < 0 || t.X > 1000 || t.Y < 0 || t.Y > 580 {
			return false
		}
		if v.Status == "published" && (t.X < minTableX(t.Section) || t.X > 800 || t.Y < 110 || t.Y > 470) {
			return false
		}
		seen[t.ID] = true
	}
	if len(v.Extras) > 50 || !validConcert(v.Concert) {
		return false
	}
	seen = map[string]bool{}
	for _, e := range v.Extras {
		if e.ID == "" || len(e.ID) > 40 || seen[e.ID] || strings.TrimSpace(e.Name) == "" || utf8.RuneCountInString(e.Name) > 200 || utf8.RuneCountInString(e.Description) > 1000 || len(e.Image) > 500 || e.Price < 0 || e.Price > 100000000 || e.Stock < 0 || e.Stock > 10000 || !categoryID.MatchString(e.Category) {
			return false
		}
		if e.Image != "" && ((!strings.HasPrefix(e.Image, "/images/") && !strings.HasPrefix(e.Image, "/api/v1/cruise-images/")) || strings.Contains(e.Image, "..")) {
			return false
		}
		if v.Status == "published" && e.Enabled && e.Price < 1 {
			return false
		}
		seen[e.ID] = true
	}
	if v.Status == "published" {
		return v.Verified && v.Departure != nil && v.Departure.After(now) && v.Boarding != nil && !v.Boarding.After(*v.Departure) && strings.TrimSpace(v.Pier) != "" && (len(v.Tables) > 0 || v.BookingMode == "dynamic")
	}
	return true
}
func (s *Service) SaveSailing(ctx context.Context, v Sailing, actor string) (Sailing, error) {
	if v.BookingMode == "" {
		v.BookingMode = "fixed"
	}
	if v.Sections == nil {
		v.Sections = []DynamicSection{}
	}
	if !validateSailing(v, time.Now()) {
		return v, ErrInvalidSailing
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return v, err
	}
	defer tx.Rollback(ctx)
	if v.Extras == nil {
		v.Extras = []CruiseExtra{}
	}
	if len(v.Extras) > 0 {
		known, catErr := s.categoryIDs(ctx)
		if catErr != nil {
			return v, catErr
		}
		for _, e := range v.Extras {
			if !known[e.Category] {
				return v, ErrInvalidSailing
			}
		}
	}
	extraJSON, _ := json.Marshal(v.Extras)
	if v.Concert.Artists == nil {
		v.Concert.Artists = []string{}
	}
	concertJSON, _ := json.Marshal(v.Concert)
	var vessel string
	if err = tx.QueryRow(ctx, `SELECT id FROM vessels WHERE id=$1 AND active FOR SHARE`, v.VesselID).Scan(&vessel); err != nil {
		return v, err
	}
	if v.ID == "" {
		v.ID = Token()[:24]
		v.Revision = 1
		_, err = tx.Exec(ctx, `INSERT INTO sailings(id,vessel_id,title,departure_at,boarding_at,pier,status,verified,extras,concert,booking_mode) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, v.ID, v.VesselID, v.Title, v.Departure, v.Boarding, v.Pier, v.Status, v.Verified, extraJSON, concertJSON, v.BookingMode)
	} else {
		var revision int
		err = tx.QueryRow(ctx, `SELECT revision FROM sailings WHERE id=$1 FOR UPDATE`, v.ID).Scan(&revision)
		if err != nil {
			return v, err
		}
		if revision != v.Revision {
			return v, ErrConflict
		}
		var count int
		err = tx.QueryRow(ctx, `SELECT count(*) FROM cruise_reservations WHERE sailing_id=$1`, v.ID).Scan(&count)
		if err != nil {
			return v, err
		}
		if count > 0 {
			return v, ErrConflict
		} // Never rewrite a customer's booking terms.
		v.Revision++
		_, err = tx.Exec(ctx, `UPDATE sailings SET vessel_id=$2,title=$3,departure_at=$4,boarding_at=$5,pier=$6,status=$7,revision=$8,verified=$9,extras=$10,concert=$11,booking_mode=$12 WHERE id=$1`, v.ID, v.VesselID, v.Title, v.Departure, v.Boarding, v.Pier, v.Status, v.Revision, v.Verified, extraJSON, concertJSON, v.BookingMode)
	}
	if err != nil {
		return v, err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM sailing_tables WHERE sailing_id=$1`, v.ID); err != nil {
		return v, err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM sailing_sections WHERE sailing_id=$1`, v.ID); err != nil {
		return v, err
	}
	for _, c := range v.Sections {
		if _, err = tx.Exec(ctx, `INSERT INTO sailing_sections(sailing_id,id,name_th,name_en,deck,side,view,capacity,table_step,max_party,seat_price,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, v.ID, c.ID, strings.TrimSpace(c.NameTH), strings.TrimSpace(c.NameEN), c.Deck, c.Side, c.View, c.Capacity, c.TableStep, c.MaxParty, c.SeatPrice, c.SortOrder); err != nil {
			return v, err
		}
	}
	for _, t := range v.Tables {
		if _, err = tx.Exec(ctx, `INSERT INTO sailing_tables(sailing_id,id,deck,seats,price,x,y,seat_price,max_extra_seats,section,side) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, v.ID, t.ID, t.Deck, t.Seats, t.Price, t.X, t.Y, t.SeatPrice, t.MaxExtraSeats, t.Section, buffetSide(t.Section)); err != nil {
			return v, err
		}
	}
	if _, err = tx.Exec(ctx, `INSERT INTO cruise_admin_audit(actor_id,sailing_id,action) VALUES($1,$2,$3)`, actor, v.ID, "save:"+v.Status); err != nil {
		return v, err
	}
	return v, tx.Commit(ctx)
}

type ReserveCruiseInput struct {
	SeatIDs       []string       `json:"seat_ids" binding:"max=200,dive,max=24"`
	SailingID     string         `json:"sailing_id" binding:"required,max=24"`
	Tables        []string       `json:"table_ids" binding:"max=30,dive,max=20"`
	ExtraSeats    map[string]int `json:"extra_seats" binding:"max=30"`
	CombineTables bool           `json:"combine_tables"`
	// SectionID and ExpectedTable book a dynamic sailing: the server places the party in the
	// section and refuses if the table it would get is not the one the customer confirmed.
	SectionID     string                 `json:"section_id" binding:"max=6"`
	ExpectedTable string                 `json:"expected_table" binding:"max=12"`
	Guests        int                    `json:"guest_count" binding:"required,min=1,max=200"`
	ExpectedTotal int                    `json:"expected_total" binding:"required,min=1"`
	Extras        []CruiseExtraSelection `json:"extras" binding:"max=50,dive"`
	Notes         string                 `json:"notes" binding:"max=1000"`
	Requests      []string               `json:"requests" binding:"max=6,dive,max=40"`
	CustomerName  string                 `json:"customer_name" binding:"max=200"`
	CustomerPhone string                 `json:"customer_phone" binding:"max=50"`
	// Adults and Children say who is travelling and must add up to Guests, with at least one
	// adult. Both left at 0 (older clients) means every guest is an adult.
	Adults   int `json:"adults" binding:"min=0,max=200"`
	Children int `json:"children" binding:"min=0,max=200"`
}
type CruiseExtraSelection struct {
	ID       string `json:"id" binding:"required,max=40"`
	Quantity int    `json:"quantity" binding:"required,min=1,max=10"`
}

func (s *Service) ReserveCruise(ctx context.Context, in ReserveCruiseInput, user, key string) (CruiseReservation, error) {
	return s.reserveCruise(ctx, in, user, key, "")
}

func (s *Service) reserveCruise(ctx context.Context, in ReserveCruiseInput, user, key, actor string) (CruiseReservation, error) {
	var out CruiseReservation
	dynamicMode := in.SectionID != ""
	if dynamicMode {
		// The server chooses the table and seats; the customer only confirms the table.
		if len(in.SeatIDs) > 0 || len(in.Tables) > 0 || len(in.ExtraSeats) > 0 || in.CombineTables || in.ExpectedTable == "" || in.Guests > 20 {
			return out, ErrConflict
		}
	} else if in.ExpectedTable != "" {
		return out, ErrConflict
	}
	if len(in.SeatIDs) > 0 {
		if len(in.Tables) != 0 || len(in.SeatIDs) != in.Guests || len(in.SeatIDs) > 200 {
			return out, ErrConflict
		}
		sort.Strings(in.SeatIDs)
		seen := map[string]bool{}
		for i, id := range in.SeatIDs {
			parts := strings.Split(id, ":")
			if len(parts) != 2 || len(parts[0]) == 0 || len(parts[0]) > 20 || (i > 0 && in.SeatIDs[i-1] == id) {
				return out, ErrConflict
			}
			n, e := strconv.Atoi(parts[1])
			if e != nil || n < 1 || n > 20 || strconv.Itoa(n) != parts[1] {
				return out, ErrConflict
			}
			if !seen[parts[0]] {
				in.Tables = append(in.Tables, parts[0])
				seen[parts[0]] = true
			}
		}
	} else {
		in.SeatIDs = []string{}
	}
	// Extra chairs only make sense on whole tables.
	for table, n := range in.ExtraSeats {
		if n < 0 || n > 10 || (n > 0 && len(in.SeatIDs) > 0) {
			return out, ErrConflict
		}
		if n == 0 {
			delete(in.ExtraSeats, table)
		}
	}
	if in.ExtraSeats == nil {
		in.ExtraSeats = map[string]int{}
	}
	// Combining only applies to two or more whole tables.
	if in.CombineTables && (len(in.SeatIDs) > 0 || len(in.Tables) < 2) {
		return out, ErrConflict
	}
	if len(key) < 16 || len(key) > 100 || (len(in.Tables) < 1 && !dynamicMode) || len(in.Tables) > 30 || in.Guests < 1 || in.Guests > 200 {
		return out, ErrConflict
	}
	if in.Adults == 0 && in.Children == 0 {
		in.Adults = in.Guests
	}
	if in.Adults < 1 || in.Children < 0 || in.Adults+in.Children != in.Guests {
		return out, ErrConflict
	}
	sort.Strings(in.Tables)
	if len(in.Notes) > 1000 || len(in.CustomerName) > 200 || len(in.CustomerPhone) > 50 || len(in.Extras) > 50 || len(in.Requests) > 6 {
		return out, ErrConflict
	}
	sort.Slice(in.Extras, func(i, j int) bool { return in.Extras[i].ID < in.Extras[j].ID })
	sort.Strings(in.Requests)
	for i, e := range in.Extras {
		if e.Quantity < 1 || e.Quantity > 10 || len(e.ID) > 40 || e.ID == "" || (i > 0 && in.Extras[i-1].ID == e.ID) {
			return out, ErrConflict
		}
	}
	allowedRequests := map[string]bool{"cake": true, "celebration": true, "decoration": true, "request": true}
	for i, r := range in.Requests {
		if !allowedRequests[r] || (i > 0 && in.Requests[i-1] == r) {
			return out, ErrConflict
		}
	}
	for i, id := range in.Tables {
		if id == "" || (i > 0 && in.Tables[i-1] == id) {
			return out, ErrConflict
		}
	}
	raw, _ := json.Marshal(in)
	fingerprint := Hash(string(raw) + actor)
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	// Serialize this customer's hold budget even across different request keys.
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, "cruise-holds:"+user); err != nil {
		return out, err
	}
	var oldID, oldHash string
	err = tx.QueryRow(ctx, `SELECT id,request_hash FROM cruise_reservations WHERE user_id=$1 AND request_key=$2`, user, key).Scan(&oldID, &oldHash)
	if err == nil {
		if oldHash != fingerprint {
			return out, ErrConflict
		}
		_ = tx.Rollback(ctx)
		return s.CruiseReservation(ctx, oldID, user)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}
	var dep time.Time
	var extraJSON, terms []byte
	var bookingMode string
	err = tx.QueryRow(ctx, `SELECT s.departure_at,s.extras,s.booking_mode,jsonb_build_object('title',s.title,'departure_at',s.departure_at,'boarding_at',s.boarding_at,'pier',s.pier,'vessel',v.name) FROM sailings s JOIN vessels v ON v.id=s.vessel_id WHERE s.id=$1 AND s.status='published' AND s.verified AND s.departure_at>now() AND v.active FOR UPDATE OF s`, in.SailingID).Scan(&dep, &extraJSON, &bookingMode, &terms)
	if err != nil {
		return out, err
	}
	var active, recent int
	if err = tx.QueryRow(ctx, `SELECT count(*) FILTER (WHERE status='held' AND expires_at>now()), count(*) FILTER (WHERE created_at>now()-interval '15 minutes') FROM cruise_reservations WHERE user_id=$1`, user).Scan(&active, &recent); err != nil {
		return out, err
	}
	// Allow corrections, but not indefinitely renewed unpaid inventory locks.
	if active > 0 || recent >= 3 {
		return out, ErrConflict
	}
	if dynamicMode != (bookingMode == "dynamic") {
		return out, ErrConflict // fixed sailings cannot be booked by section, and dynamic ones only by section
	}
	seats, total, count, extrasUsed := 0, 0, 0, 0
	minSeats := 201
	decks := map[string]bool{}
	var placement *DynamicPlacement
	var rows pgx.Rows
	if dynamicMode {
		p, seatIDs, allocErr := allocateDynamic(ctx, tx, in.SailingID, in.SectionID, in.Guests)
		if allocErr != nil {
			return out, allocErr
		}
		if p.Table != in.ExpectedTable {
			return out, ErrConflict // the confirmed table was taken or the layout changed; ask again
		}
		placement = &p
		in.Tables, in.SeatIDs = []string{p.Table}, seatIDs
		total = p.SeatPrice * in.Guests
		seats, count, minSeats = in.Guests, 1, in.Guests
	} else {
		rows, err = tx.Query(ctx, `SELECT id,seats,price,seat_price,max_extra_seats,deck FROM sailing_tables WHERE sailing_id=$1 AND id=ANY($2) ORDER BY id`, in.SailingID, in.Tables)
		if err != nil {
			return out, err
		}
	}
	for rows != nil && rows.Next() {
		var id string
		var n, p, seatPrice, maxExtra int
		var deck string
		if err = rows.Scan(&id, &n, &p, &seatPrice, &maxExtra, &deck); err != nil {
			rows.Close()
			return out, err
		}
		decks[deck] = true
		extra := in.ExtraSeats[id]
		if extra > 0 && (seatPrice <= 0 || extra > maxExtra) {
			rows.Close()
			return out, ErrConflict
		}
		seats += n + extra
		if n+extra < minSeats {
			minSeats = n + extra
		}
		extrasUsed += extra
		if len(in.SeatIDs) > 0 {
			if seatPrice <= 0 {
				rows.Close()
				return out, ErrConflict
			}
			for _, seatID := range in.SeatIDs {
				if strings.HasPrefix(seatID, id+":") {
					ordinal, _ := strconv.Atoi(strings.TrimPrefix(seatID, id+":"))
					if ordinal > n {
						rows.Close()
						return out, ErrConflict
					}
					total += seatPrice
				}
			}
		} else {
			total += p + extra*seatPrice
		}
		count++
	}
	if rows != nil {
		err = rows.Err()
		rows.Close()
		if err != nil {
			return out, err
		}
	}
	if in.CombineTables && len(decks) > 1 {
		return out, ErrConflict // tables on different decks cannot be set up together
	}
	if extrasUsed != sumExtra(in.ExtraSeats) {
		return out, ErrConflict // an extra-seat entry names a table that is not in the booking
	}
	if count != len(in.Tables) || seats < in.Guests || (len(in.SeatIDs) == 0 && seats-minSeats >= in.Guests) {
		return out, ErrConflict
	}
	tableTotal := total
	var catalogue []CruiseExtra
	if err = json.Unmarshal(extraJSON, &catalogue); err != nil {
		return out, err
	}
	products := map[string]CruiseExtra{}
	for _, p := range catalogue {
		products[p.ID] = p
	}
	lines := []CruiseLineItem{}
	for _, selection := range in.Extras {
		p, ok := products[selection.ID]
		if !ok || !p.Enabled || p.Price < 1 {
			return out, ErrConflict
		}
		var used int
		if err = tx.QueryRow(ctx, `SELECT COALESCE(sum(i.quantity),0) FROM cruise_reservation_items i JOIN cruise_reservations r ON r.id=i.reservation_id WHERE r.sailing_id=$1 AND i.extra_id=$2 AND (r.status='confirmed' OR (r.status='held' AND r.expires_at>now()))`, in.SailingID, p.ID).Scan(&used); err != nil {
			return out, err
		}
		if p.Stock-used < selection.Quantity {
			return out, ErrConflict
		}
		total += selection.Quantity * p.Price
		lines = append(lines, CruiseLineItem{ID: p.ID, Name: p.Name, Category: p.Category, Quantity: selection.Quantity, UnitPrice: p.Price})
	}
	if total > 2000000000 || total != in.ExpectedTotal {
		return out, ErrConflict
	}
	var occupied bool
	err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM cruise_reservations WHERE sailing_id=$1 AND table_ids && $2 AND (cardinality($3::text[])=0 OR cardinality(seat_ids)=0 OR seat_ids && $3) AND (status='confirmed' OR (status='held' AND expires_at>now())))`, in.SailingID, in.Tables, in.SeatIDs).Scan(&occupied)
	if err != nil {
		return out, err
	}
	if occupied {
		return out, ErrConflict
	}
	extraSeatJSON, _ := json.Marshal(in.ExtraSeats)
	placementJSON, err := marshalPlacement(placement)
	if err != nil {
		return out, err
	}
	id := Token()[:24]
	if in.Requests == nil {
		in.Requests = []string{}
	}
	_, err = tx.Exec(ctx, `INSERT INTO cruise_reservations(id,user_id,sailing_id,request_key,request_hash,table_ids,guest_count,total,expires_at,table_total,extras_total,notes,requests,customer_name,customer_phone,terms,seat_ids,extra_seats,combine_tables,dynamic,adults,children) VALUES($1,$2,$3,$4,$5,$6,$7,$8,LEAST(now()+interval '15 minutes',$9),$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`, id, user, in.SailingID, key, fingerprint, in.Tables, in.Guests, total, dep, tableTotal, total-tableTotal, in.Notes, in.Requests, in.CustomerName, in.CustomerPhone, terms, in.SeatIDs, extraSeatJSON, in.CombineTables, placementJSON, in.Adults, in.Children)
	if err != nil {
		return out, err
	}
	if actor != "" {
		if _, err = tx.Exec(ctx, `UPDATE cruise_reservations SET sales_user_id=$1 WHERE id=$2`, actor, id); err != nil {
			return out, err
		}
	}
	for _, line := range lines {
		if _, err = tx.Exec(ctx, `INSERT INTO cruise_reservation_items(reservation_id,extra_id,name,category,quantity,unit_price) VALUES($1,$2,$3,$4,$5,$6)`, id, line.ID, line.Name, line.Category, line.Quantity, line.UnitPrice); err != nil {
			return out, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return out, err
	}
	return s.CruiseReservation(ctx, id, user)
}

const reservationColumns = `r.id,r.sailing_id,s.title,v.name,s.departure_at,s.pier,r.table_ids,r.guest_count,r.total,CASE WHEN r.status='held' AND r.expires_at<=now() THEN 'expired' ELSE r.status END,r.expires_at,r.table_total,r.extras_total,r.notes,r.requests,r.customer_name,r.customer_phone,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i.extra_id,'name',i.name,'category',i.category,'quantity',i.quantity,'unit_price',i.unit_price) ORDER BY i.extra_id) FROM cruise_reservation_items i WHERE i.reservation_id=r.id),'[]'::jsonb),r.seat_ids,r.extra_seats,r.combine_tables,r.dynamic,r.adults,r.children`

func scanReservation(row pgx.Row, extra ...any) (r CruiseReservation, err error) {
	var items, extraSeats, placement []byte
	fields := []any{&r.ID, &r.SailingID, &r.Title, &r.Vessel, &r.Departure, &r.Pier, &r.TableIDs, &r.Guests, &r.Total, &r.Status, &r.Expires, &r.TableTotal, &r.ExtrasTotal, &r.Notes, &r.Requests, &r.CustomerName, &r.CustomerPhone, &items, &r.SeatIDs, &extraSeats, &r.CombineTables, &placement, &r.Adults, &r.Children}
	err = row.Scan(append(fields, extra...)...)
	if err == nil {
		err = json.Unmarshal(items, &r.Items)
	}
	if err == nil && len(placement) > 0 {
		r.Dynamic = &DynamicPlacement{}
		err = json.Unmarshal(placement, r.Dynamic)
	}
	if err == nil {
		r.ExtraSeats = map[string]int{}
		err = json.Unmarshal(extraSeats, &r.ExtraSeats)
	}
	return
}
func (s *Service) CruiseReservation(ctx context.Context, id, user string) (CruiseReservation, error) {
	return scanReservation(s.DB.QueryRow(ctx, `SELECT `+reservationColumns+` FROM cruise_reservations r JOIN sailings s ON s.id=r.sailing_id JOIN vessels v ON v.id=s.vessel_id WHERE r.id=$1 AND r.user_id=$2`, id, user))
}
func (s *Service) CruiseReservations(ctx context.Context, user string) ([]CruiseReservation, error) {
	rows, err := s.DB.Query(ctx, `SELECT `+reservationColumns+` FROM cruise_reservations r JOIN sailings s ON s.id=r.sailing_id JOIN vessels v ON v.id=s.vessel_id WHERE r.user_id=$1 ORDER BY r.created_at DESC LIMIT 100`, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CruiseReservation{}
	for rows.Next() {
		r, e := scanReservation(rows)
		if e != nil {
			return nil, e
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
func (s *Service) CancelCruiseReservation(ctx context.Context, id, user string) error {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var locked string
	if err = tx.QueryRow(ctx, `SELECT id FROM cruise_reservations WHERE id=$1 AND user_id=$2 FOR UPDATE`, id, user).Scan(&locked); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrConflict
		}
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE cruise_reservations SET status='cancelled' WHERE id=$1 AND user_id=$2 AND status='held' AND NOT EXISTS(SELECT 1 FROM omise_checkouts o WHERE o.reservation_id=cruise_reservations.id)`, id, user)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return ErrConflict
	}
	return tx.Commit(ctx)
}

func sumExtra(m map[string]int) int {
	total := 0
	for _, n := range m {
		total += n
	}
	return total
}
