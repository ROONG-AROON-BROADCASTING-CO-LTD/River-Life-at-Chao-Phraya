package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var tinyPNG = []byte("\x89PNG\r\n\x1a\n-test-image-bytes-")

func TestCruiseImagesAreStoredOnceAndLegacyFilesImported(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	first, existed, err := s.StoreCruiseImage(ctx, tinyPNG, "image/png", `C:\fakepath\wine.png`, "")
	if err != nil || existed {
		t.Fatal("first upload", existed, err)
	}
	sum := sha256.Sum256(tinyPNG)
	if first.ID != hex.EncodeToString(sum[:]) || first.URL != "/api/v1/cruise-images/"+first.ID+".png" || first.OriginalName != "wine.png" {
		t.Fatalf("unexpected image %+v", first)
	}
	again, existed, err := s.StoreCruiseImage(ctx, tinyPNG, "image/png", "other-name.png", "")
	if err != nil || !existed || again.ID != first.ID {
		t.Fatal("the same bytes must return the stored image", existed, err)
	}
	if list, _ := s.ListCruiseImages(ctx); len(list) != 1 {
		t.Fatalf("duplicate stored: %d", len(list))
	}
	contentType, data, err := s.CruiseImageData(ctx, first.ID)
	if err != nil || contentType != "image/png" || !bytes.Equal(data, tinyPNG) {
		t.Fatal("image bytes changed", err)
	}
	if _, _, err = s.StoreCruiseImage(ctx, []byte("<svg/>"), "image/svg+xml", "x.svg", ""); err == nil {
		t.Fatal("non-image type accepted")
	}
	if _, _, err = s.StoreCruiseImage(ctx, make([]byte, MaxCruiseImageBytes+1), "image/png", "big.png", ""); err == nil {
		t.Fatal("oversized image accepted")
	}

	dir := t.TempDir()
	legacy := strings.Repeat("ab", 32)
	if err = os.WriteFile(filepath.Join(dir, legacy+".jpg"), []byte("\xff\xd8\xff-old"), 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("ignored"), 0o600)
	for i := 0; i < 2; i++ {
		n, err := s.ImportLegacyCruiseImages(ctx, dir)
		if err != nil || (i == 0 && n != 1) || (i == 1 && n != 0) {
			t.Fatalf("run %d imported %d: %v", i, n, err)
		}
	}
	if contentType, _, err = s.CruiseImageData(ctx, legacy); err != nil || contentType != "image/jpeg" {
		t.Fatal("legacy file keeps its url/id", err)
	}
	if n, err := s.ImportLegacyCruiseImages(ctx, filepath.Join(dir, "missing")); err != nil || n != 0 {
		t.Fatal("missing folder must be a no-op", err)
	}
}

func TestMenuLibraryReuseArchiveAndDuplicates(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	item := MenuItem{Name: "  Pad Thai  ", Category: "food", Description: "Prawns", DefaultPrice: 35000, Image: "/api/v1/cruise-images/" + strings.Repeat("a", 64) + ".png"}
	saved, err := s.SaveMenuItem(ctx, item, "")
	if err != nil || saved.ID == "" || saved.Name != "Pad Thai" {
		t.Fatal("create", saved, err)
	}
	if _, err = s.SaveMenuItem(ctx, MenuItem{Name: "pad thai", Category: "food"}, ""); !errors.Is(err, ErrDuplicateMenuItem) {
		t.Fatal("duplicate name in the same category must be refused", err)
	}
	if _, err = s.SaveMenuItem(ctx, MenuItem{Name: "Pad Thai", Category: "wine"}, ""); err != nil {
		t.Fatal("same name in another category is allowed", err)
	}
	saved.Description = "Prawns and tofu"
	saved.DefaultPrice = 39000
	updated, err := s.SaveMenuItem(ctx, saved, "")
	if err != nil || updated.Description != "Prawns and tofu" || updated.DefaultPrice != 39000 {
		t.Fatal("update", updated, err)
	}
	for _, bad := range []MenuItem{
		{Name: "", Category: "food"},
		{Name: "x", Category: "dessert"},
		{Name: "x", Category: "food", DefaultPrice: -1},
		{Name: "x", Category: "food", Image: "https://evil.example/a.png"},
		{Name: "x", Category: "food", Image: "/images/../secret.png"},
	} {
		if _, err = s.SaveMenuItem(ctx, bad, ""); !errors.Is(err, ErrInvalidMenuItem) {
			t.Fatalf("accepted %+v: %v", bad, err)
		}
	}
	if _, err = s.SaveMenuItem(ctx, MenuItem{ID: "missing", Name: "x", Category: "food"}, ""); err == nil {
		t.Fatal("updating an unknown id must fail")
	}
	if err = s.ArchiveMenuItem(ctx, saved.ID, true); err != nil {
		t.Fatal(err)
	}
	if list, _ := s.ListMenuItems(ctx, false); len(list) != 1 || list[0].Category != "wine" {
		t.Fatalf("archived entry still listed: %+v", list)
	}
	if list, _ := s.ListMenuItems(ctx, true); len(list) != 2 {
		t.Fatalf("archived entries hidden from the manager view: %+v", list)
	}
	// An archived name can be created again, and the old one cannot be restored over it.
	if _, err = s.SaveMenuItem(ctx, MenuItem{Name: "Pad Thai", Category: "food"}, ""); err != nil {
		t.Fatal("re-create after archive", err)
	}
	if err = s.ArchiveMenuItem(ctx, saved.ID, false); !errors.Is(err, ErrDuplicateMenuItem) {
		t.Fatal("restore must not create a duplicate", err)
	}
	if err = s.ArchiveMenuItem(ctx, "missing", true); err == nil {
		t.Fatal("archiving an unknown id must fail")
	}
}

