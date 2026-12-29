import { useState } from "react";
import type { SailingTable } from "../../data/cruises";
import {
  TABLE_SIZES,
  isTableSize,
  sectionMinX,
  tableNumber,
  type BuffetSection,
  type TableSize,
} from "../../data/buffetSections";
import BuffetPlan from "./BuffetPlan";

// Tables are only accepted inside this area of the plan (the published-sailing bounds).
const MAX_X = 800;
const MIN_Y = 110;
const MAX_Y = 470;
const GRID = 10;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const snap = (value: number) => Math.round(value / GRID) * GRID;
const baht = (satang: number) => (satang ? String(satang / 100) : "");

/**
 * A spot for a new table that does not touch another one: along the section's rows when there is
 * room, otherwise the free spot nearest to the section, anywhere in the allowed area.
 */
function freeSpot(section: BuffetSection, tables: SailingTable[]) {
  const MIN_X = sectionMinX(section.id);
  const onDeck = tables.filter((table) => table.deck === section.deck && table.x && table.y);
  const free = (x: number, y: number) =>
    onDeck.every((table) => Math.abs((table.x ?? 0) - x) >= 50 || Math.abs((table.y ?? 0) - y) >= 40);
  for (const row of section.rows) {
    const y1 = row.y1 ?? row.y;
    const length = Math.hypot(row.x1 - row.x0, y1 - row.y) || 1;
    const steps = Math.floor(length / 50) + 3;
    for (let k = 0; k <= steps; k++) {
      const f = (k * 50) / length;
      const x = clamp(Math.round(row.x0 + (row.x1 - row.x0) * f), MIN_X, MAX_X);
      const y = clamp(Math.round(row.y + (y1 - row.y) * f), MIN_Y, MAX_Y);
      if (free(x, y)) return { x, y };
    }
  }
  const mine = onDeck.filter((table) => table.section === section.id);
  const anchors = mine.length
    ? mine.map((table) => ({ x: table.x ?? 0, y: table.y ?? 0 }))
    : section.rows.map((row) => ({ x: (row.x0 + row.x1) / 2, y: row.y }));
  let best: { x: number; y: number } | null = null;
  let bestDistance = Infinity;
  for (let x = MIN_X; x <= MAX_X; x += GRID)
    for (let y = MIN_Y; y <= MAX_Y; y += GRID) {
      if (!free(x, y)) continue;
      const distance = Math.min(...anchors.map((a) => Math.hypot(a.x - x, a.y - y)));
      if (distance < bestDistance) {
        best = { x, y };
        bestDistance = distance;
      }
    }
  return best ?? { x: Math.round(anchors[0].x), y: Math.round(anchors[0].y) };
}

/** The next unused table number in the section, for example B2-16. */
function nextId(section: BuffetSection, tables: SailingTable[]) {
  const used = new Set(tables.map((table) => table.id));
  for (let n = 1; ; n++) {
    const id = tableNumber(section, n);
    if (!used.has(id)) return id;
  }
}

