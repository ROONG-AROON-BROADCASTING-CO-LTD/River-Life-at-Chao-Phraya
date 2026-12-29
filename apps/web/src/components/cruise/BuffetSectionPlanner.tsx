import { useRef, useState } from "react";
import type { SailingTable } from "../../data/cruises";
import BuffetPlan from "./BuffetPlan";
import BuffetSectionEditor from "./BuffetSectionEditor";
import {
  BUFFET_SECTIONS,
  REFERENCE_CAPACITY,
  generateSectionTables,
  replaceSectionTables,
  resizeRows,
  roomOfRows,
  sectionMinX,
  sectionSummary,
  shiftRows,
  type BuffetSection,
  type SectionRow,
} from "../../data/buffetSections";

type Form = {
  fours: string;
  twos: string;
  fourPrice: string;
  twoPrice: string;
  sellSeats: boolean;
  seatPrice: string;
};

const baht = (satang: number) => (satang ? String(satang / 100) : "");
const toSatang = (text: string) => Math.round(Number(text) * 100);

// Starts from the section's tables when there are some, otherwise from the estimate (all 4-seat).
function initialForm(section: BuffetSection, tables: SailingTable[]): Form {
  const own = tables.filter((table) => table.section === section.id);
  if (own.length === 0) {
    return {
      fours: String(section.estimatedTables),
      twos: "0",
      fourPrice: "",
      twoPrice: "",
      sellSeats: true,
      seatPrice: "",
    };
  }
  const fours = own.filter((table) => table.seats === 4);
  const twos = own.filter((table) => table.seats === 2);
  const seatPrice = own.find((table) => (table.seat_price ?? 0) > 0)?.seat_price ?? 0;
  return {
    fours: String(fours.length),
    twos: String(twos.length),
    fourPrice: baht(fours[0]?.price ?? 0),
    twoPrice: baht(twos[0]?.price ?? 0),
    sellSeats: seatPrice > 0,
    seatPrice: baht(seatPrice),
  };
}

