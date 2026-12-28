package service

import (
	"context"
	"errors"
	"testing"
)

func TestTableTemplates(t *testing.T) {
	s := isolatedTableService(t)
	ctx := context.Background()
	if _, err := s.DB.Exec(ctx, `INSERT INTO users(id,email,role) VALUES('staff','staff@example.test','admin')`); err != nil {
		t.Fatal(err)
	}
	tables := []SailingTable{
		{ID: "U01", Deck: "upper", Seats: 4, Price: 400000, SeatPrice: 100000, MaxExtraSeats: 2, X: 300, Y: 150, Available: true, AvailableSeats: []string{"x"}},
		{ID: "L01", Deck: "lower", Seats: 6, Price: 600000, X: 700, Y: 450},
	}
	saved, err := s.SaveTableTemplate(ctx, TableLayoutTemplate{Name: "  Gala night ", Tables: tables}, "staff")
	if err != nil || saved.ID == "" || saved.Name != "Gala night" {
		t.Fatal("create", saved, err)
	}
	if _, err = s.SaveTableTemplate(ctx, TableLayoutTemplate{Name: "gala NIGHT", Tables: tables}, "staff"); !errors.Is(err, ErrDuplicateTemplate) {
		t.Fatal("same name must be refused", err)
	}
	list, err := s.ListTableTemplates(ctx)
	if err != nil || len(list) != 1 || len(list[0].Tables) != 2 || list[0].Tables[0].MaxExtraSeats != 2 || list[0].Tables[0].Available || len(list[0].Tables[0].AvailableSeats) != 0 {
		t.Fatalf("list keeps layout fields only: %+v %v", list, err)
	}
	saved.Tables = tables[:1]
	if saved, err = s.SaveTableTemplate(ctx, saved, "staff"); err != nil || len(saved.Tables) != 1 {
		t.Fatal("replace", saved, err)
	}
	mutate := func(f func(*SailingTable)) []SailingTable {
		c := append([]SailingTable(nil), tables...)
		f(&c[0])
		return c
	}
	for name, bad := range map[string][]SailingTable{
		"empty":          nil,
		"duplicate id":   {tables[0], tables[0]},
		"outside x":      mutate(func(x *SailingTable) { x.X = 150 }),
		"outside y":      mutate(func(x *SailingTable) { x.Y = 480 }),
		"bad deck":       mutate(func(x *SailingTable) { x.Deck = "roof" }),
		"colon id":       mutate(func(x *SailingTable) { x.ID = "U:1" }),
		"extra no price": mutate(func(x *SailingTable) { x.SeatPrice = 0 }),
		"zero price":     mutate(func(x *SailingTable) { x.Price = 0 }),
	} {
		if _, err = s.SaveTableTemplate(ctx, TableLayoutTemplate{Name: "Bad " + name, Tables: bad}, "staff"); !errors.Is(err, ErrInvalidTemplate) {
			t.Fatalf("%s accepted: %v", name, err)
		}
	}
	if _, err = s.SaveTableTemplate(ctx, TableLayoutTemplate{Name: "  ", Tables: tables}, "staff"); !errors.Is(err, ErrInvalidTemplate) {
		t.Fatal("blank name accepted")
	}
	if _, err = s.SaveTableTemplate(ctx, TableLayoutTemplate{ID: "nope", Name: "x", Tables: tables}, "staff"); !errors.Is(err, ErrTemplateNotFound) {
		t.Fatal("unknown id", err)
	}
	if err = s.DeleteTableTemplate(ctx, saved.ID); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteTableTemplate(ctx, saved.ID); !errors.Is(err, ErrTemplateNotFound) {
		t.Fatal("second delete", err)
	}
}
