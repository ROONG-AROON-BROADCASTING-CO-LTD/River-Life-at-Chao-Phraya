package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var ErrInvalidMenuItem = errors.New("กรุณาตรวจสอบชื่อ หมวดหมู่ ราคา และรูปของรายการเมนู")
var ErrDuplicateMenuItem = errors.New("มีรายการนี้ในคลังเมนูแล้ว (ชื่อและหมวดหมู่เดียวกัน)")

const (
	MaxCruiseImageBytes = 5 << 20
	cruiseImagePrefix   = "/api/v1/cruise-images/"
)

var cruiseImageExt = map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
var cruiseImageContentType = map[string]string{".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
var legacyImageName = regexp.MustCompile(`^([a-f0-9]{64})(\.jpg|\.png|\.webp)$`)

type CruiseImage struct {
	ID           string    `json:"id"`
	URL          string    `json:"url"`
	OriginalName string    `json:"original_name"`
	Size         int       `json:"size"`
	CreatedAt    time.Time `json:"created_at"`
}

func cruiseImageURL(id, contentType string) string {
	return cruiseImagePrefix + id + cruiseImageExt[contentType]
}

// StoreCruiseImage saves an already validated image. The id is the SHA-256 of the
// bytes, so uploading the same picture again returns the existing entry.
func (s *Service) StoreCruiseImage(ctx context.Context, data []byte, contentType, originalName, actor string) (CruiseImage, bool, error) {
	if len(data) == 0 || len(data) > MaxCruiseImageBytes || cruiseImageExt[contentType] == "" {
		return CruiseImage{}, false, ErrInvalidMenuItem
	}
	sum := sha256.Sum256(data)
	id := hex.EncodeToString(sum[:])
	originalName = cleanName(originalName, 120)
	tag, err := s.DB.Exec(ctx, `INSERT INTO cruise_images(id,content_type,data,original_name,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`, id, contentType, data, originalName, actor)
	if err != nil {
		return CruiseImage{}, false, err
	}
	var out CruiseImage
	err = s.DB.QueryRow(ctx, `SELECT id,content_type,octet_length(data),original_name,created_at FROM cruise_images WHERE id=$1`, id).Scan(&out.ID, &contentType, &out.Size, &out.OriginalName, &out.CreatedAt)
	out.URL = cruiseImageURL(out.ID, contentType)
	return out, tag.RowsAffected() == 0, err
}

func cleanName(value string, max int) string {
	value = strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, filepath.Base(strings.ReplaceAll(value, "\\", "/")))
	if value == "." || value == "/" {
		return ""
	}
	if r := []rune(value); len(r) > max {
		value = string(r[:max])
	}
	return value
}

// CruiseImageData returns one stored image, or pgx.ErrNoRows.
func (s *Service) CruiseImageData(ctx context.Context, id string) (contentType string, data []byte, err error) {
	err = s.DB.QueryRow(ctx, `SELECT content_type,data FROM cruise_images WHERE id=$1`, id).Scan(&contentType, &data)
	return
}

