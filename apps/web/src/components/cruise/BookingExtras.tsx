import { useState } from "react";
import { Info } from "lucide-react";
import { money } from "../../data/api";
import { cruiseDisplayText, type CruiseExtra } from "../../data/cruises";
import type { Language } from "../../data/i18n";
import ExtrasCategoryPicker, {
  enquiryCategoryIds,
  extraCategories,
  type CustomExtraCategory,
} from "./ExtrasCategoryPicker";
import { categoryName, usePublicMenuCategories } from "./menuCategories";

/**
 * Optional paid extras (food, wine, enquiries) and notes for one booking. The state lives in
 * a hook so the booking page can total it and send it; the component only draws it.
 */
export function useExtrasState(products: CruiseExtra[]) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  // Keep the accepted quote even when polling removes or reprices a product.
  const [quotes, setQuotes] = useState<Record<string, CruiseExtra>>({});
  const [requests, setRequests] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const selected = Object.values(quotes).filter(
    (item) => (quantities[item.id] ?? 0) > 0,
  );
  const changes = selected.flatMap((quote) => {
    const current = products.find((item) => item.id === quote.id);
    const unavailable =
      !current || !current.enabled || current.remaining < quantities[quote.id];
    return unavailable || current.price !== quote.price
      ? [{ quote, current, unavailable }]
      : [];
  });
  const total = selected.reduce(
    (sum, item) => sum + item.price * quantities[item.id],
    0,
  );
  const ok =
    changes.length === 0 &&
    selected.every(
      (item) =>
        item.enabled && quantities[item.id] <= Math.min(10, item.remaining),
    );
  return {
    products,
    quantities,
    setQuantities,
    quotes,
    setQuotes,
    requests,
    setRequests,
    notes,
    setNotes,
    selected,
    changes,
    total,
    ok,
    clear: () => {
      setQuantities({});
      setQuotes({});
      setRequests([]);
      setNotes("");
    },
  };
}
export type ExtrasState = ReturnType<typeof useExtrasState>;

