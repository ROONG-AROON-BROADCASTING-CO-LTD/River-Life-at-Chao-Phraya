import type { Ref } from "react";
import { ArrowRight } from "lucide-react";
import PolicyLinks from "../shared/PolicyLinks";
import OmisePayment from "./OmisePayment";
import DemoPayButton from "./DemoPayButton";
import { money } from "../../data/api";
import {
  sailingDate,
  cruiseDisplayText,
  type CruiseReservation,
} from "../../data/cruises";
import type { Language } from "../../data/i18n";
import { seatListWithExtras } from "./seatLabel";
import { placementText } from "./DynamicSeatFinder";

// The payment screen shown after seats are held: order summary, countdown and Omise.
export default function CruisePayment({
  result,
  language,
  now,
  resume,
  headingRef,
  onPaid,
  onOrders,
  onContact,
}: {
  result: CruiseReservation;
  language: Language;
  now: number;
  /** True when the customer returns from the payment provider to this reservation. */
  resume: boolean;
  headingRef?: Ref<HTMLHeadingElement>;
  onPaid: () => void;
  onOrders: () => void;
  onContact: () => void;
}) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const remaining = Math.max(
    0,
    Math.floor((new Date(result.expires_at).getTime() - now) / 1000),
  );
  const payable = remaining > 0 && result.status === "held";
  return (
    <section className="booking-preview bp-success flow-page payment-page cruise-payment-page">
      <div className="flow-heading">
        <PolicyLinks language={language} />
        <h1 ref={headingRef} tabIndex={-1}>
          {remaining > 0
            ? t("ชำระเงิน", "Payment")
            : t("หมดเวลาสำรองที่นั่งแล้ว", "Your seat hold has expired")}
        </h1>
        <p>
          {t(
            "เลือกวิธีชำระเงินบนหน้าของ Omise",
            "Choose your payment method on Omise",
          )}
        </p>
      </div>
      <div className="payment-layout">
        <article className="payment-instructions">
          <div className="payment-section-title">
            <span>{t("ช่องทางการชำระเงิน", "Payment method")}</span>
            <h2>Omise Checkout · Sandbox</h2>
          </div>
          <p>
            {t(
              "ชำระผ่านช่องทางที่เลือก ระบบตรวจสอบให้อัตโนมัติ และออกตั๋วหลังยืนยันยอดสำเร็จ",
              "Pay using your selected method. Payment is checked automatically; tickets follow verified payment.",
            )}
          </p>
          {payable ? (
            <OmisePayment
              key={result.id}
              id={result.id}
              language={language}
              autoStart={remaining > 0}
              method="all"
              amount={result.total}
              resume={resume}
              onPaid={onPaid}
            />
          ) : (
            <p role="status">
              {t(
                "รายการนี้หมดเวลาหรือยกเลิกแล้ว กรุณาเริ่มจองใหม่ ตรวจสถานะการชำระที่เริ่มไว้ก่อนหมดเวลาได้ในรายการจองของฉัน",
                "This hold has expired or was cancelled. Start a new booking. Check My reservations for any payment already initiated.",
              )}
            </p>
          )}
          {payable && (
            <DemoPayButton
              key={`demo-${result.id}`}
              id={result.id}
              language={language}
              onPaid={onPaid}
            />
          )}
        </article>
        <aside className="payment-summary-card">
          <h2>{t("สรุปคำสั่งซื้อ", "Order summary")}</h2>
          <div className="payment-order-summary">
            <span>{t("รหัสคำสั่งซื้อ", "Order ID")}</span>
            <b>{result.id}</b>
            <span>{t("ที่นั่ง", "Seats")}</span>
            <b>
              {result.dynamic
                ? `${placementText(result.dynamic, en)} · ${result.dynamic.table}`
                : null}
              {result.dynamic ? " · " : ""}
              {seatListWithExtras(
                result.seat_ids?.length ? result.seat_ids : result.table_ids,
                result.extra_seats,
                en,
              )}
              {result.combine_tables
                ? ` · ${t("รวมโต๊ะ", "tables combined")}`
                : ""}
            </b>
            {!!result.guest_count && (
              <>
                <span>{t("ผู้เดินทาง", "Guests")}</span>
                <b>
                  {result.adults ?? result.guest_count}{" "}
                  {t("ผู้ใหญ่", "adult(s)")}
                  {result.children
                    ? ` · ${result.children} ${t("เด็ก", "child(ren)")}`
                    : ""}
                </b>
              </>
            )}
            <span>{t("รอบเรือ", "Sailing")}</span>
            <b>{cruiseDisplayText(result.title)}</b>
            <span>{t("วันเดินทาง", "Departure")}</span>
            <b>{sailingDate(result.departure_at, en)}</b>
          </div>
          <div className="payment-total">
            <span>{t("ยอดชำระ", "Total")}</span>
            <strong>{money(result.total)}</strong>
          </div>
          <p className="payment-summary-note">
            {t("เวลาสำรองที่เหลือ", "Time remaining")}:{" "}
            {Math.floor(remaining / 60)}:
            {String(remaining % 60).padStart(2, "0")}
          </p>
        </aside>
      </div>
      <div className="bp-actions">
        <button className="bp-secondary" onClick={onContact}>
          {t("ติดต่อทีมงาน", "Contact the team")}
        </button>
        <button className="bp-secondary" onClick={onOrders}>
          {t("ดูรายการจองของฉัน", "My reservations")}
          <ArrowRight size={18} />
        </button>
      </div>
    </section>
  );
}