// Adjusts one section by hand on the plan: drag a table (or nudge it with the arrow keys, Shift for
// single steps), add a 2-seat or 4-seat table, change a table's size or price, or remove it.
export default function BuffetSectionEditor({
  section,
  tables,
  en,
  defaults,
  onChange,
  selected: selectedProp,
  onSelect,
}: {
  section: BuffetSection;
  tables: SailingTable[];
  en: boolean;
  /** Prices from the section form, used for a new table with no sibling of its size (satang). */
  defaults: { fourPrice: number; twoPrice: number; seatPrice: number };
  onChange: (tables: SailingTable[]) => void;
  /** The selected table, when the parent shares the selection with the main plan. */
  selected?: string | null;
  onSelect?: (id: string | null) => void;
}) {
  const t = (th: string, english: string) => (en ? english : th);
  const MIN_X = sectionMinX(section.id);
  const [ownSelected, setOwnSelected] = useState<string | null>(null);
  const selected = selectedProp === undefined ? ownSelected : selectedProp;
  const setSelected = onSelect ?? setOwnSelected;
  const own = tables.filter((table) => table.section === section.id);
  const current = own.find((table) => table.id === selected);

  const update = (id: string, change: Partial<SailingTable>) =>
    onChange(tables.map((table) => (table.id === id ? { ...table, ...change } : table)));
  const move = (id: string, x: number, y: number) =>
    update(id, {
      x: clamp(snap(x), MIN_X, MAX_X),
      y: clamp(snap(y), MIN_Y, MAX_Y),
    });
  const add = (size: TableSize) => {
    const sibling = own.find((table) => table.seats === size);
    const price = sibling?.price ?? (size === 4 ? defaults.fourPrice : defaults.twoPrice);
    const seatPrice = own.find((table) => (table.seat_price ?? 0) > 0)?.seat_price ?? defaults.seatPrice;
    const id = nextId(section, tables);
    const spot = freeSpot(section, tables);
    onChange([
      ...tables,
      {
        id,
        section: section.id,
        side: section.side,
        deck: section.deck,
        seats: size,
        price: Number.isFinite(price) && price > 0 ? price : 0,
        seat_price: Number.isFinite(seatPrice) && seatPrice > 0 ? seatPrice : 0,
        available: true,
        x: spot.x,
        y: spot.y,
      },
    ]);
    setSelected(id);
  };
  const remove = (id: string) => {
    onChange(tables.filter((table) => table.id !== id));
    setSelected(null);
  };

  return (
    <section className="rx-section-editor" aria-label={`${t("ปรับผังโซน", "Adjust section")} ${section.id}`}>
      <h4>
        {t("ปรับผังโซน", "Adjust section")} {section.id}
      </h4>
      <p>
        {t(
          "ลากโต๊ะบนผังเพื่อย้าย หรือเลือกโต๊ะแล้วกดปุ่มลูกศร (10 หน่วย กด Shift เพื่อขยับทีละ 1) เพิ่มหรือลบโต๊ะ 2 และ 4 ที่นั่งได้ที่นี่ โต๊ะต้องอยู่ในพื้นที่ X 200–800 (bow A1/A2: from 140), Y 110–470",
          "Drag a table on the plan to move it, or select it and press the arrow keys (10 units; Shift for 1). Add or remove 2-seat and 4-seat tables here. Tables must stay inside X 200–800 (bow A1/A2: from 140), Y 110–470.",
        )}
      </p>
      <BuffetPlan
        tables={tables}
        deck={section.deck}
        language={en ? "en" : "th"}
        focusSection={section.id}
        zoom
        edit={{ selected, onSelect: setSelected, onMove: move }}
      />
      <div className="rx-section-actions">
        {TABLE_SIZES.slice()
          .reverse()
          .map((size) => (
            <button
              key={size}
              type="button"
              disabled={tables.length >= 150}
              onClick={() => add(size)}
            >
              {t(`เพิ่มโต๊ะ ${size} ที่นั่ง`, `Add ${size}-seat table`)}
            </button>
          ))}
      </div>
      {current ? (
        <fieldset aria-label={`${t("โต๊ะที่เลือก", "Selected table")} ${current.id}`}>
          <legend>
            {t("โต๊ะที่เลือก", "Selected table")}: {current.id}
          </legend>
          <label>
            {t("ที่นั่ง", "Seats")}
            <select
              value={current.seats}
              onChange={(e) => update(current.id, { seats: Number(e.target.value) })}
            >
              {!isTableSize(current.seats) && (
                <option value={current.seats} disabled>
                  {current.seats} {t("(ขายไม่ได้ เลือก 2 หรือ 4)", "(not sold: choose 2 or 4)")}
                </option>
              )}
              {TABLE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("ราคาทั้งโต๊ะ (บาท)", "Whole-table price (THB)")}
            <input
              type="number"
              min={0}
              step="0.01"
              value={baht(current.price)}
              onChange={(e) => update(current.id, { price: Math.round(Number(e.target.value) * 100) })}
            />
          </label>
          <label>
            X
            <input
              type="number"
              min={MIN_X}
              max={MAX_X}
              step={GRID}
              value={current.x ?? 0}
              onChange={(e) => update(current.id, { x: clamp(Math.round(Number(e.target.value)), MIN_X, MAX_X) })}
            />
          </label>
          <label>
            Y
            <input
              type="number"
              min={MIN_Y}
              max={MAX_Y}
              step={GRID}
              value={current.y ?? 0}
              onChange={(e) => update(current.id, { y: clamp(Math.round(Number(e.target.value)), MIN_Y, MAX_Y) })}
            />
          </label>
          {current.price < 1 && (
            <p role="alert">{t("ใส่ราคาโต๊ะก่อนบันทึก", "Enter this table's price before saving")}</p>
          )}
          <button type="button" onClick={() => remove(current.id)}>
            {t("ลบโต๊ะนี้", "Remove this table")}
          </button>
        </fieldset>
      ) : (
        <p>{t("เลือกโต๊ะบนผังเพื่อแก้ไข", "Select a table on the plan to edit it.")}</p>
      )}
    </section>
  );
}
