package service

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var ErrInvalidTemplate = errors.New("กรุณาตรวจสอบชื่อเทมเพลต (ไม่เกิน 80 ตัวอักษร) และผังโต๊ะ (1–150 โต๊ะ รหัสไม่ซ้ำ อยู่ในขอบเขตผัง)")
var ErrDuplicateTemplate = errors.New("มีเทมเพลตชื่อนี้อยู่แล้ว")
var ErrTemplateNotFound = errors.New("ไม่พบเทมเพลต")

// TableLayoutTemplate is a named, reusable set of tables for a sailing.
type TableLayoutTemplate struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	Tables    []SailingTable `json:"tables"`
	UpdatedAt time.Time      `json:"updated_at"`
}

// validTemplateTables applies the published-sailing limits, so a loaded template can
// always be saved on any sailing.
func validTemplateTables(tables []SailingTable) bool {
	if len(tables) < 1 || len(tables) > 150 {
		return false
	}
	seen := map[string]bool{}
	for _, t := range tables {
		if !validBuffetSection(t.Section) || !validBuffetSide(t.Section, t.Side) || !validTableSeats(t.Seats) || strings.TrimSpace(t.ID) == "" || len(t.ID) > 20 || strings.Contains(t.ID, ":") || seen[t.ID] ||
			(t.Deck != "upper" && t.Deck != "lower") || t.Seats < 1 || t.Seats > 20 || t.Price < 1 || t.Price > 100000000 ||
			t.SeatPrice < 0 || t.SeatPrice > 100000000 || t.MaxExtraSeats < 0 || t.MaxExtraSeats > 10 || (t.MaxExtraSeats > 0 && t.SeatPrice <= 0) ||
			t.X < minTableX(t.Section) || t.X > 800 || t.Y < 110 || t.Y > 470 {
			return false
		}
		seen[t.ID] = true
	}
	return true
}

// stored keeps only layout fields; availability is per sailing and never saved.
func storedTables(tables []SailingTable) []SailingTable {
	out := make([]SailingTable, len(tables))
	for i, t := range tables {
		out[i] = SailingTable{Section: t.Section, Side: buffetSide(t.Section), ID: t.ID, Deck: t.Deck, Seats: t.Seats, Price: t.Price, SeatPrice: t.SeatPrice, MaxExtraSeats: t.MaxExtraSeats, X: t.X, Y: t.Y}
	}
	return out
}

func (s *Service) ListTableTemplates(ctx context.Context) ([]TableLayoutTemplate, error) {
	rows, err := s.DB.Query(ctx, `SELECT id,name,tables,updated_at FROM table_layout_templates ORDER BY lower(name) LIMIT 200`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TableLayoutTemplate{}
	for rows.Next() {
		var t TableLayoutTemplate
		var raw []byte
		if err = rows.Scan(&t.ID, &t.Name, &raw, &t.UpdatedAt); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &t.Tables); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// SaveTableTemplate creates a template, or replaces the one with the given id.
func (s *Service) SaveTableTemplate(ctx context.Context, in TableLayoutTemplate, actor string) (TableLayoutTemplate, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 80 || !validTemplateTables(in.Tables) {
		return in, ErrInvalidTemplate
	}
	in.Tables = storedTables(in.Tables)
	raw, err := json.Marshal(in.Tables)
	if err != nil {
		return in, err
	}
	if in.ID == "" {
		in.ID = "tpl-" + strings.ToLower(Token()[:12])
		_, err = s.DB.Exec(ctx, `INSERT INTO table_layout_templates(id,name,tables,created_by) VALUES($1,$2,$3,$4)`, in.ID, in.Name, raw, actor)
	} else {
		var tag pgconn.CommandTag
		tag, err = s.DB.Exec(ctx, `UPDATE table_layout_templates SET name=$2,tables=$3,updated_at=now() WHERE id=$1`, in.ID, in.Name, raw)
		if err == nil && tag.RowsAffected() == 0 {
			return in, ErrTemplateNotFound
		}
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return in, ErrDuplicateTemplate
	}
	if err != nil {
		return in, err
	}
	err = s.DB.QueryRow(ctx, `SELECT updated_at FROM table_layout_templates WHERE id=$1`, in.ID).Scan(&in.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return in, ErrTemplateNotFound
	}
	return in, err
}

func (s *Service) DeleteTableTemplate(ctx context.Context, id string) error {
	tag, err := s.DB.Exec(ctx, `DELETE FROM table_layout_templates WHERE id=$1`, id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrTemplateNotFound
	}
	return err
}
