import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../../data/api";
import { sailingDate, type Sailing, type Vessel } from "../../data/cruises";
import type { Language } from "../../data/i18n";
import AdminSeatingEditor from "./AdminSeatingEditor";
import { TABLE_SIZES, isTableSize } from "../../data/buffetSections";
import { sailingProblems } from "../../data/sailingChecks";
import DynamicSectionsEditor from "./DynamicSectionsEditor";
import MenuLibrary, { ImagePicker, type LibraryItem } from "./MenuLibrary";
import MenuCategoryManager from "./MenuCategoryManager";
import { builtinCategories, type MenuCategory } from "./menuCategories";
const fresh = (): Sailing => ({
  id: "",
  vessel_id: "unicorn",
  title: "",
  departure_at: null,
  boarding_at: null,
  pier: "",
  status: "draft",
  revision: 0,
  tables: [],
  verified: false,
  extras: [],
  concert: { title: "", artists: [], description: "" },
  booking_mode: "fixed",
  sections: [],
});
// Keeps what the admin is typing (including trailing commas) while the sailing
// stores a clean list.
function ArtistsInput({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string[];
  onChange: (artists: string[]) => void;
}) {
  const [text, setText] = useState(value.join(", "));
  return (
    <input
      id={id}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(
          e.target.value
            .split(",")
            .map((name) => name.trim())
            .filter(Boolean)
            .slice(0, 12),
        );
      }}
    />
  );
}
const localDate = (v: string | null) =>
  v
    ? new Date(new Date(v).getTime() + 7 * 3600000).toISOString().slice(0, 16)
    : "";
const isoDate = (v: string) =>
  v ? new Date(`${v}:00+07:00`).toISOString() : null;