export default function BookingExtras({
  state,
  language,
}: {
  state: ExtrasState;
  language: Language;
}) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const [category, setCategory] = useState("all");
  const menuCategories = usePublicMenuCategories();
  const {
    products,
    quantities,
    setQuantities,
    setQuotes,
    requests,
    setRequests,
    notes,
    setNotes,
    selected,
    changes,
    total,
  } = state;
  // Categories an admin created appear only when this sailing sells something in them.
  const custom: CustomExtraCategory[] = [
    ...new Set(
      products
        .map((p) => p.category)
        .filter((id) => id !== "food" && id !== "wine"),
    ),
  ].map((id) => ({
    id,
    th: categoryName(menuCategories, id, false),
    en: categoryName(menuCategories, id, true),
  }));
  const shown = products.filter(
    (item) => category === "all" || item.category === category,
  );
  return (
    <section
      className="bp-optional-extras bp-flight-extras"
      aria-labelledby="extras-heading"
    >
      <div className="bp-extras-heading">
        <div>
          <span className="bp-extras-eyebrow">
            {t("เลือกเพิ่มได้ตามใจ", "MAKE IT YOUR OWN")}
          </span>
          <h2 id="extras-heading">
            {t("เติมเต็มมื้อพิเศษ", "Make your evening special")}
          </h2>
          <p>
            {t(
              "อาหารพิเศษและไวน์สำหรับกลุ่มของคุณ เลือกจำนวนที่ต้องการได้เลย",
              "Special food and wine for your group. Choose the quantities you need.",
            )}
          </p>
        </div>
        <span className="bp-extras-optional">{t("ไม่บังคับ", "Optional")}</span>
      </div>
      <div className="bp-included">
        <Info size={21} />
        <div>
          <strong>{t("บุฟเฟ่ต์รวมอยู่แล้ว", "Your buffet is included")}</strong>
          <p>
            {t(
              "รายการด้านล่างเป็นบริการเสริม มีค่าใช้จ่ายเพิ่มเติม กดข้ามได้",
              "These are optional paid extras. You can skip them.",
            )}
          </p>
        </div>
      </div>
      {changes.length > 0 && (
        <div className="bp-review-block bp-extra-changes" role="alert">
          <h2>{t("บริการเสริมมีการเปลี่ยนแปลง", "Your extras have changed")}</h2>
          <p>
            {t(
              "ยังใช้ยอดเดิมจนกว่าคุณจะตรวจสอบ กรุณาจัดการรายการต่อไปนี้ก่อนชำระเงิน",
              "Your previous total is retained. Review these changes before payment.",
            )}
          </p>
          {changes.map(({ quote, current, unavailable }) => (
            <div key={quote.id}>
              <p>
                {cruiseDisplayText(quote.name)}:{" "}
                {unavailable
                  ? t(
                      `ไม่พร้อมขายตามจำนวนที่เลือก (เหลือ ${current?.enabled ? current.remaining : 0})`,
                      `Unavailable in the selected quantity (${current?.enabled ? current.remaining : 0} remaining)`,
                    )
                  : `${t("ราคาเปลี่ยนจาก", "Price changed from")} ${money(quote.price)} → ${money(current!.price)}`}
              </p>
              {!unavailable && (
                <button
                  type="button"
                  onClick={() =>
                    setQuotes((prev) => ({ ...prev, [quote.id]: current! }))
                  }
                >
                  {t("ยอมรับราคาใหม่", "Accept new price")}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setQuantities((prev) => ({ ...prev, [quote.id]: 0 }))
                }
              >
                {t("นำรายการออก", "Remove item")} {cruiseDisplayText(quote.name)}
              </button>
            </div>
          ))}
        </div>
      )}
      <ExtrasCategoryPicker
        language={language}
        selected={category}
        counts={selected.reduce<Record<string, number>>(
          (sum, p) => ({
            ...sum,
            [p.category]: (sum[p.category] ?? 0) + quantities[p.id],
          }),
          {},
        )}
        custom={custom}
        requests={requests}
        onSelect={setCategory}
      />
      {enquiryCategoryIds.has(category) ? (
        <div className="bp-enquiry-card">
          <h3>
            {en
              ? extraCategories.find((c) => c.id === category)?.en
              : extraCategories.find((c) => c.id === category)?.th}
          </h3>
          <p>
            {t(
              "เป็นคำขอรอยืนยัน ยังไม่รวมราคาและยังไม่รับประกันการจัดเตรียม",
              "An enquiry pending confirmation. Charges and availability are not confirmed.",
            )}
          </p>
          <button
            type="button"
            className="bp-secondary"
            aria-pressed={requests.includes(category)}
            onClick={() =>
              setRequests((prev) =>
                prev.includes(category)
                  ? prev.filter((id) => id !== category)
                  : [...prev, category],
              )
            }
          >
            {requests.includes(category)
              ? t("นำคำขอนี้ออก", "Remove enquiry")
              : t("เพิ่มเป็นคำขอรอยืนยัน", "Add an enquiry")}
          </button>
        </div>
      ) : (
        <div className="bp-extras">
          {shown.map((item) => (
            <article
              key={item.id}
              className={`bp-extra${quantities[item.id] ? " bp-extra-selected" : ""}`}
              style={item.image ? undefined : { display: "block" }}
            >
              {item.image && (
                <img
                  src={item.image}
                  alt={cruiseDisplayText(item.name)}
                  loading="lazy"
                />
              )}
              <div className="bp-extra-body">
                <h2>{cruiseDisplayText(item.name)}</h2>
                <p>{item.description}</p>
                <span className="bp-extras-eyebrow">
                  {item.category === "wine"
                    ? t("ไวน์", "Wine")
                    : item.category === "food"
                      ? t("อาหารพิเศษ", "Special food")
                      : categoryName(menuCategories, item.category, en)}
                </span>
                <strong>
                  {money(item.price)} <small>{t("/ รายการ", "/ item")}</small>
                </strong>
                <p>
                  {t("เหลือ", "Remaining")}: {item.remaining}
                </p>
                <div className="bp-quantity">
                  <button
                    type="button"
                    aria-label={`${t("ลด", "Remove")} ${cruiseDisplayText(item.name)}`}
                    disabled={!quantities[item.id]}
                    onClick={() =>
                      setQuantities((prev) => ({
                        ...prev,
                        [item.id]: Math.max(0, (prev[item.id] ?? 0) - 1),
                      }))
                    }
                  >
                    −
                  </button>
                  <output>{quantities[item.id] ?? 0}</output>
                  <button
                    type="button"
                    aria-label={`${t("เพิ่ม", "Add")} ${cruiseDisplayText(item.name)}`}
                    disabled={
                      !item.enabled ||
                      (quantities[item.id] ?? 0) >= Math.min(10, item.remaining)
                    }
                    onClick={() => {
                      if (!quantities[item.id])
                        setQuotes((prev) => ({
                          ...prev,
                          [item.id]: { ...item },
                        }));
                      setQuantities((prev) => ({
                        ...prev,
                        [item.id]: (prev[item.id] ?? 0) + 1,
                      }));
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
            </article>
          ))}
          {shown.length === 0 && (
            <p>
              {t("ยังไม่มีรายการเสริมในหมวดนี้", "No extras in this category")}
            </p>
          )}
        </div>
      )}
      <label className="bp-notes" htmlFor="booking-notes">
        {t(
          "หมายเหตุ / แพ้อาหาร / คำขอเพิ่มเติม",
          "Notes / Allergies / Special requests",
        )}
        <textarea
          id="booking-notes"
          rows={3}
          maxLength={300}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <div className="bp-extras-checkout">
        <div aria-live="polite">
          <span>
            {t("บริการเสริมที่เลือก", "Selected extras")} ·{" "}
            {selected.reduce((sum, item) => sum + quantities[item.id], 0)}{" "}
            {t("รายการ", "items")}
          </span>
          <strong>+ {money(total)}</strong>
          <small>
            {t(
              "คิดเพิ่มจากค่าที่นั่ง · ตรวจยอดรวมได้ก่อนชำระเงิน",
              "Added to your seat fare · Review your total before payment",
            )}
          </small>
        </div>
        <div className="bp-extras-actions">
          <button
            type="button"
            className="bp-secondary"
            onClick={() => {
              setQuantities({});
              setRequests([]);
            }}
            disabled={!selected.length && !requests.length}
          >
            {t("ไม่เพิ่มบริการเสริม", "No extras")}
          </button>
        </div>
      </div>
    </section>
  );
}
