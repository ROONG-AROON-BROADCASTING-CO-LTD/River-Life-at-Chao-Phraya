import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Music2,
  Ticket,
} from "lucide-react";
import { api, money } from "../../data/api";
import {
  cruiseDisplayText,
  sailingDate,
  type Sailing,
} from "../../data/cruises";
import type { Language } from "../../data/i18n";
import { availabilityOf } from "./UpcomingCruises";

const TZ = "Asia/Bangkok";
// YYYY-MM-DD in Bangkok time, so a late sailing never lands on the wrong day.
const dayKey = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
const monthOf = (key: string) => ({
  y: Number(key.slice(0, 4)),
  m: Number(key.slice(5, 7)) - 1,
});

export default function SailingCalendar({
  language,
  onBook,
}: {
  language: Language;
  onBook: (sailingId: string) => void;
}) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const [sailings, setSailings] = useState<Sailing[] | null>(null);
  const [error, setError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<{ y: number; m: number } | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api<Sailing[]>("/sailings?vessel=unicorn")
        .then((data) => {
          if (!alive) return;
          setSailings(
            data
              .filter((s) => s.departure_at)
              .sort(
                (a, b) =>
                  Date.parse(a.departure_at!) - Date.parse(b.departure_at!),
              ),
          );
          setError(false);
        })
        .catch(() => alive && setError(true));
    void load();
    const timer = setInterval(load, 60000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const byDay = useMemo(() => {
    const map = new Map<string, Sailing[]>();
    for (const s of sailings ?? []) {
      const key = dayKey(s.departure_at!);
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return map;
  }, [sailings]);

  // Default: the next upcoming sailing, otherwise the latest one.
  const selected =
    sailings && sailings.length
      ? (sailings.find((s) => s.id === selectedId) ??
        sailings.find((s) => Date.parse(s.departure_at!) >= Date.now()) ??
        sailings[sailings.length - 1])
      : null;
  const todayKey = dayKey(new Date().toISOString());
  const base = monthOf(selected ? dayKey(selected.departure_at!) : todayKey);
  const shown = view ?? base;
  const { y, m } = shown;

  const years = [
    ...new Set([
      new Date().getFullYear(),
      y,
      ...(sailings ?? []).map((s) => monthOf(dayKey(s.departure_at!)).y),
    ]),
  ].sort((a, b) => a - b);
  const locale = en ? "en-GB" : "th-TH";
  const monthName = (index: number, short = false) =>
    new Intl.DateTimeFormat(locale, {
      month: short ? "short" : "long",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, index, 1)));
  const displayYear = en ? y : y + 543;
  const weekdays = en
    ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    : ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
  const blanks = new Date(Date.UTC(y, m, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: blanks }, () => null),
    ...Array.from({ length: days }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);
  const keyOf = (day: number) =>
    `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const monthsWithSailings = new Set(
    (sailings ?? [])
      .map((s) => dayKey(s.departure_at!))
      .filter((key) => Number(key.slice(0, 4)) === y)
      .map((key) => monthOf(key).m),
  );

  const choose = (s: Sailing) => {
    setSelectedId(s.id);
    setView(monthOf(dayKey(s.departure_at!)));
  };
  const selectedKey = selected ? dayKey(selected.departure_at!) : null;
  const avail = selected ? availabilityOf(selected) : null;
  const soldOut = avail ? avail.left <= 0 : false;

  return (
    <section
      id="cruise-calendar"
      data-home-section="calendar"
      className="culture-calendar culture-container"
      aria-labelledby="culture-calendar-title"
    >
      <div className="culture-section-heading">
        <div>
          <h2 id="culture-calendar-title">
            {t("เลือกรอบล่องเรือของคุณ", "Find your sailing")}
          </h2>
          <p>
            {t(
              "ทุกรอบล่องเรือมีคอนเสิร์ตบนเรือ เลือกวันในปฏิทินหรือรอบจากรายการด้านล่างเพื่อดูรายละเอียด",
              "Every sailing includes an on-board concert. Pick a date or a sailing below to see its details.",
            )}
          </p>
        </div>
        <label className="culture-year">
          <span className="culture-sr-only">
            {t("ปีของตารางงาน", "Schedule year")}
          </span>
          <select
            value={y}
            onChange={(e) => setView({ y: Number(e.target.value), m })}
          >
            {years.map((value) => (
              <option key={value} value={value}>
                {en ? value : value + 543}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div
        className="culture-months"
        role="group"
        aria-label={t("เลือกเดือน", "Choose a month")}
      >
        {Array.from({ length: 12 }, (_, index) => (
          <button
            key={index}
            type="button"
            className={m === index ? "active" : ""}
            aria-pressed={m === index}
            onClick={() => setView({ y, m: index })}
          >
            {monthName(index, true)}
            {monthsWithSailings.has(index) ? (
              <span
                className="culture-event-dot"
                aria-label={t("มีรอบล่องเรือ", "Has sailings")}
              />
            ) : null}
          </button>
        ))}
      </div>
      {!sailings && !error && (
        <p className="culture-caption" role="status">
          {t("กำลังโหลดรอบล่องเรือ…", "Loading sailings…")}
        </p>
      )}
      {error && !sailings && (
        <p className="culture-caption" role="alert">
          {t(
            "โหลดรอบล่องเรือไม่ได้ กรุณาลองใหม่",
            "Unable to load sailings. Please try again.",
          )}
        </p>
      )}
      {sailings && sailings.length === 0 && (
        <div className="culture-calendar-empty">
          <CalendarDays size={28} aria-hidden="true" />
          <h3>
            {t("รอบล่องเรือยังรอประกาศ", "Sailing dates to be announced")}
          </h3>
          <p>
            {t(
              "ยังไม่มีรอบล่องเรือที่เปิดให้ดู เมื่อยืนยันวันแล้วจะแสดงในส่วนนี้",
              "No sailings are listed yet. Confirmed dates will appear here.",
            )}
          </p>
        </div>
      )}
      {sailings && sailings.length > 0 && (
        <>
          <div className="culture-calendar-layout">
            <div className="culture-date-grid">
              <div className="culture-date-heading">
                <button
                  type="button"
                  disabled={m === 0}
                  aria-label={t("เดือนก่อนหน้า", "Previous month")}
                  onClick={() => setView({ y, m: m - 1 })}
                >
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
                <h3>
                  {monthName(m)} {displayYear}
                </h3>
                <button
                  type="button"
                  disabled={m === 11}
                  aria-label={t("เดือนถัดไป", "Next month")}
                  onClick={() => setView({ y, m: m + 1 })}
                >
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              </div>
              <table aria-label={monthName(m) + " " + displayYear}>
                <thead>
                  <tr>
                    {weekdays.map((day) => (
                      <th key={day} scope="col">
                        {day}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: cells.length / 7 }, (_, row) => (
                    <tr key={row}>
                      {cells.slice(row * 7, row * 7 + 7).map((day, column) => {
                        if (day === null) return <td key={column} />;
                        const key = keyOf(day);
                        const list = byDay.get(key);
                        if (!list) {
                          return (
                            <td key={column}>
                              <span className="culture-no-event-day">
                                {day}
                              </span>
                            </td>
                          );
                        }
                        return (
                          <td key={column}>
                            <button
                              type="button"
                              className={
                                "culture-event-day" +
                                (key === selectedKey ? " active" : "")
                              }
                              aria-pressed={key === selectedKey}
                              aria-label={
                                `${new Intl.DateTimeFormat(locale, {
                                  dateStyle: "long",
                                  timeZone: "UTC",
                                }).format(new Date(key + "T00:00:00Z"))} · ` +
                                t(
                                  `${list.length} รอบ · ดูรายละเอียด`,
                                  `${list.length} sailing${list.length > 1 ? "s" : ""} · View details`,
                                )
                              }
                              onClick={() => choose(list[0])}
                            >
                              {day}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="culture-date-legend">
                <span />
                {t("วันที่มีรอบล่องเรือ", "A sailing is listed on this date")}
              </p>
            </div>
            <div
              className="culture-event-result"
              aria-live="polite"
              aria-atomic="true"
            >
              {selected && avail && (
                <article className="culture-event-panel" key={selected.id}>
                  <img
                    src="/images/boat/unicorn-night-exterior.jpg"
                    alt={t(
                      "ภาพเรือ UNICORN CRUISE จริง",
                      "Actual UNICORN CRUISE vessel",
                    )}
                    width={1290}
                    height={686}
                    loading="lazy"
                  />
                  <div>
                    <span className="culture-event-status">
                      {soldOut
                        ? t("เต็มแล้ว", "Fully booked")
                        : t(
                            "รอบล่องเรือพร้อมคอนเสิร์ต · เปิดจอง",
                            "Concert sailing · Open for booking",
                          )}
                    </span>
                    <h3>{cruiseDisplayText(selected.title)}</h3>
                    <ul>
                      <li>
                        <CalendarDays size={18} aria-hidden="true" />
                        {sailingDate(selected.departure_at, en)}
                      </li>
                      <li>
                        <MapPin size={18} aria-hidden="true" />
                        {cruiseDisplayText(selected.pier)} ·{" "}
                        {t("ขึ้นเรือ", "Boarding")}{" "}
                        {sailingDate(selected.boarding_at, en)}
                      </li>
                      <li>
                        <Music2 size={18} aria-hidden="true" />
                        {selected.concert?.artists?.length
                          ? selected.concert.artists.join(" · ")
                          : t(
                              "รายชื่อศิลปินของรอบนี้รอประกาศ",
                              "Concert artist lineup to be announced",
                            )}
                      </li>
                      <li>
                        <Ticket size={18} aria-hidden="true" />
                        {soldOut
                          ? t("ที่นั่งเต็มแล้ว", "No seats left")
                          : t(
                              `ว่าง ${avail.left} จาก ${avail.capacity} ที่นั่ง`,
                              `${avail.left} of ${avail.capacity} seats available`,
                            )}
                        {avail.from !== null &&
                          ` · ${t("เริ่มต้น", "From")} ${money(avail.from)} / ${t("คน", "guest")}`}
                      </li>
                    </ul>
                    <button
                      type="button"
                      className="culture-button"
                      disabled={soldOut}
                      onClick={() => onBook(selected.id)}
                    >
                      {soldOut
                        ? t("เต็มแล้ว", "Fully booked")
                        : t("จองรอบนี้", "Book this sailing")}
                      {!soldOut && <ArrowRight size={16} aria-hidden="true" />}
                    </button>
                  </div>
                </article>
              )}
            </div>
          </div>
          <ul
            className="culture-sailing-list"
            aria-label={t("รอบทั้งหมด", "All sailings")}
          >
            {sailings.map((s) => {
              const isSelected = selected?.id === s.id;
              const full = availabilityOf(s).left <= 0;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    className={isSelected ? "active" : ""}
                    aria-pressed={isSelected}
                    onClick={() => choose(s)}
                  >
                    <span>{sailingDate(s.departure_at, en)}</span>
                    <strong>{cruiseDisplayText(s.title)}</strong>
                    <em>
                      {full
                        ? t("เต็มแล้ว", "Fully booked")
                        : t("เปิดจอง", "Open")}
                    </em>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="culture-caption">
        {t(
          "รอบล่องเรือจะอัปเดตเมื่อยืนยันวันและที่นั่ง ทุกรอบมีคอนเสิร์ตบนเรือ รายชื่อศิลปินประกาศตามรอบ",
          "Sailings are listed as they are confirmed. Every sailing includes an on-board concert; artist lineups are announced by sailing.",
        )}
      </p>
    </section>
  );
}
