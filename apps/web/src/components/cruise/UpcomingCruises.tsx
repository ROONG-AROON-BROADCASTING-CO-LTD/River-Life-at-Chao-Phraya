import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, MapPin, Music2 } from "lucide-react";
import { api, money } from "../../data/api";
import { cruiseDisplayText, sailingDate, type Sailing } from "../../data/cruises";
import type { Language } from "../../data/i18n";
import "../../UpcomingCruises.css";

const TZ = "Asia/Bangkok";
// YYYY-MM-DD in Bangkok time, so a late sailing never lands on the wrong calendar day.
const dayKey = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));

type Availability = { left: number; capacity: number; from: number | null };
// Seats still on sale, total seats, and the lowest price per guest for a sailing.
export function availabilityOf(s: Sailing): Availability {
  if (s.booking_mode === "dynamic") {
    const sections = s.sections ?? [];
    const prices = sections.map((c) => c.seat_price).filter((p) => p > 0);
    return {
      left: sections.reduce((n, c) => n + (c.remaining ?? 0), 0),
      capacity: sections.reduce((n, c) => n + c.capacity, 0),
      from: prices.length ? Math.min(...prices) : null,
    };
  }
  let left = 0;
  let capacity = 0;
  const prices: number[] = [];
  for (const t of s.tables) {
    capacity += t.seats;
    left += t.available_seats ? t.available_seats.length : t.available ? t.seats : 0;
    if ((t.seat_price ?? 0) > 0) prices.push(t.seat_price!);
    else if (t.price > 0 && t.seats > 0) prices.push(Math.round(t.price / t.seats));
  }
  return { left, capacity, from: prices.length ? Math.min(...prices) : null };
}

