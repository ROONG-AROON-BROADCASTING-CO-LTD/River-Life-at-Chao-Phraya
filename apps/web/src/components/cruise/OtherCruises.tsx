import { useEffect, useState } from "react";
import { ArrowRight, MapPin } from "lucide-react";
import { api, money } from "../../data/api";
import { cruiseDisplayText, sailingDate, type Sailing } from "../../data/cruises";
import type { Language } from "../../data/i18n";
import { availabilityOf } from "./UpcomingCruises";
import "../../UpcomingCruises.css";

// A short list of the next sailings other than the one on this page.
export default function OtherCruises({
  language,
  excludeId,
  onBook,
  onShowMore,
}: {
  language: Language;
  excludeId?: string;
  onBook: (sailingId: string) => void;
  onShowMore: () => void;
}) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const [others, setOthers] = useState<Sailing[]>([]);
  useEffect(() => {
    let alive = true;
    api<Sailing[]>("/sailings?vessel=unicorn")
      .then((data) => {
        if (!alive) return;
        setOthers(
          data
            .filter((s) => s.id !== excludeId && s.departure_at)
            .sort((a, b) => Date.parse(a.departure_at!) - Date.parse(b.departure_at!)),
        );
      })
      .catch(() => alive && setOthers([]));
    return () => {
      alive = false;
    };
  }, [excludeId]);
  if (others.length === 0) return null;
  return (
    <section className="uc uc-other" aria-labelledby="uc-other-title">
      <h2 id="uc-other-title">{t("ประสบการณ์ล่องเรืออื่น ๆ", "Other cruise experiences")}</h2>
      <div className="uc-list">
        {others.slice(0, 3).map((s) => {
          const a = availabilityOf(s);
          const soldOut = a.left <= 0;
          return (
            <article key={s.id} className={`uc-card${soldOut ? " is-full" : ""}`} data-sailing={s.id}>
              <div>
                <h3>{cruiseDisplayText(s.title)}</h3>
                <p className="uc-when">{sailingDate(s.departure_at, en)}</p>
                <p className="uc-meta">
                  <MapPin size={14} aria-hidden="true" /> {cruiseDisplayText(s.pier)}
                  {s.concert?.title ? ` · ${s.concert.title}` : ""}
                </p>
              </div>
              <div className="uc-side">
                <span className={`uc-badge ${soldOut ? "is-full" : "is-open"}`}>
                  {soldOut ? t("เต็มแล้ว", "Sold out") : t(`ว่าง ${a.left} ที่นั่ง`, `${a.left} seats available`)}
                </span>
                {a.from !== null && (
                  <span className="uc-price">
                    {t("เริ่มต้น", "From")} {money(a.from)} / {t("คน", "guest")}
                  </span>
                )}
                <button type="button" className="uc-book" disabled={soldOut} onClick={() => onBook(s.id)}>
                  {soldOut ? t("เต็มแล้ว", "Sold out") : t("จองรอบนี้", "Book this sailing")}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <button type="button" className="uc-book uc-more" onClick={onShowMore}>
        {t("ดูเพิ่มเติมในปฏิทิน", "Show more in the calendar")}
        <ArrowRight size={16} aria-hidden="true" />
      </button>
    </section>
  );
}
