export type Zone = {
  id: string;
  name: string;
  price: number;
  capacity: number;
  available: number;
};
export type EventInfo = {
  sailing_id?: string;
  title: string;
  artists?: string[];
  demo: boolean;
  date: string | null;
  date_is_preview: boolean;
  boarding: string;
  departure: string;
  pier: string;
  pier_number: number;
  duration_minutes: number;
  zones: Zone[];
};
export const formatEventDate = (date: string | null, language: "th" | "en") =>
  date
    ? new Intl.DateTimeFormat(language === "en" ? "en-GB" : "th-TH", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${date}T00:00:00Z`))
    : language === "en"
      ? "Date to be announced"
      : "รอยืนยันวันจัดงาน";
export const formatPier = (
  pier: string,
  number: number,
  language: "th" | "en",
) =>
  !number
    ? pier
    : language === "en"
      ? `${pier} Pier ${number}`
      : `ท่าเรือ ${pier} ท่าที่ ${number}`;
export const localizeEventTitle = (title: string, language: "th" | "en") =>
  title === "Concert on the River"
    ? language === "en"
      ? "Concert Cruise on the Chao Phraya"
      : "ล่องเรือพร้อมคอนเสิร์ตบนเจ้าพระยา"
    : title;
export type Booking = {
  email_delivery_enabled?: boolean;
  id: string;
  zone_id: string;
  name: string;
  email: string;
  quantity: number;
  total: number;
  status: string;
  expires_at: string;
  agent_code: string;
  has_attachment: boolean;
  marketing_consent_at: string | null;
  marketing_consent_version: string;
  marketing_consent_language: string;
  tickets: { id: string; checked_in_at: string | null; table_id?: string }[];
  table_ids?: string[];
  guest_count?: number;
};
export type TableCatalogue = {
  enabled: boolean;
  demo: boolean;
  tables: {
    id: string;
    deck: "upper" | "lower";
    seats: number;
    price: number;
    status: "available" | "held" | "sold" | "blocked";
  }[];
};
export type AdminDashboardData = {
  booking_count: number;
  confirmed_tickets: number;
  confirmed_revenue: number;
  active_holds: number;
  member_count: number;
  zones: Zone[];
  bookings: Booking[];
};
export const money = (n: number) =>
  new Intl.NumberFormat("th-TH", {
    style: "currency",
    currency: "THB",
    minimumFractionDigits: n % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(n / 100);
export const bookingItemLabel = (
  booking: Pick<Booking, "zone_id" | "table_ids">,
  language: "th" | "en",
) =>
  booking.table_ids?.length
    ? `${language === "en" ? "Tables" : "โต๊ะ"} ${booking.table_ids.join(", ")}`
    : `${language === "en" ? "Zone" : "โซน"} ${booking.zone_id}`;
export const labels: Record<string, string> = {
  held: "กำลังดำเนินการ",
  review: "กำลังดำเนินการ",
  confirmed: "ยืนยันแล้ว",
  expired: "หมดเวลาจอง",
  cancelled: "ยกเลิกแล้ว",
  no_show: "ไม่มาทันเรือ",
};
export const statusLabel = (status: string, language: "th" | "en") =>
  language === "en"
    ? (
        {
          held: "Awaiting payment",
          review: "Under review",
          confirmed: "Confirmed",
          expired: "Reservation expired",
          cancelled: "Cancelled",
          no_show: "No-show",
        } as Record<string, string>
      )[status] || status
    : labels[status] || status;
export const zoneLabel = (zone: Zone, language: "th" | "en") =>
  language === "en"
    ? ({ A: "Bow", B: "Stern", C: "Lower deck" } as Record<string, string>)[
        zone.id
      ] || zone.name
    : zone.name;
const englishApiMessages: Record<string, string> = {
  "กรุณาตรวจสอบวัน เวลา ท่าเรือ หมายเลขโต๊ะ ที่นั่ง ราคา ตำแหน่ง X/Y และเมนูเสริม พร้อมรับรองข้อมูลก่อนเปิดรับจอง":
    "Please check the dates, times, pier, table numbers, seats, prices, X/Y positions and extras, and tick “Details verified” before publishing.",
  "กรุณาตรวจสอบชื่อเทมเพลต (ไม่เกิน 80 ตัวอักษร) และผังโต๊ะ (1–150 โต๊ะ รหัสไม่ซ้ำ อยู่ในขอบเขตผัง)":
    "Check the template name (up to 80 characters) and the tables (1–150 tables, unique numbers, inside the plan area, 2 or 4 seats, a price on every table).",
  "มีเทมเพลตชื่อนี้อยู่แล้ว": "A template with this name already exists.",
  "ไม่พบเทมเพลต": "Template not found.",
  "ระบบไม่พร้อม กรุณาลองใหม่": "Service unavailable. Please try again.",
  ไม่พบรายการ: "Booking not found.",
  "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง":
    "Please check the information and try again.",
  "ระบบจำกัดการใช้งานไม่พร้อม กรุณาลองใหม่":
    "Service temporarily unavailable. Please try again.",
  "ทำรายการถี่เกินไป กรุณารอ 1 นาที":
    "Too many requests. Please wait one minute.",
  กรุณาเข้าสู่ระบบเจ้าหน้าที่: "Staff login required.",
  กรุณาเข้าสู่ระบบ: "Please log in.",
  ไม่มีสิทธิ์เข้าถึงข้อมูลผู้ดูแลระบบ: "You do not have access to this page.",
  กรุณาเข้าสู่ระบบก่อนซื้อบัตร: "Please log in before buying tickets.",
  "ระบบส่งอีเมล OTP ยังไม่ได้ตั้งค่า": "Email verification is not configured.",
  กรุณายอมรับเงื่อนไขการจองและการชำระเงิน:
    "Please accept the booking and payment terms.",
  "ส่งอีเมล OTP ไม่สำเร็จ กรุณาลองอีกครั้ง":
    "Unable to send the verification email. Please try again.",
  "กรุณารอ 60 วินาทีก่อนขอ OTP อีกครั้ง":
    "Please wait 60 seconds before requesting another code.",
  "รหัส OTP หมดอายุหรือไม่ถูกต้อง": "The OTP is invalid or has expired.",
  "สิทธิ์ตั้งรหัสผ่านหมดอายุ กรุณาขอ OTP ใหม่":
    "Your password reset session has expired. Please request a new code.",
  "Google Sign-In ยังไม่ได้ตั้งค่า": "Google Sign-In is not configured.",
  รหัสผ่านไม่ถูกต้อง: "Incorrect password.",
  อีเมลนี้สมัครสมาชิกแล้ว: "This email is already registered.",
  อีเมลหรือรหัสผ่านไม่ถูกต้อง: "Incorrect email or password.",
  รายการเปลี่ยนแปลงหรือโควตาไม่เพียงพอ:
    "Availability has changed or there are not enough tickets.",
  รหัสตั๋วไม่ถูกต้อง: "Invalid ticket code.",
  "ไม่พบตั๋วที่ใช้ได้สำหรับรอบนี้ กรุณาตรวจรอบและ QR ล่าสุด":
    "No valid ticket for this sailing. Check the sailing and latest QR.",
  รายการยังไม่ยืนยันหรือถูกยกเลิกแล้ว:
    "Reservation is unconfirmed or cancelled.",
  ยังไม่ถึงเวลาเปิดเช็กอินของรอบนี้:
    "Check-in has not opened for this sailing.",
  "ปิดเช็กอินแล้ว เรือถึงเวลาออกเดินทาง": "Check-in has closed for departure.",
  บัตรนี้เช็กอินแล้ว: "This ticket has already been checked in.",
};
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  const r = await fetch(`/api/v1${path}`, { ...options, headers });
  if (!r.ok) {
    let message = "เชื่อมต่อระบบไม่ได้ กรุณาลองใหม่";
    try {
      message = (await r.json()).error || message;
    } catch {
      /* preserve recoverable message */
    }
    if (message === "รายการเปลี่ยนแปลงหรือโควตาไม่เพียงพอ: บัตรนี้เช็กอินแล้ว")
      message = "บัตรนี้เช็กอินแล้ว";
    if (localStorage.getItem("riverlife.language") === "en") {
      message =
        englishApiMessages[message] ||
        (/[ก-๙]/.test(message)
          ? `Request failed (HTTP ${r.status}). The server said: ${message}`
          : message);
    }
    throw new ApiError(message, r.status);
  }
  return r.status === 204 ? (undefined as T) : r.json();
}
export const newToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