export default function UpcomingCruises({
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
  useEffect(() => {
    let alive = true;
    const load = () =>
      api<Sailing[]>("/sailings?vessel=unicorn")
        .then((data) => {
          if (!alive) return;
          setSailings(
            data
              .filter((s) => s.departure_at)
              .sort((a, b) => Date.parse(a.departure_at!) - Date.parse(b.departure_at!)),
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

  const first = sailings?.[0] ? dayKey(sailings[0].departure_at!) : null;
  const todayKey = dayKey(new Date().toISOString());
  const [cursor, setCursor] = useState<{ y: number; m: number } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const view = cursor ?? (() => {
    const base = first ?? todayKey;
    return { y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 };
  })();
  const shift = (delta: number) => {
    const d = new Date(Date.UTC(view.y, view.m + delta, 1));
    setCursor({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
    setPicked(null);
  };
  const locale = en ? "en-GB" : "th-TH";
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(view.y, view.m, 1)),
  );
  const weekdays = en ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
  const blanks = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay();
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: blanks }, () => null),
    ...Array.from({ length: days }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);
  const keyOf = (day: number) =>
    `${view.y}-${String(view.m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const shown = picked ? (byDay.get(picked) ?? []) : (sailings ?? []);
  const dayText = (key: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" }).format(new Date(key + "T00:00:00Z"));

  return (
    <section className="uc" aria-labelledby="uc-title">
      <header className="uc-head">
        <p className="uc-eyebrow">
          <CalendarDays size={16} aria-hidden="true" /> {t("ปฏิทินรอบล่องเรือ", "Sailing calendar")}
        </p>
        <h1 id="uc-title">{t("รอบล่องเรือที่กำลังจะมาถึง", "Upcoming cruise experiences")}</h1>
        <p>
          {t(
            "เลือกวันที่ในปฏิทินเพื่อดูรอบที่เปิดจอง หรือดูทุกรอบด้านล่าง ที่นั่งว่างอัปเดตอัตโนมัติ",
            "Pick a date to see what is open, or browse every sailing below. Availability updates automatically.",
          )}
        </p>
      </header>
      {error && !sailings && (
        <p className="uc-error" role="alert">
          {t("โหลดรอบเรือไม่ได้ กรุณาลองใหม่", "Unable to load sailings. Please try again.")}
        </p>
      )}
      {!sailings && !error && <p role="status">{t("กำลังโหลดรอบเรือ…", "Loading sailings…")}</p>}
      {sailings && (
        <div className="uc-layout">
          <div className="uc-calendar" role="group" aria-label={monthLabel}>
            <div className="uc-month">
              <button type="button" onClick={() => shift(-1)} aria-label={t("เดือนก่อน", "Previous month")}>
                <ChevronLeft size={18} />
              </button>
              <strong aria-live="polite">{monthLabel}</strong>
              <button type="button" onClick={() => shift(1)} aria-label={t("เดือนถัดไป", "Next month")}>
                <ChevronRight size={18} />
              </button>
            </div>
            <div className="uc-grid">
              {weekdays.map((w) => (
                <span key={w} className="uc-wd" aria-hidden="true">
                  {w}
                </span>
              ))}
              {cells.map((day, i) => {
                if (!day) return <span key={i} />;
                const key = keyOf(day);
                const list = byDay.get(key) ?? [];
                const soldOut = list.length > 0 && list.every((s) => availabilityOf(s).left <= 0);
                const state = list.length === 0 ? "none" : soldOut ? "full" : "open";
                return (
                  <button
                    key={i}
                    type="button"
                    className={`uc-day is-${state}${picked === key ? " is-picked" : ""}${key === todayKey ? " is-today" : ""}`}
                    disabled={list.length === 0}
                    aria-pressed={picked === key}
                    aria-label={
                      list.length
                        ? `${dayText(key)}: ${list.length} ${t("รอบ", list.length === 1 ? "sailing" : "sailings")}${soldOut ? ` (${t("เต็ม", "sold out")})` : ""}`
                        : dayText(key)
                    }
                    onClick={() => setPicked(picked === key ? null : key)}
                  >
                    {day}
                    {list.length > 0 && <i aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <p className="uc-legend">
              <span className="is-open">● {t("เปิดจอง", "Available")}</span>
              <span className="is-full">● {t("เต็ม", "Sold out")}</span>
            </p>
          </div>
          <div className="uc-list">
            <h2>
              {picked
                ? dayText(picked)
                : t(`ทุกรอบที่เปิดจอง (${sailings.length})`, `All open sailings (${sailings.length})`)}
            </h2>
            {picked && (
              <button type="button" className="uc-clear" onClick={() => setPicked(null)}>
                {t("ดูทุกรอบ", "Show all sailings")}
              </button>
            )}
            {shown.length === 0 && (
              <p role="status">
                {t("ยังไม่มีรอบเปิดจองในขณะนี้ กรุณากลับมาดูใหม่", "No sailings are open for booking right now. Please check back soon.")}
              </p>
            )}
            {shown.map((s) => {
              const a = availabilityOf(s);
              const soldOut = a.left <= 0;
              const few = !soldOut && a.capacity > 0 && a.left / a.capacity <= 0.2;
              const concert = s.concert;
              return (
                <article key={s.id} className={`uc-card${soldOut ? " is-full" : ""}`} data-sailing={s.id}>
                  <div>
                    <h3>{cruiseDisplayText(s.title)}</h3>
                    <p className="uc-when">{sailingDate(s.departure_at, en)}</p>
                    <p className="uc-meta">
                      <MapPin size={14} aria-hidden="true" /> {cruiseDisplayText(s.pier)} ·{" "}
                      {t("ขึ้นเรือ", "Boarding")} {sailingDate(s.boarding_at, en)}
                    </p>
                    {(concert?.title || concert?.artists?.length) && (
                      <p className="uc-meta">
                        <Music2 size={14} aria-hidden="true" /> {concert?.title}
                        {concert?.artists?.length ? ` · ${concert.artists.join(", ")}` : ""}
                      </p>
                    )}
                    {s.booking_mode === "dynamic" && (
                      <p className="uc-meta">
                        {t("ระบบจัดโต๊ะให้ตามจำนวนคนและโซนที่ชอบ", "We seat your group by party size and preferred area")}
                      </p>
                    )}
                  </div>
                  <div className="uc-side">
                    <span className={`uc-badge ${soldOut ? "is-full" : few ? "is-few" : "is-open"}`}>
                      {soldOut
                        ? t("เต็มแล้ว", "Sold out")
                        : few
                          ? t(`เหลือ ${a.left} ที่นั่ง`, `Only ${a.left} seats left`)
                          : t(`ว่าง ${a.left} ที่นั่ง`, `${a.left} seats available`)}
                    </span>
                    {a.from !== null && (
                      <span className="uc-price">
                        {t("เริ่มต้น", "From")} {money(a.from)} / {t("คน", "guest")}
                      </span>
                    )}
                    <button type="button" className="uc-book" disabled={soldOut} onClick={() => onBook(s.id)}>
                      {soldOut ? t("เต็มแล้ว", "Sold out") : t("จองรอบนี้", "Book this sailing")}
                      {!soldOut && <ArrowRight size={16} aria-hidden="true" />}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
