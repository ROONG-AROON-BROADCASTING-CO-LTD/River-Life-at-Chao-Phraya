package service

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var ErrInvalidCategory = errors.New("กรุณาตรวจสอบชื่อหมวดหมู่ภาษาไทยและอังกฤษ (ไม่เกิน 60 ตัวอักษร)")
var ErrDuplicateCategory = errors.New("มีหมวดหมู่ชื่อนี้อยู่แล้ว")
var ErrProtectedCategory = errors.New("หมวดหมู่เริ่มต้น (อาหาร ไวน์) ซ่อนไม่ได้")

var categoryID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,39}$`)

// Ids the customer page already uses for its own tiles.
var reservedCategoryIDs = map[string]bool{"all": true, "cake": true, "celebration": true, "decoration": true, "request": true}

type MenuCategory struct {
	ID        string    `json:"id"`
	NameTH    string    `json:"name_th"`
	NameEN    string    `json:"name_en"`
	SortOrder int       `json:"sort_order"`
	Builtin   bool      `json:"builtin"`
	Archived  bool      `json:"archived"`
	Items     int       `json:"items"`
	UpdatedAt time.Time `json:"updated_at"`
}

// slugify makes a url-safe id from the English name; callers add a suffix on clash.
func slugify(name string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(name) {
		switch {
		case r < unicode.MaxASCII && (unicode.IsLetter(r) || unicode.IsDigit(r)):
			b.WriteRune(r)
			dash = false
		case !dash && b.Len() > 0:
			b.WriteByte('-')
			dash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if len(out) > 32 {
		out = strings.Trim(out[:32], "-")
	}
	return out
}

// ListMenuCategories returns categories in display order. Item counts are the
// active library entries in each category.
func (s *Service) ListMenuCategories(ctx context.Context, includeArchived bool) ([]MenuCategory, error) {
	rows, err := s.DB.Query(ctx, `SELECT c.id,c.name_th,c.name_en,c.sort_order,c.builtin,c.archived,
		(SELECT count(*) FROM menu_items i WHERE i.category=c.id AND NOT i.archived),c.updated_at
		FROM menu_categories c WHERE $1 OR NOT c.archived ORDER BY c.archived,c.sort_order,lower(c.name_en) LIMIT 200`, includeArchived)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MenuCategory{}
	for rows.Next() {
		var c MenuCategory
		if err = rows.Scan(&c.ID, &c.NameTH, &c.NameEN, &c.SortOrder, &c.Builtin, &c.Archived, &c.Items, &c.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// categoryIDs is every known category id, archived ones included, because a sailing
// that already uses an archived category must stay editable.
func (s *Service) categoryIDs(ctx context.Context) (map[string]bool, error) {
	rows, err := s.DB.Query(ctx, `SELECT id FROM menu_categories`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

func (s *Service) categoryActive(ctx context.Context, id string) (bool, error) {
	var archived bool
	err := s.DB.QueryRow(ctx, `SELECT archived FROM menu_categories WHERE id=$1`, id).Scan(&archived)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return !archived, err
}

// SaveMenuCategory creates a category (empty id) or renames one. The id is made
// from the English name once and never changes, so stored data keeps matching.
func (s *Service) SaveMenuCategory(ctx context.Context, c MenuCategory, actor string) (MenuCategory, error) {
	c.NameTH, c.NameEN = strings.TrimSpace(c.NameTH), strings.TrimSpace(c.NameEN)
	if c.NameTH == "" || c.NameEN == "" || len([]rune(c.NameTH)) > 60 || len([]rune(c.NameEN)) > 60 || c.SortOrder < 0 || c.SortOrder > 10000 {
		return c, ErrInvalidCategory
	}
	if c.SortOrder == 0 {
		c.SortOrder = 100
	}
	var err error
	if c.ID == "" {
		base := slugify(c.NameEN)
		if base == "" {
			base = "category"
		}
		for attempt := 0; attempt < 5; attempt++ {
			c.ID = base
			if attempt > 0 || reservedCategoryIDs[base] {
				c.ID = base + "-" + strings.ToLower(Token()[:6])
			}
			if !categoryID.MatchString(c.ID) || reservedCategoryIDs[c.ID] {
				continue
			}
			_, err = s.DB.Exec(ctx, `INSERT INTO menu_categories(id,name_th,name_en,sort_order,created_by) VALUES($1,$2,$3,$4,$5)`, c.ID, c.NameTH, c.NameEN, c.SortOrder, actor)
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "menu_categories_pkey" {
				continue // id taken, retry with a suffix
			}
			break
		}
	} else {
		var tag pgconn.CommandTag
		tag, err = s.DB.Exec(ctx, `UPDATE menu_categories SET name_th=$2,name_en=$3,sort_order=$4,updated_at=now() WHERE id=$1`, c.ID, c.NameTH, c.NameEN, c.SortOrder)
		if err == nil && tag.RowsAffected() == 0 {
			err = pgx.ErrNoRows
		}
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return c, ErrDuplicateCategory
	}
	if err != nil {
		return c, err
	}
	err = s.DB.QueryRow(ctx, `SELECT id,name_th,name_en,sort_order,builtin,archived,
		(SELECT count(*) FROM menu_items i WHERE i.category=menu_categories.id AND NOT i.archived),updated_at FROM menu_categories WHERE id=$1`, c.ID).
		Scan(&c.ID, &c.NameTH, &c.NameEN, &c.SortOrder, &c.Builtin, &c.Archived, &c.Items, &c.UpdatedAt)
	return c, err
}

// ArchiveMenuCategory hides a category from pickers. Built-in food and wine stay.
func (s *Service) ArchiveMenuCategory(ctx context.Context, id string, archived bool) error {
	var builtin bool
	if err := s.DB.QueryRow(ctx, `SELECT builtin FROM menu_categories WHERE id=$1`, id).Scan(&builtin); err != nil {
		return err
	}
	if builtin && archived {
		return ErrProtectedCategory
	}
	_, err := s.DB.Exec(ctx, `UPDATE menu_categories SET archived=$2,updated_at=now() WHERE id=$1`, id, archived)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return ErrDuplicateCategory
	}
	return err
}