func (s *Service) ListCruiseImages(ctx context.Context) ([]CruiseImage, error) {
	rows, err := s.DB.Query(ctx, `SELECT id,content_type,octet_length(data),original_name,created_at FROM cruise_images ORDER BY created_at DESC,id LIMIT 500`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CruiseImage{}
	for rows.Next() {
		var image CruiseImage
		var contentType string
		if err = rows.Scan(&image.ID, &contentType, &image.Size, &image.OriginalName, &image.CreatedAt); err != nil {
			return nil, err
		}
		image.URL = cruiseImageURL(image.ID, contentType)
		out = append(out, image)
	}
	return out, rows.Err()
}

// ImportLegacyCruiseImages copies images saved on disk by earlier versions into the
// database, keeping each file's name as its id. It is safe to run on every start.
func (s *Service) ImportLegacyCruiseImages(ctx context.Context, dir string) (int, error) {
	entries, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	imported := 0
	for _, entry := range entries {
		match := legacyImageName.FindStringSubmatch(entry.Name())
		if match == nil || entry.IsDir() {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil || len(data) == 0 || len(data) > MaxCruiseImageBytes {
			continue
		}
		tag, err := s.DB.Exec(ctx, `INSERT INTO cruise_images(id,content_type,data,original_name,created_by) VALUES($1,$2,$3,'','legacy-import') ON CONFLICT (id) DO NOTHING`, match[1], cruiseImageContentType[match[2]], data)
		if err != nil {
			return imported, err
		}
		imported += int(tag.RowsAffected())
	}
	return imported, nil
}

type MenuItem struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Description  string    `json:"description"`
	Category     string    `json:"category"`
	Image        string    `json:"image"`
	DefaultPrice int       `json:"default_price"`
	Archived     bool      `json:"archived"`
	UpdatedAt    time.Time `json:"updated_at"`
}

func validMenuImage(image string) bool {
	if image == "" {
		return true
	}
	return len(image) <= 500 && !strings.Contains(image, "..") && (strings.HasPrefix(image, "/images/") || strings.HasPrefix(image, cruiseImagePrefix))
}

func validMenuItem(m MenuItem) bool {
	return len(m.ID) <= 40 && len(strings.TrimSpace(m.Name)) >= 1 && len([]rune(m.Name)) <= 200 && len([]rune(m.Description)) <= 1000 &&
		categoryID.MatchString(m.Category) && m.DefaultPrice >= 0 && m.DefaultPrice <= 100000000 && validMenuImage(m.Image)
}

func (s *Service) ListMenuItems(ctx context.Context, includeArchived bool) ([]MenuItem, error) {
	rows, err := s.DB.Query(ctx, `SELECT id,name,description,category,image,default_price,archived,updated_at FROM menu_items WHERE $1 OR NOT archived ORDER BY archived,category,lower(name) LIMIT 1000`, includeArchived)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MenuItem{}
	for rows.Next() {
		var m MenuItem
		if err = rows.Scan(&m.ID, &m.Name, &m.Description, &m.Category, &m.Image, &m.DefaultPrice, &m.Archived, &m.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// SaveMenuItem creates an entry (empty id) or updates one. A second active entry
// with the same name and category is refused so the library does not fill with copies.
func (s *Service) SaveMenuItem(ctx context.Context, m MenuItem, actor string) (MenuItem, error) {
	m.Name = strings.TrimSpace(m.Name)
	if !validMenuItem(m) {
		return m, ErrInvalidMenuItem
	}
	if active, err := s.categoryActive(ctx, m.Category); err != nil {
		return m, err
	} else if !active {
		return m, ErrInvalidMenuItem
	}
	var err error
	if m.ID == "" {
		m.ID = Token()[:32]
		_, err = s.DB.Exec(ctx, `INSERT INTO menu_items(id,name,description,category,image,default_price,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)`, m.ID, m.Name, m.Description, m.Category, m.Image, m.DefaultPrice, actor)
	} else {
		var tag pgconn.CommandTag
		tag, err = s.DB.Exec(ctx, `UPDATE menu_items SET name=$2,description=$3,category=$4,image=$5,default_price=$6,updated_at=now() WHERE id=$1`, m.ID, m.Name, m.Description, m.Category, m.Image, m.DefaultPrice)
		if err == nil && tag.RowsAffected() == 0 {
			err = pgx.ErrNoRows
		}
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return m, ErrDuplicateMenuItem
	}
	if err != nil {
		return m, err
	}
	err = s.DB.QueryRow(ctx, `SELECT id,name,description,category,image,default_price,archived,updated_at FROM menu_items WHERE id=$1`, m.ID).Scan(&m.ID, &m.Name, &m.Description, &m.Category, &m.Image, &m.DefaultPrice, &m.Archived, &m.UpdatedAt)
	return m, err
}

// ArchiveMenuItem hides an entry from the picker. Nothing is deleted, so sailings
// that copied it are unaffected, and it can be restored.
func (s *Service) ArchiveMenuItem(ctx context.Context, id string, archived bool) error {
	tag, err := s.DB.Exec(ctx, `UPDATE menu_items SET archived=$2,updated_at=now() WHERE id=$1`, id, archived)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return ErrDuplicateMenuItem
	}
	if err == nil && tag.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}

// MenuImportResult says what ImportMenuItemsFromSailings did with the extras it found.
type MenuImportResult struct {
	Added    int `json:"added"`
	Existing int `json:"existing"`
	Skipped  int `json:"skipped"`
}

// ImportMenuItemsFromSailings copies every extra already on a sailing into the
// library, newest sailing first so its price becomes the default. Entries whose
// name and category are already in the library are left alone, and extras that
// the library would refuse (for example in a hidden category) are counted as
// skipped. Sailings themselves are never changed.
func (s *Service) ImportMenuItemsFromSailings(ctx context.Context, actor string) (MenuImportResult, error) {
	var result MenuImportResult
	rows, err := s.DB.Query(ctx, `SELECT extras FROM sailings WHERE jsonb_array_length(extras) > 0 ORDER BY created_at DESC LIMIT 500`)
	if err != nil {
		return result, err
	}
	var found []CruiseExtra
	for rows.Next() {
		var raw []byte
		if err = rows.Scan(&raw); err != nil {
			rows.Close()
			return result, err
		}
		var extras []CruiseExtra
		if json.Unmarshal(raw, &extras) == nil {
			found = append(found, extras...)
		}
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return result, err
	}
	seen := map[string]bool{}
	for _, e := range found {
		key := e.Category + "\x00" + strings.ToLower(strings.TrimSpace(e.Name))
		if seen[key] {
			continue
		}
		seen[key] = true
		_, err = s.SaveMenuItem(ctx, MenuItem{Name: e.Name, Description: e.Description, Category: e.Category, Image: e.Image, DefaultPrice: e.Price}, actor)
		switch {
		case err == nil:
			result.Added++
		case errors.Is(err, ErrDuplicateMenuItem):
			result.Existing++
		case errors.Is(err, ErrInvalidMenuItem):
			result.Skipped++
		default:
			return result, err
		}
	}
	return result, nil
}
