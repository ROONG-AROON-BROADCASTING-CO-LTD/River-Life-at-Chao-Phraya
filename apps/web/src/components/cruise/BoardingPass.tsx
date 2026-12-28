import { useEffect, useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import JsBarcode from "jsbarcode";
import {
  cruiseDisplayText,
  type CruiseReservationDetail,
} from "../../data/cruises";
import type { Language } from "../../data/i18n";
import { seatLabel } from "./seatLabel";

type Ticket = CruiseReservationDetail["tickets"][number];

const TZ = "Asia/Bangkok";

// Code 128 (set C) of the short ticket number. The QR code stays the full secret;
// a handheld scanner reads this number and the operator check-in resolves it.
function TicketBarcode({ value }: { value: string }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!svg.current || !/^\d{12}$/.test(value)) return;
    JsBarcode(svg.current, value, {
      format: "CODE128C",
      displayValue: false,
      width: 2,
      height: 54,
      margin: 0,
      background: "#ffffff",
      lineColor: "#101c2a",
    });
  }, [value]);
  if (!/^\d{12}$/.test(value)) return null;
  return (
    <svg
      ref={svg}
      className="bpass-barcode"
      role="img"
      aria-label={`Barcode ${value}`}
    />
  );
}

export default function BoardingPass({
  detail,
  ticket,
  language,
}: {
  detail: CruiseReservationDetail;
  ticket: Ticket;
  language: Language;
}) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const locale = en ? "en-GB" : "th-TH";
  const departure = detail.departure_at ? new Date(detail.departure_at) : null;
  const boarding = detail.boarding_at ? new Date(detail.boarding_at) : null;
  const dateText = (value: Date | null) =>
    value
      ? new Intl.DateTimeFormat(locale, {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: TZ,
        }).format(value)
      : t("รอยืนยัน", "To be confirmed");
  const timeText = (value: Date | null) =>
    value
      ? new Intl.DateTimeFormat(locale, {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: TZ,
        }).format(value)
      : "--:--";
  const test =
    detail.demo_payment ||
    Boolean(detail.payment?.charge_id.startsWith("chrg_test_"));
  const used = Boolean(ticket.checked_in_at);
  const seat = seatLabel(ticket.table_id, en);
  return (
    <article
      className={`bpass${used ? " is-used" : ""}`}
      aria-label={`${cruiseDisplayText(detail.title)} · ${seat}`}
    >
      <div className="bpass-main">
        <header>
          <span className="bpass-brand">UNICORN CRUISE</span>
          <span className="bpass-count">
            {t("ใบที่", "Ticket")} {ticket.ordinal}/{detail.guest_count}
          </span>
        </header>
        {test && (
          <strong className="bpass-test">
            {t(
              "ตั๋วทดสอบ · ใช้เดินทางจริงไม่ได้",
              "TEST TICKET · Not valid for travel",
            )}
          </strong>
        )}
        <h3>{cruiseDisplayText(detail.title)}</h3>
        <dl>
          <div className="wide">
            <dt>{t("วันที่", "Date")}</dt>
            <dd>{dateText(departure)}</dd>
          </div>
          <div>
            <dt>{t("ขึ้นเรือ", "Boarding")}</dt>
            <dd>{timeText(boarding)}</dd>
          </div>
          <div>
            <dt>{t("ออกเดินทาง", "Departs")}</dt>
            <dd>{timeText(departure)}</dd>
          </div>
          <div className="wide">
            <dt>{t("ท่าเรือ", "Pier")}</dt>
            <dd>{cruiseDisplayText(detail.pier)}</dd>
          </div>
          <div>
            <dt>
              {detail.seat_ids?.length
                ? t("ที่นั่ง", "Seat")
                : t("โต๊ะ", "Table")}
            </dt>
            <dd>{seat}</dd>
          </div>
          <div>
            <dt>{t("ผู้จอง", "Guest")}</dt>
            <dd>{detail.customer_name || "—"}</dd>
          </div>
          <div>
            <dt>{t("รหัสการจอง", "Booking")}</dt>
            <dd>{detail.id.slice(-8).toUpperCase()}</dd>
          </div>
        </dl>
      </div>
      <div className="bpass-stub">
        <div className="bpass-qr">
          <QRCodeSVG value={ticket.id} size={150} marginSize={2} />
        </div>
        <TicketBarcode value={ticket.number} />
        {ticket.number && (
          <span className="bpass-number">
            {ticket.number.replace(/(\d{4})(?=\d)/g, "$1 ")}
          </span>
        )}
        <span className="bpass-status">
          {used
            ? t("เช็กอินแล้ว", "Checked in")
            : t(
                "แสดง QR หรือบาร์โค้ดที่จุดขึ้นเรือ",
                "Show the QR or barcode at boarding",
              )}
        </span>
      </div>
    </article>
  );
}