// Cruise Buffet: the vessel has eight fixed sections (A1-D2). The admin sets how many tables
// each has and its prices (B, C and D: number 1 is the left side, 2 the right; the bow is A1 outer
// and A2 inner tables); the editor below then shows and fine-tunes the generated tables.
export default function BuffetSectionPlanner({
  tables,
  en,
  onChange,
}: {
  tables: SailingTable[];
  en: boolean;
  onChange: (tables: SailingTable[]) => void;
}) {
  const t = (th: string, english: string) => (en ? english : th);
  const [forms, setForms] = useState<Record<string, Form>>(() =>
    Object.fromEntries(BUFFET_SECTIONS.map((s) => [s.id, initialForm(s, tables)])),
  );
  const [active, setActiveSection] = useState<string | null>(null);
  // The table being adjusted: shared by the main plan and "Adjust section" below it.
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const setActive = (next: string | null | ((previous: string | null) => string | null)) => {
    setActiveSection(next);
    setSelectedTable(null);
  };
  // Moving a whole section: its tables as they were when the drag began, moved by the same amount.
  const dragBase = useRef<SailingTable[] | null>(null);
  // A section with no tables has nothing to move yet: its planned rows (where its tables will be
  // generated) are moved and resized instead. Absent = the section's default rows.
  const [plannedRows, setPlannedRows] = useState<Record<string, SectionRow[]>>({});
  const dragRows = useRef<SectionRow[] | null>(null);
  const rowsFor = (id: string) => plannedRows[id] ?? BUFFET_SECTIONS.find((s) => s.id === id)?.rows ?? [];
  // Which way the last drag was held back by the edge of the allowed area ("" when free).
  const [blocked, setBlocked] = useState("");
  const snap10 = (value: number) => Math.round(value / 10) * 10;
  /** How far a section's tables can still move each way before leaving the allowed area. */
  const roomOf = (list: SailingTable[], id: string, rows: SectionRow[]) => {
    const own = list.filter((table) => table.section === id);
    if (!own.length) return rows.length ? roomOfRows(rows, sectionMinX(id)) : null;
    const xs = own.map((table) => table.x ?? 0);
    const ys = own.map((table) => table.y ?? 0);
    return {
      left: Math.min(...xs) - sectionMinX(id),
      right: 800 - Math.max(...xs),
      up: Math.min(...ys) - 110,
      down: 470 - Math.max(...ys),
    };
  };
  // Moves a section's tables (taken from `base`) by (dx, dy), kept inside the allowed area, and
  // says which way it was held back.
  const shiftSection = (
    base: SailingTable[],
    id: string,
    dx: number,
    dy: number,
    baseRows: SectionRow[] = rowsFor(id),
  ) => {
    const room = roomOf(base, id, baseRows);
    if (!room) return;
    const shiftX = Math.min(room.right, Math.max(-room.left, snap10(dx)));
    const shiftY = Math.min(room.down, Math.max(-room.up, snap10(dy)));
    const stopped: string[] = [];
    if (snap10(dx) > shiftX) stopped.push(t("ขวา", "right"));
    if (snap10(dx) < shiftX) stopped.push(t("ซ้าย", "left"));
    if (snap10(dy) > shiftY) stopped.push(t("ล่าง", "down"));
    if (snap10(dy) < shiftY) stopped.push(t("บน", "up"));
    setBlocked(stopped.join(", "));
    if (!base.some((table) => table.section === id)) {
      setPlannedRows((previous) => ({ ...previous, [id]: shiftRows(baseRows, shiftX, shiftY) }));
      return;
    }
    onChange(
      base.map((table) =>
        table.section === id ? { ...table, x: (table.x ?? 0) + shiftX, y: (table.y ?? 0) + shiftY } : table,
      ),
    );
  };
  // Dragging: relative to the tables as they were when the drag began.
  const moveSection = (id: string, dx: number, dy: number) => {
    if (dragBase.current) shiftSection(dragBase.current, id, dx, dy, dragRows.current ?? rowsFor(id));
  };
  const activeRoom = active ? roomOf(tables, active, rowsFor(active)) : null;
  /**
   * The tables with one section made wider/taller (or narrower/shorter) by `delta` units: the
   * tables spread out from (or close in on) the section's centre. Null when that is not possible:
   * the section has no spread that way yet, it would not fit the allowed area, or tables would
   * end up on top of each other.
   */
  const resized = (list: SailingTable[], id: string, axis: "x" | "y", delta: number) => {
    const own = list.filter((table) => table.section === id);
    if (own.length < 2) return null;
    const values = own.map((table) => table[axis] ?? 0);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const span = hi - lo;
    const [min, max] = axis === "x" ? [sectionMinX(id), 800] : [110, 470];
    if (span === 0 || span + delta <= 0 || span + delta > max - min) return null;
    const factor = (span + delta) / span;
    const centre = (lo + hi) / 2;
    let scaled = own.map((table) => Math.round(centre + ((table[axis] ?? 0) - centre) * factor));
    // Keep the section inside the allowed area by sliding it back in.
    const over = Math.max(0, Math.max(...scaled) - max) - Math.max(0, min - Math.min(...scaled));
    scaled = scaled.map((value) => value - over);
    const next = list.map((table) => {
      const i = own.indexOf(table);
      return i < 0 ? table : { ...table, [axis]: scaled[i] };
    });
    const moved = next.filter((table) => table.section === id);
    for (let i = 0; i < moved.length; i++)
      for (let j = i + 1; j < moved.length; j++)
        if (Math.abs((moved[i].x ?? 0) - (moved[j].x ?? 0)) < 46 && Math.abs((moved[i].y ?? 0) - (moved[j].y ?? 0)) < 34)
          return null;
    return next;
  };
  const hasTables = (id: string) => tables.some((table) => table.section === id);
  /** Whether the active section can be resized that way (its tables, or its planned rows). */
  const canResize = (id: string, axis: "x" | "y", delta: number) =>
    hasTables(id) ? !!resized(tables, id, axis, delta) : !!resizeRows(rowsFor(id), axis, delta, sectionMinX(id));
  const resize = (axis: "x" | "y", delta: number) => {
    if (!active) return;
    if (!hasTables(active)) {
      const rows = resizeRows(rowsFor(active), axis, delta, sectionMinX(active));
      if (rows) {
        setBlocked("");
        setPlannedRows((previous) => ({ ...previous, [active]: rows }));
      }
      return;
    }
    const next = resized(tables, active, axis, delta);
    if (next) {
      setBlocked("");
      onChange(next);
    }
  };
  const patch = (id: string, change: Partial<Form>) =>
    setForms((previous) => ({ ...previous, [id]: { ...previous[id], ...change } }));

  const totalSeats = tables.reduce((sum, table) => sum + table.seats, 0);
  const unassigned = tables.filter((table) => !table.section).length;

  const problem = (form: Form) => {
    const fours = Number(form.fours);
    const twos = Number(form.twos);
    for (const count of [fours, twos])
      if (!Number.isInteger(count) || count < 0 || count > 60)
        return t("จำนวนโต๊ะแต่ละแบบ 0–60", "Each table type must be 0–60");
    if (fours + twos > 60) return t("รวมไม่เกิน 60 โต๊ะต่อโซน", "At most 60 tables per section");
    if (fours > 0 && !(toSatang(form.fourPrice) >= 1))
      return t("ใส่ราคาโต๊ะ 4 ที่นั่งก่อน", "Enter the 4-seat table price first");
    if (twos > 0 && !(toSatang(form.twoPrice) >= 1))
      return t("ใส่ราคาโต๊ะ 2 ที่นั่งก่อน", "Enter the 2-seat table price first");
    if (fours + twos > 0 && form.sellSeats && !(toSatang(form.seatPrice) >= 1))
      return t("ใส่ราคาต่อที่นั่ง หรือปิดการขายรายที่นั่ง", "Enter a seat price, or turn off single-seat sales");
    return "";
  };

  // A hand edit on the plan: keep the section's counts in the form above in step with the plan.
  const edited = (section: BuffetSection, next: SailingTable[]) => {
    const own = next.filter((table) => table.section === section.id);
    patch(section.id, {
      fours: String(own.filter((table) => table.seats === 4).length),
      twos: String(own.filter((table) => table.seats === 2).length),
      fourPrice: baht(own.find((table) => table.seats === 4)?.price ?? toSatang(forms[section.id].fourPrice)),
      twoPrice: baht(own.find((table) => table.seats === 2)?.price ?? toSatang(forms[section.id].twoPrice)),
    });
    onChange(next);
  };

  /** Drag or nudge of one table on the main plan: snapped to 10 units, inside the allowed area. */
  const moveTable = (id: string, x: number, y: number) => {
    const section = BUFFET_SECTIONS.find((s) => s.id === active);
    if (!section) return;
    const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
    edited(
      section,
      tables.map((table) =>
        table.id === id && table.section === section.id
          ? { ...table, x: clamp(snap10(x), sectionMinX(section.id), 800), y: clamp(snap10(y), 110, 470) }
          : table,
      ),
    );
  };

  const apply = (section: BuffetSection) => {
    const form = forms[section.id];
    if (problem(form)) return;
    const existing = sectionSummary(tables, section.id).tables;
    if (
      existing > 0 &&
      !window.confirm(
        t(
          `แทนที่โต๊ะ ${existing} ตัวในโซน ${section.id} หรือไม่`,
          `Replace the ${existing} table(s) in section ${section.id}?`,
        ),
      )
    )
      return;
    onChange(
      replaceSectionTables(
        tables,
        section,
        generateSectionTables({ ...section, rows: rowsFor(section.id) }, {
          fours: Number(form.fours),
          twos: Number(form.twos),
          fourPrice: toSatang(form.fourPrice),
          twoPrice: toSatang(form.twoPrice),
          seatPrice: form.sellSeats ? toSatang(form.seatPrice) : 0,
        }),
      ),
    );
  };

  return (
    <section className="rx-buffet-planner" aria-label="Cruise Buffet sections">
      <h3>{t("โซนที่นั่ง Cruise Buffet", "Cruise Buffet sections")}</h3>
      <p>
        {t(
          "จำนวนโต๊ะตั้งต้นเป็นเพียงค่าประมาณ ไม่ใช่ข้อมูลยืนยันจากผู้ให้บริการ ให้แก้เป็นจำนวนจริงก่อนติ๊กยืนยันและเปิดขาย",
          "The starting table counts are estimates, not operator data. Replace them with the real counts before you confirm and publish the sailing.",
        )}
      </p>
      <p>
        {t(
          "ลากโซนที่เลือกบนผังเพื่อย้ายทั้งโซน (โต๊ะเลื่อนไปพร้อมกัน) หรือใช้ปุ่มลูกศรมุมขวาบน ปุ่ม ↔ และ ↕ ปรับขนาดโซนให้กว้าง/แคบ สูง/เตี้ย หรือปรับทีละโต๊ะที่ \"ปรับผังโซน\" ด้านล่าง โซน B, C, D อยู่ฝั่งเดียวของเรือ เลข 1 คือด้านซ้าย เลข 2 คือด้านขวา (หันหน้าไปทางหัวเรือ) ส่วนหัวเรือ A1 คือโต๊ะริม (วงนอก) และ A2 คือโต๊ะกลาง (วงใน) ไม่แบ่งซ้ายขวา เลขโต๊ะ: รหัสโซน-ลำดับ เช่น B1-01 อยู่ด้านซ้าย และ B2-01 อยู่ด้านขวา",
          "Drag a section on the plan to move all its tables together, or use the arrow pad in the corner; the ↔ and ↕ buttons make it wider or narrower, taller or shorter, or adjust single tables under \"Adjust section\" below. Sections B, C and D are each one side of the boat: number 1 is the left and number 2 the right, facing the bow. The bow is different: A1 is the outer tables (the rim) and A2 the inner tables (the middle), with no left or right. Table numbers read section-number, so B1-01 is on the left and B2-01 on the right.",
        )}
      </p>
      <div className="rx-buffet-decks">
        {active && (
          <div className="rx-section-pad" role="group" aria-label={`${t("ย้ายโซน", "Move section")} ${active}`}>
            {(
              [
                ["up", "▲", 0, -10, t("ขึ้น", "up")],
                ["left", "◀", -10, 0, t("ซ้าย", "left")],
                ["right", "▶", 10, 0, t("ขวา", "right")],
                ["down", "▼", 0, 10, t("ลง", "down")],
              ] as const
            ).map(([dir, glyph, dx, dy, label]) => (
              <button
                key={dir}
                type="button"
                className={`rx-pad-${dir}`}
                aria-label={`${t("ย้ายโซน", "Move section")} ${active} ${label}`}
                disabled={!activeRoom || activeRoom[dir] < 10}
                onClick={() => shiftSection(tables, active, dx, dy)}
              >
                {glyph}
              </button>
            ))}
            <span>{active}</span>
            <div className="rx-pad-sizes">
            {(
              [
                ["narrower", "↔−", "x", -20, t("แคบลง", "Narrower")],
                ["wider", "↔+", "x", 20, t("กว้างขึ้น", "Wider")],
                ["shorter", "↕−", "y", -20, t("เตี้ยลง", "Shorter")],
                ["taller", "↕+", "y", 20, t("สูงขึ้น", "Taller")],
              ] as const
            ).map(([key, glyph, axis, delta, label]) => (
              <button
                key={key}
                type="button"
                className="rx-pad-size"
                title={label}
                aria-label={`${t("ขนาดโซน", "Section size")} ${active}: ${label}`}
                disabled={!canResize(active, axis, delta)}
                onClick={() => resize(axis, delta)}
              >
                {glyph}
              </button>
            ))}
            </div>
          </div>
        )}
        {(["upper", "lower"] as const).map((deck) => (
          <div key={deck}>
            <h4>{deck === "upper" ? t("ชั้นบน", "Upper deck") : t("ชั้นล่าง", "Lower deck")}</h4>
            <BuffetPlan
              tables={tables}
              deck={deck}
              language={en ? "en" : "th"}
              focusSection={active ?? undefined}
              edit={
                active && hasTables(active)
                  ? { selected: selectedTable, onSelect: setSelectedTable, onMove: moveTable }
                  : undefined
              }
              sectionPicker={{
                active: active ?? undefined,
                rows: plannedRows,
                pickable: BUFFET_SECTIONS.map((section) => section.id),
                onPick: (id) => {
                  setBlocked("");
                  setActive((previous) => (previous === id ? null : id));
                },
                onDragStart: (id) => {
                  setBlocked("");
                  dragBase.current = tables;
                  dragRows.current = rowsFor(id);
                  setActive(id);
                },
                onDragMove: moveSection,
              }}
            />
          </div>
        ))}
      </div>
      {blocked && (
        <p role="status" className="rx-drag-blocked">
          {t(
            `ย้ายต่อทางด้าน (${blocked}) ไม่ได้ โซนนี้ชิดขอบพื้นที่วางโต๊ะแล้ว (X 200–800, Y 110–470; หัวเรือ A1/A2 เริ่มที่ X 140) ย้ายไปทางอื่น หรือปรับทีละโต๊ะที่ "ปรับผังโซน"`,
            `Can't move further ${blocked}: this section is at the edge of the table area (X 200–800, Y 110–470; the bow A1/A2 starts at X 140). Move it another way, or adjust single tables under "Adjust section".`,
          )}
        </p>
      )}
      {active !== null && !hasTables(active) && (
        <p role="status">
          {t(
            `โซน ${active} ยังไม่มีโต๊ะ: ลากหรือปรับขนาดพื้นที่ที่วางแผนไว้ได้เลย แล้วกด "สร้างโต๊ะของโซนนี้" โต๊ะจะถูกสร้างในตำแหน่งที่ปรับไว้`,
            `Section ${active} has no tables yet: drag or resize its planned area, then press "Generate this section's tables" and they are placed where you left it.`,
          )}
        </p>
      )}
      {active === null && (
        <p>{t("คลิกโซนบนผังเรือเพื่อตั้งค่าโซนนั้น", "Click a section on the ship plan to set it up.")}</p>
      )}
      {BUFFET_SECTIONS.filter((section) => section.id === active).map((section) => {
        const form = forms[section.id];
        const error = problem(form);
        const saved = sectionSummary(tables, section.id);
        return (
          <div key={section.id}>
          <fieldset className="rx-admin-table">
            <legend>
              {section.id} · {en ? section.name_en : section.name_th}
            </legend>
            <small>
              {section.deck === "upper" ? t("ชั้นบน (เปิดโล่ง)", "Upper deck (open-air)") : t("ชั้นล่าง (ห้องแอร์)", "Lower deck (air-conditioned)")}
              {" · "}
              {section.backrest === null
                ? t("พนักพิง: ไม่ระบุ", "Backrest: not stated")
                : section.backrest
                  ? t("มีพนักพิง", "With backrest")
                  : t("ไม่มีพนักพิง", "No backrest")}
              {" · "}
              {section.position === "outer"
                ? t("โต๊ะริมหัวเรือ", "Outer tables (bow rim)")
                : section.position === "inner"
                  ? t("โต๊ะกลางหัวเรือ", "Inner tables (middle of the bow)")
                  : section.side === "left"
                    ? t("ด้านซ้าย", "Left side")
                    : t("ด้านขวา", "Right side")}
            </small>
            <label>
              {t("โต๊ะ 4 ที่นั่ง (ตัว)", "4-seat tables")}
              <input type="number" min={0} max={60} value={form.fours}
                onChange={(e) => patch(section.id, { fours: e.target.value })} />
            </label>
            <label>
              {t("ราคาโต๊ะ 4 ที่นั่ง (บาท)", "4-seat table price (THB)")}
              <input type="number" min={0} step="0.01" value={form.fourPrice}
                onChange={(e) => patch(section.id, { fourPrice: e.target.value })} />
            </label>
            <label>
              {t("โต๊ะ 2 ที่นั่ง (ตัว)", "2-seat tables")}
              <input type="number" min={0} max={60} value={form.twos}
                onChange={(e) => patch(section.id, { twos: e.target.value })} />
            </label>
            <label>
              {t("ราคาโต๊ะ 2 ที่นั่ง (บาท)", "2-seat table price (THB)")}
              <input type="number" min={0} step="0.01" value={form.twoPrice}
                onChange={(e) => patch(section.id, { twoPrice: e.target.value })} />
            </label>
            <label>
              <input type="checkbox" checked={form.sellSeats}
                onChange={(e) => patch(section.id, { sellSeats: e.target.checked })} />
              {t("ขายแยกรายที่นั่งด้วย", "Also sell single seats")}
            </label>
            {form.sellSeats && (
              <label>
                {t("ราคาต่อที่นั่ง (บาท)", "Price per seat (THB)")}
                <input type="number" min={0} step="0.01" value={form.seatPrice}
                  onChange={(e) => patch(section.id, { seatPrice: e.target.value })} />
              </label>
            )}
            <p>
              {t(
                `ในผัง: โต๊ะ 4 ที่นั่ง ${saved.fours} · โต๊ะ 2 ที่นั่ง ${saved.twos} · รวม ${saved.seats} ที่นั่ง`,
                `On the plan: ${saved.fours} four-seat · ${saved.twos} two-seat · ${saved.seats} seat(s)`,
              )}
            </p>
            {error && <p role="alert">{error}</p>}
            {saved.other > 0 && (
              <p role="alert">
                {t(
                  `มีโต๊ะ ${saved.other} ตัวในโซนนี้ที่ไม่ใช่ 2 หรือ 4 ที่นั่ง ขายไม่ได้ กด "แทนที่" เพื่อสร้างใหม่เป็น 2/4 ที่นั่ง`,
                  `${saved.other} table(s) in this section are not 2 or 4 seats and cannot be sold. Replace the section to rebuild it with 2- and 4-seat tables.`,
                )}
              </p>
            )}
            <button type="button" disabled={!!error} onClick={() => apply(section)}>
              {saved.tables
                ? t("แทนที่โต๊ะของโซนนี้", "Replace this section's tables")
                : t("สร้างโต๊ะของโซนนี้", "Generate this section's tables")}
            </button>
          </fieldset>
          <BuffetSectionEditor
            section={section}
            tables={tables}
            en={en}
            defaults={{
              fourPrice: toSatang(form.fourPrice),
              twoPrice: toSatang(form.twoPrice),
              seatPrice: form.sellSeats ? toSatang(form.seatPrice) : 0,
            }}
            onChange={(next) => edited(section, next)}
            selected={selectedTable}
            onSelect={setSelectedTable}
          />
          </div>
        );
      })}
      <p>
        <strong>
          {t("รวมทั้งลำ", "Vessel total")}: {tables.length} {t("โต๊ะ", "tables")} / {totalSeats} {t("ที่นั่ง", "seats")}
        </strong>
        {" · "}
        {t(
          `ตัวเลขอ้างอิงจากแหล่งภายนอก ${REFERENCE_CAPACITY.min}–${REFERENCE_CAPACITY.max} คน (ยังไม่ยืนยัน)`,
          `Third-party sources quote ${REFERENCE_CAPACITY.min}–${REFERENCE_CAPACITY.max} passengers (unconfirmed)`,
        )}
        {totalSeats > REFERENCE_CAPACITY.max && (
          <span role="alert">
            {" · "}
            {t("เกินความจุอ้างอิง ตรวจสอบอีกครั้ง", "Above the quoted capacity, please re-check")}
          </span>
        )}
        {unassigned > 0 &&
          ` · ${t("โต๊ะที่ไม่ได้อยู่ในโซน", "Tables outside a section")}: ${unassigned}`}
      </p>
    </section>
  );
}