// Thai text is three bytes per character; limits are counted in characters so a
// library entry that is valid there can also be saved on a sailing.
func TestSailingExtrasCountCharactersNotBytes(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES('staff','staff@example.test','admin')`); err != nil {
		t.Fatal(err)
	}
	dep, board := time.Now().Add(48*time.Hour), time.Now().Add(47*time.Hour)
	extra := CruiseExtra{ID: "e1", Name: strings.Repeat("ก", 100), Description: strings.Repeat("ข", 400), Category: "food", Price: 100, Enabled: true}
	base := Sailing{VesselID: "unicorn", Title: "Thai text", Status: "draft", Departure: &dep, Boarding: &board, Pier: "QA", Extras: []CruiseExtra{extra}}
	if _, err := s.SaveSailing(ctx, base, "staff"); err != nil {
		t.Fatal("100-character Thai name and 400-character description rejected", err)
	}
	base.Extras[0].Name = strings.Repeat("ก", 201)
	if _, err := s.SaveSailing(ctx, base, "staff"); !errors.Is(err, ErrInvalidSailing) {
		t.Fatal("201-character name accepted", err)
	}
}

func TestImportMenuItemsFromSailings(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES('staff','staff@example.test','admin')`); err != nil {
		t.Fatal(err)
	}
	dep, board := time.Now().Add(48*time.Hour), time.Now().Add(47*time.Hour)
	mk := func(title string, extras ...CruiseExtra) {
		t.Helper()
		if _, err := s.SaveSailing(ctx, Sailing{VesselID: "unicorn", Title: title, Status: "draft", Departure: &dep, Boarding: &board, Pier: "QA", Extras: extras}, "staff"); err != nil {
			t.Fatal(err)
		}
	}
	mk("Old", CruiseExtra{ID: "a", Name: "Pad Thai", Category: "food", Price: 30000, Enabled: true}, CruiseExtra{ID: "b", Name: "House white", Category: "wine", Price: 90000})
	time.Sleep(10 * time.Millisecond)
	mk("New", CruiseExtra{ID: "c", Name: " pad thai ", Category: "food", Price: 35000, Enabled: true}, CruiseExtra{ID: "d", Name: "Mango rice", Category: "food", Price: 12000})

	first, err := s.ImportMenuItemsFromSailings(ctx, "staff")
	if err != nil || first.Added != 3 || first.Existing != 0 || first.Skipped != 0 {
		t.Fatalf("first import %+v %v", first, err)
	}
	items, _ := s.ListMenuItems(ctx, false)
	for _, m := range items {
		if strings.EqualFold(m.Name, "pad thai") && m.DefaultPrice != 35000 {
			t.Fatalf("newest sailing should set the default price, got %d", m.DefaultPrice)
		}
	}
	again, err := s.ImportMenuItemsFromSailings(ctx, "staff")
	if err != nil || again.Added != 0 || again.Existing != 3 {
		t.Fatalf("second import must add nothing: %+v %v", again, err)
	}
}