export default function CruiseAdmin({ language }: { language: Language }) {
  const en = language === "en";
  const [boats, setBoats] = useState<Vessel[]>([]),
    [items, setItems] = useState<Sailing[]>([]),
    [draft, setDraft] = useState<Sailing>(fresh),
    [error, setError] = useState(""),
    [saveError, setSaveError] = useState(""),
    [showProblems, setShowProblems] = useState(false),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [selectedTable, setSelectedTable] = useState<number | null>(null),
    [libraryKey, setLibraryKey] = useState(0),
    [categories, setCategories] = useState<MenuCategory[]>(builtinCategories),
    [baseline, setBaseline] = useState(() => JSON.stringify(fresh()));
  const dirty = JSON.stringify(draft) !== baseline;
  const dynamicMode = draft.booking_mode === "dynamic";
  // A sailing sells fixed tables or sections, so switching clears the other list.
  function switchMode(next: "fixed" | "dynamic") {
    if ((draft.booking_mode ?? "fixed") === next) return;
    const losing =
      next === "dynamic" ? draft.tables.length : (draft.sections ?? []).length;
    if (
      losing > 0 &&
      !window.confirm(
        en
          ? `Switching removes the ${losing} ${next === "dynamic" ? "table(s)" : "section(s)"} entered so far. Continue?`
          : `การสลับระบบจะลบ${next === "dynamic" ? "โต๊ะ" : "โซน"}ที่กรอกไว้ ${losing} รายการ ต้องการดำเนินการต่อหรือไม่?`,
      )
    )
      return;
    setSelectedTable(null);
    setDraft((previous) => ({
      ...previous,
      booking_mode: next,
      tables: next === "dynamic" ? [] : previous.tables,
      sections: next === "fixed" ? [] : (previous.sections ?? []),
    }));
  }
  // Switching sailings with unsaved edits would silently throw them away.
  function openSailing(next: Sailing) {
    if (
      dirty &&
      !window.confirm(
        en
          ? "You have unsaved changes. Discard them?"
          : "มีการแก้ไขที่ยังไม่ได้บันทึก ต้องการทิ้งการแก้ไขหรือไม่?",
      )
    )
      return;
    setDraft(next);
    setBaseline(JSON.stringify(next));
    setSelectedTable(null);
    setMessage("");
    setError("");
  }
  const statusLabel = (status: string) =>
    status === "published"
      ? en
        ? "Open for booking"
        : "เปิดรับจอง"
      : status === "closed"
        ? en
          ? "Closed"
          : "ปิดรับจอง"
        : en
          ? "Draft"
          : "ฉบับร่าง";
  const jump = (id: string) =>
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  const loadCategories = () =>
    api<MenuCategory[]>("/dashboard/admin/menu-categories?archived=1")
      .then(setCategories)
      .catch(() =>
        setError(
          en ? "Unable to load menu categories." : "โหลดหมวดหมู่เมนูไม่ได้",
        ),
      );
  useEffect(() => {
    void loadCategories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [en]);
  async function load() {
    const [b, s] = await Promise.all([
      api<Vessel[]>("/cruises"),
      api<Sailing[]>("/dashboard/admin/cruises/sailings"),
    ]);
    setBoats(b.filter((boat) => boat.id === "unicorn"));
    setItems(s.filter((sailing) => sailing.vessel_id === "unicorn"));
  }
  useEffect(() => {
    void load().catch(() =>
      setError(
        en
          ? "Unable to load sailing management."
          : "โหลดข้อมูลจัดการรอบเรือไม่ได้",
      ),
    );
  }, [en]);
  const problems = sailingProblems(draft, en);
  const showList = showProblems && problems.length > 0;
  const problemBox = useRef<HTMLDivElement>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaveError("");
    setMessage("");
    // Say what is missing, next to the Save button, instead of waiting for the server's refusal.
    if (problems.length > 0) {
      setShowProblems(true);
      requestAnimationFrame(() => problemBox.current?.scrollIntoView({ block: "center", behavior: "smooth" }));
      return;
    }
    setShowProblems(false);
    setBusy(true);
    try {
      const saved = await api<Sailing>("/dashboard/admin/cruises/sailings", {
        method: "POST",
        body: JSON.stringify(draft),
      });
      setDraft(saved);
      setBaseline(JSON.stringify(saved));
      await load();
      setMessage(en ? "Saved to database." : "บันทึกลงฐานข้อมูลแล้ว");
    } catch (e) {
      setSaveError(
        e instanceof ApiError && e.status === 409
          ? en
            ? "Someone changed this sailing since you opened it, or it already has reservations (a sailing with reservations cannot be edited). Reload the page and check before trying again."
            : "รอบนี้ถูกแก้ไขโดยคนอื่นหลังจากคุณเปิดหน้านี้ หรือมีผู้จองแล้ว (รอบที่มีรายการจองแก้ไขไม่ได้) กรุณารีโหลดหน้าและตรวจสอบก่อนบันทึกอีกครั้ง"
          : e instanceof Error
            ? e.message
            : en
              ? "Save failed"
              : "บันทึกไม่สำเร็จ",
      );
      requestAnimationFrame(() => problemBox.current?.scrollIntoView({ block: "center", behavior: "smooth" }));
    } finally {
      setBusy(false);
    }
  }
  async function saveToLibrary(item: NonNullable<Sailing["extras"]>[number]) {
    setError("");
    setMessage("");
    try {
      await api("/dashboard/admin/menu-items", {
        method: "POST",
        body: JSON.stringify({
          id: "",
          name: item.name,
          description: item.description,
          category: item.category,
          image: item.image,
          default_price: item.price,
        }),
      });
      setLibraryKey((key) => key + 1);
      setMessage(en ? "Saved to the menu library." : "บันทึกเข้าคลังเมนูแล้ว");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save to library");
    }
  }
  // Tables are 2-seat or 4-seat only.
  const addTable = (seats: number) =>
    setDraft((previous) => ({
      ...previous,
      tables: [
        ...previous.tables,
        { id: "", deck: "upper", seats, price: 0, available: true },
      ],
    }));
  const addFromLibrary = (item: LibraryItem) =>
    setDraft((previous) => ({
      ...previous,
      extras: [
        ...(previous.extras ?? []),
        {
          id: crypto.randomUUID(),
          name: item.name,
          category: item.category,
          description: item.description,
          image: item.image,
          price: item.default_price,
          stock: 0,
          remaining: 0,
          enabled: false,
        },
      ],
    }));
  return (
    <section className="rx-admin">
      <h2>{en ? "Manage vessels & sailings" : "จัดการเรือและรอบเดินทาง"}</h2>
      <p>
        {en
          ? "New sailings are drafts. Publish only verified dates, prices and seating plans. Set whole-table and individual-chair prices separately. All times are Bangkok time."
          : "รอบใหม่เป็นฉบับร่าง เปิดรับจองเมื่อวัน ราคา และผังโต๊ะยืนยันแล้วเท่านั้น ราคาต่อโต๊ะเต็ม ทุกเวลาเป็นเวลาไทย"}
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <div className="rx-admin-layout">
        <div>
          <button
            type="button"
            className="rx-primary"
            onClick={() => openSailing(fresh())}
          >
            + {en ? "New sailing (draft)" : "สร้างรอบใหม่ (ฉบับร่าง)"}
          </button>
          {items.length === 0 && (
            <p>{en ? "No sailings yet" : "ยังไม่มีรอบเดินทาง"}</p>
          )}
          {items.map((s) => (
            <button
              className="rx-admin-item"
              key={s.id}
              aria-current={draft.id === s.id ? "true" : undefined}
              onClick={() => openSailing(s)}
            >
              <strong>{s.title}</strong>
              <span className={`rx-badge rx-badge-${s.status}`}>
                {statusLabel(s.status)}
              </span>
              <small>{sailingDate(s.departure_at, en)}</small>
            </button>
          ))}
        </div>
        <form onSubmit={save} noValidate>
          <nav
            className="rx-steps"
            aria-label={en ? "Sailing steps" : "ขั้นตอน"}
          >
            {[
              ["rx-step-basics", en ? "Details" : "รายละเอียด"],
              ["rx-step-seating", en ? "Seating & prices" : "ผังโต๊ะและราคา"],
              ["rx-step-menu", en ? "Menu & extras" : "เมนูเสริม"],
              ["rx-step-publish", en ? "Review & publish" : "ตรวจและเปิดขาย"],
            ].map(([id, label], index) => (
              <button type="button" key={id} onClick={() => jump(id)}>
                <span>{index + 1}</span>
                {label}
              </button>
            ))}
          </nav>
          <section className="rx-step" id="rx-step-basics">
            <h3>
              <span className="rx-step-num">1</span>
              {draft.id
                ? en
                  ? "Sailing details"
                  : "รายละเอียดรอบเรือ"
                : en
                  ? "New sailing details"
                  : "รายละเอียดรอบเรือใหม่"}
            </h3>
            <label htmlFor="admin-vessel">{en ? "Vessel" : "เรือ"}</label>
            <select
              id="admin-vessel"
              value={draft.vessel_id}
              onChange={(e) =>
                setDraft({ ...draft, vessel_id: e.target.value })
              }
            >
              {boats.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <label htmlFor="admin-title">
              {en ? "Sailing title" : "ชื่อรอบเดินทาง"}
            </label>
            <input
              id="admin-title"
              required
              maxLength={240}
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
            <label htmlFor="admin-departure">
              {en ? "Departure (Bangkok)" : "วันและเวลาออกเรือ (ไทย)"}
            </label>
            <input
              id="admin-departure"
              type="datetime-local"
              value={localDate(draft.departure_at)}
              onChange={(e) =>
                setDraft({ ...draft, departure_at: isoDate(e.target.value) })
              }
            />
            <label htmlFor="admin-boarding">
              {en ? "Boarding (Bangkok)" : "วันและเวลาขึ้นเรือ (ไทย)"}
            </label>
            <input
              id="admin-boarding"
              type="datetime-local"
              value={localDate(draft.boarding_at)}
              onChange={(e) =>
                setDraft({ ...draft, boarding_at: isoDate(e.target.value) })
              }
            />
            <label htmlFor="admin-pier">
              {en ? "Departure pier" : "ท่าเรือ / จุดขึ้นเรือ"}
            </label>
            <input
              id="admin-pier"
              maxLength={240}
              value={draft.pier}
              onChange={(e) => setDraft({ ...draft, pier: e.target.value })}
            />
            <label htmlFor="admin-sailing-status">
              {en ? "Publication status" : "สถานะรอบ"}
            </label>
            <select
              id="admin-sailing-status"
              value={draft.status}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  status: e.target.value as Sailing["status"],
                })
              }
            >
              <option value="draft">
                {en ? "Draft — hidden" : "ฉบับร่าง — ยังไม่แสดงให้ลูกค้าจอง"}
              </option>
              <option value="published">
                {en
                  ? "Open for temporary reservations"
                  : "เปิดรับสำรองโต๊ะชั่วคราว"}
              </option>
              <option value="closed">{en ? "Closed" : "ปิดรับจอง"}</option>
            </select>
            <fieldset className="rx-concert">
              <legend>
                {en ? "Concert on board (optional)" : "คอนเสิร์ตบนเรือ (ถ้ามี)"}
              </legend>
              <p>
                {en
                  ? "Leave empty if there is no concert. Customers see this on the booking page."
                  : "ไม่มีคอนเสิร์ตให้เว้นว่าง ลูกค้าจะเห็นข้อมูลนี้ในหน้าจอง"}
              </p>
              <label htmlFor="admin-concert-title">
                {en ? "Concert title" : "ชื่อคอนเสิร์ต"}
              </label>
              <input
                id="admin-concert-title"
                maxLength={120}
                value={draft.concert?.title ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    concert: {
                      title: e.target.value,
                      artists: draft.concert?.artists ?? [],
                      description: draft.concert?.description ?? "",
                    },
                  })
                }
              />
              <label htmlFor="admin-concert-artists">
                {en ? "Artists (comma separated)" : "ศิลปิน (คั่นด้วยจุลภาค)"}
              </label>
              <ArtistsInput
                key={draft.id || "new"}
                id="admin-concert-artists"
                value={draft.concert?.artists ?? []}
                onChange={(artists) =>
                  setDraft({
                    ...draft,
                    concert: {
                      title: draft.concert?.title ?? "",
                      artists,
                      description: draft.concert?.description ?? "",
                    },
                  })
                }
              />
              <label htmlFor="admin-concert-description">
                {en ? "About the concert" : "รายละเอียดคอนเสิร์ต"}
              </label>
              <textarea
                id="admin-concert-description"
                maxLength={2000}
                value={draft.concert?.description ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    concert: {
                      title: draft.concert?.title ?? "",
                      artists: draft.concert?.artists ?? [],
                      description: e.target.value,
                    },
                  })
                }
              />
            </fieldset>
          </section>
          <section className="rx-step" id="rx-step-seating">
            <h3>
              <span className="rx-step-num">2</span>
              {en ? "Confirmed table plan" : "ผังโต๊ะที่ยืนยันแล้ว"}
            </h3>
            <div className="bp-mode" role="group" aria-label={en ? "Booking system" : "ระบบการจอง"}>
              {(["fixed", "dynamic"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={(draft.booking_mode ?? "fixed") === value}
                  onClick={() => switchMode(value)}
                >
                  <strong>
                    {value === "fixed"
                      ? en ? "Fixed tables" : "โต๊ะคงที่ (ระบบเดิม)"
                      : en ? "Dynamic sections" : "โซนแบบไดนามิก (ระบบใหม่)"}
                  </strong>
                  <small>
                    {value === "fixed"
                      ? en
                        ? "Place each table on the plan; customers pick tables or chairs."
                        : "วางโต๊ะแต่ละตัวบนผัง ลูกค้าเลือกโต๊ะหรือเก้าอี้เอง"
                      : en
                        ? "Set seats per section; customers enter party size and preferences."
                        : "กำหนดจำนวนที่นั่งต่อโซน ลูกค้าใส่จำนวนคนและความต้องการ ระบบจัดโต๊ะให้"}
                  </small>
                </button>
              ))}
            </div>
            {dynamicMode && (
              <DynamicSectionsEditor
                sections={draft.sections ?? []}
                en={en}
                onChange={(sections) =>
                  setDraft((previous) => ({ ...previous, sections }))
                }
              />
            )}
            {!dynamicMode && (<>
            <p>
              {en
                ? "Do not enter estimated tables as confirmed inventory."
                : "กรอกเฉพาะโต๊ะที่ยืนยันแล้ว ไม่ใช้จำนวนโต๊ะประมาณการเปิดรับจอง"}
            </p>
            <p>
              {en
                ? "Sections (A1–D2) are set up once on the "
                : "โซน (A1–D2) จัดครั้งเดียวที่หน้า "}
              <a href="#layouts" target="_blank" rel="noopener">
                {en ? "Section layouts page" : "ผังโซนเรือ"}
              </a>
              {en
                ? " and saved as a template. Load it below under \"Layout templates\", then adjust single tables here if this sailing differs."
                : " แล้วบันทึกเป็นเทมเพลต โหลดมาใช้ที่ \"เทมเพลตผังโต๊ะ\" ด้านล่าง และแก้เฉพาะโต๊ะของรอบนี้ได้ที่นี่"}
            </p>
            <AdminSeatingEditor
              onReplaceTables={(tables) => {
                setSelectedTable(null);
                setDraft((previous) => ({ ...previous, tables }));
              }}
              tables={draft.tables}
              language={language}
              selected={selectedTable}
              onSelect={setSelectedTable}
              onMove={(index, x, y) =>
                setDraft((previous) => ({
                  ...previous,
                  tables: previous.tables.map((v, j) =>
                    j === index ? { ...v, x, y } : v,
                  ),
                }))
              }
            />
            {draft.tables.map((t, i) => (
              <fieldset
                key={i}
                id={`rx-admin-table-${i}`}
                className={`rx-admin-table${selectedTable === i ? " is-selected" : ""}`}
              >
                <legend>
                  {en ? "Table" : "โต๊ะ"} {i + 1}
                </legend>
                <label>
                  {en ? "Plan X (200–800)" : "ตำแหน่ง X ในผัง (200–800)"}
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={t.x ?? 0}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tables: draft.tables.map((v, j) =>
                          j === i ? { ...v, x: Number(e.target.value) } : v,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  {en ? "Plan Y (110–470)" : "ตำแหน่ง Y ในผัง (110–470)"}
                  <input
                    type="number"
                    min={0}
                    max={580}
                    value={t.y ?? 0}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tables: draft.tables.map((v, j) =>
                          j === i ? { ...v, y: Number(e.target.value) } : v,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  {en ? "ID" : "หมายเลข"}
                  <input
                    required
                    aria-label={`Table ${i + 1} ID`}
                    maxLength={20}
                    value={t.id}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tables: draft.tables.map((v, j) =>
                          j === i ? { ...v, id: e.target.value } : v,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  {en ? "Deck" : "ชั้น"}
                  <select
                    aria-label={`Table ${i + 1} deck`}
                    value={t.deck}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tables: draft.tables.map((v, j) =>
                          j === i
                            ? {
                                ...v,
                                deck: e.target.value as "upper" | "lower",
                              }
                            : v,
                        ),
                      })
                    }
                  >
                    <option value="upper">{en ? "Upper" : "ชั้นบน"}</option>
                    <option value="lower">{en ? "Lower" : "ชั้นล่าง"}</option>
                  </select>
                </label>
                <label>
                  {en ? "Seats" : "ที่นั่ง"}
                  <select
                    aria-label={`Table ${i + 1} seats`}
                    required
                    value={t.seats}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tables: draft.tables.map((v, j) =>
                          j === i ? { ...v, seats: Number(e.target.value) } : v,
                        ),
                      })
                    }
                  >
                    {!isTableSize(t.seats) && (
                      <option value={t.seats} disabled>
                        {t.seats} {en ? "(not sold: choose 2 or 4)" : "(ขายไม่ได้ เลือก 2 หรือ 4)"}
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
                  {en
                    ? "THB / chair (0 disables individual booking)"
                    : "บาท / เก้าอี้ (0 = ยังไม่เปิดจองรายเก้าอี้)"}
                  <input
                    aria-label={`Table ${i + 1} seat price`}
                    type="number"
                    min={0}
                    max={1000000}
                    step={0.01}
                    value={(t.seat_price ?? 0) / 100}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tables: draft.tables.map((v, j) =>
                          j === i
                            ? {
                                ...v,
                                seat_price: Math.round(
                                  Number(e.target.value) * 100,
                                ),
                              }
                            : v,
                        ),
                      })
                    }
                  />
                </label>
                <label className="rx-check">
                  <input
                    type="checkbox"
                    aria-label={`Table ${i + 1} allow extra seats`}
                    disabled={(t.seat_price ?? 0) <= 0}
                    checked={(t.max_extra_seats ?? 0) > 0}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tables: draft.tables.map((v, j) =>
                          j === i
                            ? {
                                ...v,
                                max_extra_seats: e.target.checked ? 2 : 0,
                              }
                            : v,
                        ),
                      })
                    }
                  />
                  {(t.seat_price ?? 0) > 0
                    ? en
                      ? "Customers may add extra seats at this table"
                      : "ลูกค้าเพิ่มที่นั่งที่โต๊ะนี้ได้"
                    : en
                      ? "Extra seats: set a chair price first"
                      : "เพิ่มที่นั่งไม่ได้: ตั้งราคาเก้าอี้ก่อน"}
                </label>
                {(t.max_extra_seats ?? 0) > 0 && (
                  <label>
                    {en
                      ? "Most extra seats (each costs the chair price)"
                      : "เพิ่มได้สูงสุดกี่ที่นั่ง (คิดตามราคาเก้าอี้)"}
                    <input
                      aria-label={`Table ${i + 1} max extra seats`}
                      type="number"
                      min={1}
                      max={10}
                      value={t.max_extra_seats ?? 0}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          tables: draft.tables.map((v, j) =>
                            j === i
                              ? {
                                  ...v,
                                  max_extra_seats: Math.min(
                                    10,
                                    Math.max(1, Number(e.target.value)),
                                  ),
                                }
                              : v,
                          ),
                        })
                      }
                    />
                  </label>
                )}
                <label>
                  {en ? "THB / table" : "บาท / โต๊ะ"}
                  <input
                    aria-label={`Table ${i + 1} price`}
                    type="number"
                    required
                    min={0.01}
                    max={1000000}
                    step={0.01}
                    value={t.price / 100 || ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tables: draft.tables.map((v, j) =>
                          j === i
                            ? {
                                ...v,
                                price: Math.round(Number(e.target.value) * 100),
                              }
                            : v,
                        ),
                      })
                    }
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      tables: draft.tables.filter((_, j) => j !== i),
                    })
                  }
                >
                  {en ? "Remove" : "ลบโต๊ะ"}
                </button>
              </fieldset>
            ))}
            <div className="rx-add-table">
              <button
                type="button"
                disabled={draft.tables.length >= 150}
                onClick={() => addTable(4)}
              >
                {en ? "Add table" : "เพิ่มโต๊ะ"}
              </button>
              <button
                type="button"
                disabled={draft.tables.length >= 150}
                onClick={() => addTable(2)}
              >
                {en ? "Add 2-seat table" : "เพิ่มโต๊ะ 2 ที่นั่ง"}
              </button>
            </div>
            </>)}
          </section>
          <section className="rx-step" id="rx-step-menu">
            <h3>
              <span className="rx-step-num">3</span>
              {en ? "Optional extras" : "บริการเสริมเพิ่มเติม"}
            </h3>
            <p>
              {en
                ? "Amounts are additional to the included buffet. Disabled items stay hidden."
                : "ราคาเพิ่มเติมจากบุฟเฟ่ต์ รายการที่ยังไม่เปิดใช้จะไม่แสดงให้ลูกค้าเลือก"}
            </p>
            <MenuCategoryManager
              language={language}
              categories={categories}
              onChanged={() => {
                void loadCategories();
                setLibraryKey((key) => key + 1);
              }}
            />
            <MenuLibrary
              language={language}
              categories={categories}
              refreshKey={libraryKey}
              alreadyAdded={(entry) =>
                (draft.extras ?? []).some(
                  (x) =>
                    x.category === entry.category &&
                    x.name.trim().toLowerCase() ===
                      entry.name.trim().toLowerCase(),
                )
              }
              onAdd={addFromLibrary}
            />
            {(draft.extras ?? []).map((item, index) => {
              const update = (change: Partial<typeof item>) =>
                setDraft({
                  ...draft,
                  extras: draft.extras?.map((v, i) =>
                    i === index ? { ...v, ...change } : v,
                  ),
                });
              return (
                <fieldset className="rx-extra-editor" key={item.id}>
                  <legend>
                    {en ? "Extra" : "บริการเสริม"} {index + 1}
                  </legend>
                  <label>
                    {en ? "Name" : "ชื่อรายการ"}
                    <input
                      required
                      maxLength={60}
                      value={item.name}
                      onChange={(e) => update({ name: e.target.value })}
                    />
                  </label>
                  <label>
                    {en ? "Category" : "หมวดหมู่"}
                    <select
                      value={item.category}
                      onChange={(e) => update({ category: e.target.value })}
                    >
                      {categories
                        .filter((c) => !c.archived || c.id === item.category)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {en ? c.name_en : c.name_th}
                            {c.archived
                              ? ` (${en ? "hidden" : "ซ่อนไว้"})`
                              : ""}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    {en ? "Description" : "รายละเอียด"}
                    <textarea
                      maxLength={300}
                      value={item.description}
                      onChange={(e) => update({ description: e.target.value })}
                    />
                  </label>
                  <label>
                    {en ? "THB / item" : "บาท / รายการ"}
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      step={0.01}
                      value={item.price / 100}
                      onChange={(e) =>
                        update({
                          price: Math.round(Number(e.target.value) * 100),
                        })
                      }
                    />
                  </label>
                  <label>
                    {en ? "Available quantity" : "จำนวนที่เปิดขาย"}
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={item.stock}
                      onChange={(e) =>
                        update({ stock: Number(e.target.value) })
                      }
                    />
                  </label>
                  <ImagePicker
                    value={item.image}
                    name={item.name}
                    language={language}
                    onChange={(image) => update({ image })}
                  />
                  <label className="rx-check">
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(e) => update({ enabled: e.target.checked })}
                    />
                    {en ? "Enable item" : "เปิดใช้รายการนี้"}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        extras: draft.extras?.filter((_, i) => i !== index),
                      })
                    }
                  >
                    {en ? "Remove extra" : "ลบบริการเสริม"}
                  </button>
                  <button
                    type="button"
                    disabled={!item.name.trim()}
                    onClick={() => void saveToLibrary(item)}
                  >
                    {en ? "Save to menu library" : "บันทึกเข้าคลังเมนู"}
                  </button>
                </fieldset>
              );
            })}
            <button
              type="button"
              disabled={(draft.extras?.length ?? 0) >= 50}
              onClick={() =>
                setDraft({
                  ...draft,
                  extras: [
                    ...(draft.extras ?? []),
                    {
                      id: crypto.randomUUID(),
                      name: "",
                      category: "food",
                      description: "",
                      image: "",
                      price: 0,
                      stock: 0,
                      remaining: 0,
                      enabled: false,
                    },
                  ],
                })
              }
            >
              {en ? "Add extra" : "เพิ่มบริการเสริม"}
            </button>
          </section>
          <section className="rx-step" id="rx-step-publish">
            <h3>
              <span className="rx-step-num">4</span>
              {en ? "Review & publish" : "ตรวจและเปิดขาย"}
            </h3>
            <ul
              className="rx-checklist"
              aria-label={en ? "Readiness" : "ความพร้อม"}
            >
              {[
                [!!draft.title.trim(), en ? "Title entered" : "ใส่ชื่อรอบแล้ว"],
                [
                  !!draft.departure_at,
                  en ? "Departure time set" : "ตั้งเวลาออกเรือแล้ว",
                ],
                [!!draft.pier.trim(), en ? "Pier entered" : "ใส่ท่าเรือแล้ว"],
                dynamicMode
                  ? [
                      (draft.sections ?? []).length > 0 &&
                        (draft.sections ?? []).every((c) => c.seat_price > 0),
                      en
                        ? `${(draft.sections ?? []).length} priced section(s)`
                        : `มี ${(draft.sections ?? []).length} โซนที่ตั้งราคาแล้ว`,
                    ]
                  : [
                      draft.tables.length > 0,
                      en
                        ? `${draft.tables.length} table(s) on the plan`
                        : `มี ${draft.tables.length} โต๊ะในผัง`,
                    ],
                [
                  !!draft.verified,
                  en ? "Details verified" : "ยืนยันข้อมูลแล้ว",
                ],
              ].map(([ok, label]) => (
                <li key={String(label)} className={ok ? "is-done" : ""}>
                  <span aria-hidden="true">{ok ? "✓" : "○"}</span>
                  {label}
                </li>
              ))}
            </ul>
            <label className="rx-check">
              <input
                type="checkbox"
                checked={draft.verified ?? false}
                onChange={(e) =>
                  setDraft({ ...draft, verified: e.target.checked })
                }
              />
              {en
                ? "I verified this sailing's dates, pier, table plan, prices and extras. Required before publication."
                : "ยืนยันว่าตรวจสอบวัน ท่าเรือ ผังโต๊ะ ราคา และเมนูเสริมแล้ว (จำเป็นก่อนเปิดรับจอง)"}
            </label>
            <p>
              {en
                ? "Sailings with reservations cannot be edited. Omise currently uses Sandbox only."
                : "รอบที่มีรายการสำรองแล้วจะแก้ข้อมูลไม่ได้ ช่องทาง Omise ปัจจุบันใช้ Sandbox เท่านั้น"}
            </p>
          </section>
          {(showList || saveError) && (
            <div ref={problemBox} role="alert" className="rx-save-problems">
              <strong>
                {showList
                  ? en
                    ? `Fix ${problems.length} thing(s) before saving:`
                    : `แก้ ${problems.length} รายการก่อนบันทึก:`
                  : en
                    ? "The sailing could not be saved:"
                    : "บันทึกรอบเรือไม่สำเร็จ:"}
              </strong>
              {showList ? (
                <ul>
                  {problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              ) : (
                <p>{saveError}</p>
              )}
            </div>
          )}
          <div className="rx-savebar">
            <span role="status" className={dirty ? "is-dirty" : ""}>
              {dirty
                ? en
                  ? "Unsaved changes"
                  : "มีการแก้ไขที่ยังไม่บันทึก"
                : en
                  ? "All changes saved"
                  : "บันทึกแล้ว"}
            </span>
            <button className="rx-primary" disabled={busy} type="submit">
              {busy
                ? en
                  ? "Saving…"
                  : "กำลังบันทึก…"
                : en
                  ? "Save sailing"
                  : "บันทึกรอบเรือ"}
            </button>
            {draft.id && draft.status !== "closed" && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError("");
                  try {
                    await api(
                      `/dashboard/admin/cruises/sailings/${draft.id}/close`,
                      {
                        method: "POST",
                        body: JSON.stringify({ revision: draft.revision }),
                      },
                    );
                    setDraft({
                      ...draft,
                      status: "closed",
                      revision: draft.revision + 1,
                    });
                    setBaseline((previous) =>
                      JSON.stringify({
                        ...JSON.parse(previous),
                        status: "closed",
                        revision: draft.revision + 1,
                      }),
                    );
                    await load();
                    setMessage(
                      en
                        ? "Closed to new reservations."
                        : "ปิดรับการสำรองใหม่แล้ว",
                    );
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : "Unable to close",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {en ? "Close to new reservations" : "ปิดรับการสำรองใหม่"}
              </button>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}
