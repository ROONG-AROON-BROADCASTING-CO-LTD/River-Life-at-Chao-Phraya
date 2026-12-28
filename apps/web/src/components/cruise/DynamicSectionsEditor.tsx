import type { DynamicSection, SectionDeck, SectionSide } from "../../data/cruises";

const DECKS: SectionDeck[] = ["upper", "lower"];
const SIDES: SectionSide[] = ["starboard", "port", "center"];
export const deckName = (deck: string, en: boolean) =>
  deck === "upper" ? (en ? "Upper deck" : "ชั้นบน") : en ? "Lower deck" : "ชั้นล่าง";
export const sideName = (side: string, en: boolean) =>
  side === "starboard"
    ? en ? "Starboard (right)" : "กราบขวา"
    : side === "port"
      ? en ? "Port (left)" : "กราบซ้าย"
      : en ? "Centre" : "กลางลำ";
export const viewName = (view: string, en: boolean) =>
  view === "stage"
    ? en ? "Near the stage" : "ใกล้เวที"
    : view === "river"
      ? en ? "River view" : "วิวแม่น้ำ"
      : view === "city"
        ? en ? "City skyline" : "วิวเมือง"
        : en ? "No special view" : "ไม่ระบุวิว";

const nextId = (sections: DynamicSection[]) => {
  for (let n = 1; n < 100; n++)
    if (!sections.some((c) => c.id === `S${n}`)) return `S${n}`;
  return "S99";
};

// Sections replace fixed tables on a dynamic sailing: each has a seat budget, and
// customers are given a table sized to their party from that budget.
export default function DynamicSectionsEditor({
  sections,
  en,
  onChange,
}: {
  sections: DynamicSection[];
  en: boolean;
  onChange: (sections: DynamicSection[]) => void;
}) {
  const t = (th: string, english: string) => (en ? english : th);
  const update = (index: number, patch: Partial<DynamicSection>) =>
    onChange(sections.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  const add = (deck: SectionDeck, side: SectionSide) =>
    onChange([
      ...sections,
      {
        id: nextId(sections),
        name_th: `${deckName(deck, false)} ${sideName(side, false)}`,
        name_en: `${deckName(deck, true)} ${sideName(side, true).split(" ")[0]}`,
        deck,
        side,
        view: "",
        capacity: 24,
        table_step: 2,
        max_party: 10,
        seat_price: 0,
        sort_order: (sections.length + 1) * 10,
      },
    ]);

  return (
    <div className="rx-sections">
      <p>
        {t(
          "แต่ละโซนมีจำนวนที่นั่งจำกัด ลูกค้าบอกจำนวนคนและโซนที่ชอบ ระบบจัดโต๊ะขนาดพอดีกับกลุ่มให้จากที่นั่งของโซนนั้น ตัวเลขความจุต้องยืนยันกับลูกค้า (ผู้ว่าจ้าง) ตามจำนวนโต๊ะที่วางได้จริง",
          "Each section has a limited seat budget. A customer gives a party size and the area they prefer, and the system sets a table sized to the party from that section's seats. Confirm each capacity with the client, based on how many tables really fit.",
        )}
      </p>
      {sections.length === 0 && (
        <p role="status">
          {t("ยังไม่มีโซน เพิ่มโซนด้านล่าง", "No sections yet. Add one below.")}
        </p>
      )}
      {sections.map((c, i) => {
        const step = c.table_step || 1;
        const sample = Math.floor(c.capacity / (Math.ceil(4 / step) * step));
        return (
          <fieldset key={c.id} className="rx-admin-table rx-section" data-section={c.id}>
            <legend>
              {t("โซน", "Section")} {c.id}
            </legend>
            <label>
              {t("ชื่อ (ไทย)", "Name (Thai)")}
              <input
                value={c.name_th}
                maxLength={60}
                onChange={(e) => update(i, { name_th: e.target.value })}
              />
            </label>
            <label>
              {t("ชื่อ (อังกฤษ)", "Name (English)")}
              <input
                value={c.name_en}
                maxLength={60}
                onChange={(e) => update(i, { name_en: e.target.value })}
              />
            </label>
            <label>
              {t("ชั้น", "Deck")}
              <select
                value={c.deck}
                onChange={(e) => update(i, { deck: e.target.value as SectionDeck })}
              >
                {DECKS.map((d) => (
                  <option key={d} value={d}>
                    {deckName(d, en)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("ฝั่ง", "Side")}
              <select
                value={c.side}
                onChange={(e) => update(i, { side: e.target.value as SectionSide })}
              >
                {SIDES.map((d) => (
                  <option key={d} value={d}>
                    {sideName(d, en)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("วิว", "View")}
              <select
                value={c.view}
                onChange={(e) =>
                  update(i, { view: e.target.value as DynamicSection["view"] })
                }
              >
                {(["", "stage", "river", "city"] as const).map((v) => (
                  <option key={v} value={v}>
                    {viewName(v, en)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("จำนวนที่นั่งของโซน (1–400)", "Seats in this section (1–400)")}
              <input
                type="number"
                min={1}
                max={400}
                value={c.capacity}
                onChange={(e) => update(i, { capacity: Number(e.target.value) })}
              />
            </label>
            <label>
              {t("ขนาดโต๊ะ", "Table sizes")}
              <select
                value={c.table_step}
                onChange={(e) =>
                  update(i, { table_step: Number(e.target.value) as 1 | 2 })
                }
              >
                <option value={2}>
                  {t("โต๊ะเลขคู่ (2, 4, 6…)", "Even sizes only (2, 4, 6…)")}
                </option>
                <option value={1}>
                  {t("ทุกขนาด (1, 2, 3…)", "Any size (1, 2, 3…)")}
                </option>
              </select>
            </label>
            <label>
              {t("กลุ่มใหญ่สุดต่อการจอง (1–20)", "Largest party per booking (1–20)")}
              <input
                type="number"
                min={1}
                max={20}
                value={c.max_party}
                onChange={(e) => update(i, { max_party: Number(e.target.value) })}
              />
            </label>
            <label>
              {t("ราคาต่อที่นั่ง (บาท)", "Price per seat (THB)")}
              <input
                type="number"
                min={0}
                step="0.01"
                value={c.seat_price / 100}
                onChange={(e) =>
                  update(i, { seat_price: Math.round(Number(e.target.value) * 100) })
                }
              />
            </label>
            <p>
              {t(
                `ประมาณ ${sample} โต๊ะสำหรับกลุ่ม 4 คน`,
                `About ${sample} table(s) for parties of 4`,
              )}
            </p>
            <button
              type="button"
              onClick={() => onChange(sections.filter((_, j) => j !== i))}
            >
              {t("ลบโซน", "Remove section")}
            </button>
          </fieldset>
        );
      })}
      <div className="rx-layout-row">
        {DECKS.flatMap((d) =>
          (["starboard", "port"] as const).map((side) => (
            <button
              key={`${d}-${side}`}
              type="button"
              disabled={sections.length >= 24}
              onClick={() => add(d, side)}
            >
              {t("เพิ่มโซน", "Add")} {deckName(d, en)} · {sideName(side, en)}
            </button>
          )),
        )}
      </div>
    </div>
  );
}
