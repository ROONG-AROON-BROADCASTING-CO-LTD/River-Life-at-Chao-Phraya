package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

func TestMenuCategoriesCreateRenameArchive(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES('staff','staff@example.test','admin')`); err != nil {
		t.Fatal(err)
	}
	list, err := s.ListMenuCategories(ctx, false)
	if err != nil || len(list) != 2 || list[0].ID != "food" || list[1].ID != "wine" || !list[0].Builtin {
		t.Fatalf("seed categories: %+v %v", list, err)
	}
	dessert, err := s.SaveMenuCategory(ctx, MenuCategory{NameTH: "ของหวาน", NameEN: "Dessert & Cakes"}, "")
	if err != nil || dessert.ID != "dessert-cakes" || dessert.Builtin {
		t.Fatal("create", dessert, err)
	}
	if _, err = s.SaveMenuCategory(ctx, MenuCategory{NameTH: "ของหวาน2", NameEN: "dessert & cakes"}, ""); !errors.Is(err, ErrDuplicateCategory) {
		t.Fatal("same English name must be refused", err)
	}
	if _, err = s.SaveMenuCategory(ctx, MenuCategory{NameTH: "ไวน์", NameEN: "Spirits"}, ""); !errors.Is(err, ErrDuplicateCategory) {
		t.Fatal("same Thai name must be refused", err)
	}
	// Reserved customer-page ids never become category ids.
	cake, err := s.SaveMenuCategory(ctx, MenuCategory{NameTH: "เค้ก", NameEN: "Cake"}, "")
	if err != nil || reservedCategoryIDs[cake.ID] || !strings.HasPrefix(cake.ID, "cake-") {
		t.Fatalf("reserved id used: %+v %v", cake, err)
	}
	for _, bad := range []MenuCategory{{NameTH: "", NameEN: "x"}, {NameTH: "x", NameEN: " "}, {NameTH: strings.Repeat("ก", 61), NameEN: "x"}, {NameTH: "ก", NameEN: "x", SortOrder: -1}} {
		if _, err = s.SaveMenuCategory(ctx, bad, ""); !errors.Is(err, ErrInvalidCategory) {
			t.Fatalf("accepted %+v: %v", bad, err)
		}
	}
	dessert.NameEN = "Sweet things"
	renamed, err := s.SaveMenuCategory(ctx, dessert, "")
	if err != nil || renamed.ID != "dessert-cakes" || renamed.NameEN != "Sweet things" {
		t.Fatal("rename keeps the id", renamed, err)
	}
	if _, err = s.SaveMenuCategory(ctx, MenuCategory{ID: "missing", NameTH: "ก", NameEN: "x"}, ""); err == nil {
		t.Fatal("renaming an unknown id must fail")
	}

	// Library items need an active category, and show up in its count.
	item, err := s.SaveMenuItem(ctx, MenuItem{Name: "Mango sticky rice", Category: "dessert-cakes", DefaultPrice: 12000}, "")
	if err != nil {
		t.Fatal("item in a custom category", err)
	}
	if _, err = s.SaveMenuItem(ctx, MenuItem{Name: "Ghost", Category: "nope"}, ""); !errors.Is(err, ErrInvalidMenuItem) {
		t.Fatal("unknown category accepted", err)
	}
	if list, _ = s.ListMenuCategories(ctx, false); list[1].Items != 0 {
		t.Fatalf("unexpected counts %+v", list)
	}
	counted := 0
	for _, c := range list {
		if c.ID == "dessert-cakes" {
			counted = c.Items
		}
	}
	if counted != 1 {
		t.Fatalf("item count %d", counted)
	}

	// A sailing may use a custom category, but not an unknown one.
	dep, board := time.Now().Add(48*time.Hour), time.Now().Add(47*time.Hour)
	base := Sailing{VesselID: "unicorn", Title: "Cat QA", Status: "draft", Departure: &dep, Boarding: &board, Pier: "QA",
		Extras: []CruiseExtra{{ID: "e1", Name: "Mango", Category: "dessert-cakes", Price: 12000, Enabled: true}}}
	saved, err := s.SaveSailing(ctx, base, "staff")
	if err != nil || saved.ID == "" {
		t.Fatal("sailing with a custom category", err)
	}
	base.Extras[0].Category = "unknown-cat"
	if _, err = s.SaveSailing(ctx, base, "staff"); !errors.Is(err, ErrInvalidSailing) {
		t.Fatal("unknown category on a sailing accepted", err)
	}

	// Archive: hidden from the picker, still valid for sailings that use it, protected for built-ins.
	if err = s.ArchiveMenuCategory(ctx, "food", true); !errors.Is(err, ErrProtectedCategory) {
		t.Fatal("built-in archived", err)
	}
	if err = s.ArchiveMenuCategory(ctx, "dessert-cakes", true); err != nil {
		t.Fatal(err)
	}
	if list, _ = s.ListMenuCategories(ctx, false); len(list) != 3 { // food, wine, cake-xxxx
		t.Fatalf("archived category still active: %+v", list)
	}
	if list, _ = s.ListMenuCategories(ctx, true); len(list) != 4 {
		t.Fatalf("archived category missing from the manager view: %+v", list)
	}
	if _, err = s.SaveMenuItem(ctx, MenuItem{Name: "New thing", Category: "dessert-cakes"}, ""); !errors.Is(err, ErrInvalidMenuItem) {
		t.Fatal("new item in an archived category accepted", err)
	}
	base.Extras[0].Category = "dessert-cakes"
	base.ID, base.Revision = saved.ID, saved.Revision
	if _, err = s.SaveSailing(ctx, base, "staff"); err != nil {
		t.Fatal("a sailing that already uses an archived category must stay editable", err)
	}
	if err = s.ArchiveMenuCategory(ctx, "dessert-cakes", false); err != nil {
		t.Fatal("restore", err)
	}
	if err = s.ArchiveMenuCategory(ctx, "missing", true); err == nil {
		t.Fatal("archiving an unknown id must fail")
	}
	_ = item
}
