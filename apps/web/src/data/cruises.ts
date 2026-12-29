// Operational fixture markers stay in stored data and staff screens. Customer
// copy is independent of them; checkout still identifies the sandbox provider.
export function cruiseDisplayText(value: string): string {
  return value
    .replace(/^\[DEMO\]\s*/i, "")
    .replace(/\s*(?:—|·)\s*Omise Sandbox\s*\/\s*ไม่ใช่รอบขายจริง$/, "")
    .replace(
      /\s*—\s*(?:วัน เวลา ผัง และราคาเป็นตัวอย่าง|ตัวอย่าง ไม่เปิดขาย|ท่าและเวลาเป็นตัวอย่าง)$/,
      "",
    );
}

export type Vessel = {
  id: string;
  name: string;
  th: string;
  pier: string;
  time: string;
  crop: string;
  description: string;
  english: string;
};
export type SailingTable = {
  /** Cruise Buffet section A1, A2, B1, B2, C1, C2, D1 or D2; empty or missing when not assigned. */
  section?: string;
  /** Left or right side of the boat (facing the bow) for sections that have sides. */
  side?: "left" | "right" | "";
  seat_price?: number;
  max_extra_seats?: number;
  available_seats?: string[];
  id: string;
  deck: "upper" | "lower";
  seats: number;
  price: number;
  available: boolean;
  x?: number;
  y?: number;
};
export type CruiseExtra = {
  id: string;
  name: string;
  category: string;
  description: string;
  image: string;
  price: number;
  stock: number;
  remaining: number;
  enabled: boolean;
};
export type CruiseConcert = {
  title: string;
  artists: string[];
  description: string;
};
export type SectionDeck = "upper" | "lower";
export type SectionSide = "starboard" | "port" | "center";
export type SectionView = "" | "stage" | "river" | "city";
// A bookable area of a dynamic sailing. remaining is computed by the server.
export type DynamicSection = {
  id: string;
  name_th: string;
  name_en: string;
  deck: SectionDeck;
  side: SectionSide;
  view: SectionView;
  capacity: number;
  table_step: 1 | 2;
  max_party: number;
  seat_price: number;
  sort_order: number;
  remaining?: number;
};
export type DynamicPlacement = {
  section_id: string;
  name_th: string;
  name_en: string;
  deck: SectionDeck;
  side: SectionSide;
  view: SectionView;
  table: string;
  footprint: number;
  seat_price: number;
};
export type DynamicProposal = {
  possible: boolean;
  reason: "" | "no_section" | "party_too_large" | "full";
  placement?: DynamicPlacement;
  seat_ids: string[];
  guests: number;
  total: number;
  matches_preference: boolean;
  alternatives: DynamicSection[];
};
export type Sailing = {
  id: string;
  vessel_id: string;
  title: string;
  departure_at: string | null;
  boarding_at: string | null;
  pier: string;
  status: "draft" | "published" | "closed";
  revision: number;
  tables: SailingTable[];
  verified?: boolean;
  extras?: CruiseExtra[];
  concert?: CruiseConcert;
  // Missing on older data: treat as "fixed".
  booking_mode?: "fixed" | "dynamic";
  sections?: DynamicSection[];
};
export type CruiseReservation = {
  dynamic?: DynamicPlacement;
  seat_ids?: string[];
  extra_seats?: Record<string, number>;
  combine_tables?: boolean;
  id: string;
  sailing_id: string;
  title: string;
  vessel: string;
  departure_at: string | null;
  pier: string;
  table_ids: string[];
  guest_count: number;
  total: number;
  status: "held" | "confirmed" | "cancelled" | "expired";
  expires_at: string;
  table_total?: number;
  extras_total?: number;
  notes?: string;
  requests?: string[];
  customer_name?: string;
  customer_phone?: string;
  /** Who is travelling; they add up to guest_count and every guest takes a seat. */
  adults?: number;
  children?: number;
  items?: {
    id: string;
    name: string;
    category: string;
    quantity: number;
    unit_price: number;
  }[];
};
export type CruiseReservationDetail = CruiseReservation & {
  payment?: {
    charge_id: string;
    status: string;
    review_reason: string;
    checked_at: string | null;
  };
  email: string;
  boarding_at: string | null;
  demo_payment: boolean;
  /** Every table on the sailing's plan, so a ticket can mark where the guest sits. */
  plan?: {
    id: string;
    section: string;
    side: "left" | "right" | "";
    deck: "upper" | "lower";
    seats: number;
    x: number;
    y: number;
  }[];
  tickets: {
    id: string;
    number: string;
    table_id: string;
    ordinal: number;
    checked_in_at: string | null;
  }[];
  emails: {
    kind: "booking" | "tickets";
    attempts: number;
    sent_at: string | null;
    stopped_at: string | null;
  }[];
};
export const sailingDate = (value: string | null, en = false) =>
  value
    ? new Intl.DateTimeFormat(en ? "en-GB" : "th-TH", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Bangkok",
      }).format(new Date(value))
    : en
      ? "To be confirmed"
      : "รอยืนยัน";
