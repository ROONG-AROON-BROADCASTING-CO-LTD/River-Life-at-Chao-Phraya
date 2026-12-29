import type { Sailing } from "./cruises";
import { sectionMinX } from "./buffetSections";

/**
 * What is missing or wrong in a sailing before the server would refuse it. Mirrors
 * `validateSailing` in the API, so the admin sees each reason instead of one generic error.
 */
export function sailingProblems(draft: Sailing, en: boolean, now: Date = new Date()): string[] {
  const t = (th: string, english: string) => (en ? english : th);
  const out: string[] = [];
  const published = draft.status === "published";
  if (!draft.vessel_id) out.push(t("เลือกเรือ", "Choose a vessel."));
  if (!draft.title.trim()) out.push(t("ใส่ชื่อรอบเรือ", "Enter a sailing title."));
  if (draft.title.length > 240) out.push(t("ชื่อรอบเรือยาวเกิน 240 ตัวอักษร", "The title is longer than 240 characters."));
  if (draft.pier.length > 240) out.push(t("ชื่อท่าเรือยาวเกิน 240 ตัวอักษร", "The pier name is longer than 240 characters."));

  const tables = draft.tables ?? [];
  if (tables.length > 150) out.push(t("มีโต๊ะเกิน 150 โต๊ะ", "There are more than 150 tables."));
  const dynamic = draft.booking_mode === "dynamic";
  if (dynamic && tables.length > 0) out.push(t("รอบแบบปรับที่นั่งอัตโนมัติใช้โต๊ะแบบกำหนดเองไม่ได้", "A dynamic sailing cannot have fixed tables."));
  if (!dynamic && (draft.sections?.length ?? 0) > 0) out.push(t("รอบโต๊ะคงที่ใช้โซนแบบปรับอัตโนมัติไม่ได้", "A fixed sailing cannot have dynamic sections."));

  const seen = new Set<string>();
  const dupes = new Set<string>();
  const badSize: string[] = [];
  const noPrice: string[] = [];
  const badSeatPrice: string[] = [];
  const badId: string[] = [];
  const outside: string[] = [];
  for (const table of tables) {
    const id = table.id?.trim() ?? "";
    if (!id || id.length > 20 || id.includes(":")) badId.push(id || "?");
    if (seen.has(id)) dupes.add(id);
    seen.add(id);
    if (table.seats !== 2 && table.seats !== 4) badSize.push(id);
    if (!(table.price >= 1) || table.price > 100000000) noPrice.push(id);
    const seat = table.seat_price ?? 0;
    const extra = table.max_extra_seats ?? 0;
    if (seat < 0 || (extra > 0 && seat <= 0) || extra < 0 || extra > 10) badSeatPrice.push(id);
    const x = table.x ?? 0;
    const y = table.y ?? 0;
    if (x < 0 || x > 1000 || y < 0 || y > 580) outside.push(id);
    else if (published && (x < sectionMinX(table.section) || x > 800 || y < 110 || y > 470)) outside.push(id);
  }
  const list = (ids: string[]) => {
    const shown = ids.slice(0, 6).join(", ");
    return ids.length > 6 ? `${shown} … (+${ids.length - 6})` : shown;
  };
  if (badId.length) out.push(t(`รหัสโต๊ะต้องไม่ว่าง ไม่เกิน 20 ตัวอักษร และห้ามมี ":" (${list(badId)})`, `Table numbers must be 1–20 characters without ":" (${list(badId)}).`));
  if (dupes.size) out.push(t(`หมายเลขโต๊ะซ้ำกัน: ${list([...dupes])}`, `Duplicate table numbers: ${list([...dupes])}.`));
  if (badSize.length) out.push(t(`โต๊ะต้องมี 2 หรือ 4 ที่นั่งเท่านั้น: ${list(badSize)}`, `Tables must have 2 or 4 seats: ${list(badSize)}.`));
  if (noPrice.length) out.push(t(`ใส่ราคาโต๊ะ (0.01–1,000,000 บาท): ${list(noPrice)}`, `Enter a table price between 0.01 and 1,000,000 THB: ${list(noPrice)}.`));
  if (badSeatPrice.length) out.push(t(`ราคาต่อที่นั่ง/ที่นั่งเสริมไม่ถูกต้อง (ที่นั่งเสริมต้องมีราคาต่อที่นั่ง): ${list(badSeatPrice)}`, `Seat price or extra seats are not valid (extra seats need a seat price): ${list(badSeatPrice)}.`));
  if (outside.length) out.push(t(`โต๊ะอยู่นอกพื้นที่ผัง (X 200–800 หัวเรือ A เริ่ม 140, Y 110–470): ${list(outside)}`, `Tables outside the plan area (X 200–800, bow A from 140, Y 110–470): ${list(outside)}.`));

  const extras = draft.extras ?? [];
  if (extras.length > 50) out.push(t("มีเมนูเสริมเกิน 50 รายการ", "There are more than 50 extras."));
  const badExtra = extras.filter((e) => e.price < 0 || e.price > 100000000 || e.stock < 0 || e.stock > 10000).map((e) => e.name || "?");
  if (badExtra.length) out.push(t(`ราคาหรือจำนวนสต็อกของเมนูเสริมไม่ถูกต้อง: ${list(badExtra)}`, `Extra price or stock is out of range: ${list(badExtra)}.`));
  const unnamed = extras.filter((e) => !e.name.trim()).length;
  if (unnamed) out.push(t(`เมนูเสริม ${unnamed} รายการยังไม่มีชื่อ`, `${unnamed} extra(s) have no name.`));
  const noCategory = extras.filter((e) => e.name.trim() && !e.category).length;
  if (noCategory) out.push(t(`เมนูเสริม ${noCategory} รายการยังไม่เลือกหมวด`, `${noCategory} extra(s) have no category.`));
  if (published) {
    const free = extras.filter((e) => e.enabled && !(e.price >= 1)).map((e) => e.name || "?");
    if (free.length) out.push(t(`เมนูเสริมที่เปิดขายต้องมีราคา: ${list(free)}`, `Extras that are on sale need a price: ${list(free)}.`));

    if (!draft.verified) out.push(t("ติ๊ก “ยืนยันข้อมูลแล้ว” ก่อนเปิดรับจอง", "Tick “Details verified” before publishing."));
    const departure = draft.departure_at ? new Date(draft.departure_at) : null;
    const boarding = draft.boarding_at ? new Date(draft.boarding_at) : null;
    if (!departure) out.push(t("ใส่เวลาออกเรือ", "Enter the departure time."));
    else if (departure <= now) out.push(t("เวลาออกเรือต้องเป็นเวลาในอนาคต", "The departure time must be in the future."));
    if (!boarding) out.push(t("ใส่เวลาขึ้นเรือ", "Enter the boarding time."));
    else if (departure && boarding > departure) out.push(t("เวลาขึ้นเรือต้องไม่เกินเวลาออกเรือ", "Boarding must not be after departure."));
    if (!draft.pier.trim()) out.push(t("ใส่ท่าเรือ", "Enter the pier."));
    if (!dynamic && tables.length === 0) out.push(t("ยังไม่มีโต๊ะ: โหลดเทมเพลตผังโต๊ะหรือเพิ่มโต๊ะก่อนเปิดรับจอง", "No tables yet: load a layout template or add tables before publishing."));
  }
  return out;
}
