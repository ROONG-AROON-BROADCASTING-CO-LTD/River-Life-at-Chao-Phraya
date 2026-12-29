import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import PolicyLinks from "../shared/PolicyLinks";
import CruisePayment from "./CruisePayment";
import CruiseBookingComplete from "./CruiseBookingComplete";
import LiveCruiseBooking from "./LiveCruiseBooking";
import BuffetPlan from "./BuffetPlan";
import BookingPreview from "./BookingPreview";
import BookingExtras, { useExtrasState } from "./BookingExtras";
import { api, ApiError, money } from "../../data/api";
import {
  sailingDate,
  cruiseDisplayText,
  type CruiseReservation,
  type Sailing,
  type SailingTable,
} from "../../data/cruises";
import type { Language } from "../../data/i18n";
import { sectionById } from "../../data/buffetSections";
import {
  fareTotal,
  sectionAvailability,
  sectionsOnSailing,
  wholeTablesChoice,
  OTHER_SECTION,
  type SectionAvailability,
} from "../../data/buffetBooking";
import { seatLabel, seatListWithExtras } from "./seatLabel";
import "../../BookingPreview.css";
import "../../BuffetBooking.css";

type Mode = "seats" | "table";
const MAX_GUESTS = 40;
const DRAFT_KEY = "riverlife.buffet.draft";
const STEP_COUNT = 4;

type Draft = {
  sailingId: string;
  name: string;
  email: string;
  phone: string;
  adults: number;
  children: number;
  section: string | null;
  mode: Mode;
  selected: string[];
  extraSeats: Record<string, number>;
  combine: boolean;
  step: number;
};

// Google sign-in leaves the page and comes back, so the unfinished booking is kept for the
// tab. It is cleared once seats are held, and it never leaves this browser.
function readDraft(): Partial<Draft> {
  try {
    return JSON.parse(
      sessionStorage.getItem(DRAFT_KEY) || "{}",
    ) as Partial<Draft>;
  } catch {
    return {};
  }
}

const emailOk = (value: string) =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
const phoneOk = (value: string) => {
  const digits = value.replace(/\D/g, "");
  return (
    /^[+0-9()\-.\s]+$/.test(value) && digits.length >= 8 && digits.length <= 15
  );
};
const whole = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;

export default function BuffetBooking(props: {
  language: Language;
  authenticated: boolean;
  accountName?: string;
  accountEmail?: string;
  onLogin: (email?: string) => void;
  onOrders: () => void;
  onContact: () => void;
  onBack: () => void;
}) {
  const {
    language,
    authenticated,
    accountName = "",
    accountEmail: rawAccountEmail = "",
    onLogin,
    onOrders,
    onContact,
    onBack,
  } = props;
  // Only a real address is trusted: the app shows placeholder text until the account has loaded.
  const accountEmail = emailOk(rawAccountEmail) ? rawAccountEmail.trim() : "";
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const draft = useRef(readDraft()).current;
  const [sailings, setSailings] = useState<Sailing[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sailingId, setSailingId] = useState(() => {
    const linked = new URLSearchParams(window.location.search).get("sailing");
    if (linked) return linked;
    if (draft.sailingId) return draft.sailingId;
    try {
      return sessionStorage.getItem("riverlife.cruise.sailing") ?? "";
    } catch {
      return "";
    }
  });
  const sailingIdRef = useRef(sailingId);
  sailingIdRef.current = sailingId;
  const [step, setStep] = useState(
    Math.min(Math.max(draft.step ?? 0, 0), STEP_COUNT - 1),
  );
  const [name, setName] = useState(draft.name ?? "");
  const [email, setEmail] = useState(draft.email ?? "");
  const [phone, setPhone] = useState(draft.phone ?? "");
  const [adults, setAdults] = useState(draft.adults ?? 2);
  const [children, setChildren] = useState(draft.children ?? 0);
  const [touched, setTouched] = useState(false);
  const [section, setSection] = useState<string | null>(draft.section ?? null);
  const [preview, setPreview] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<Mode>(draft.mode ?? "seats");
  const [selected, setSelected] = useState<string[]>(draft.selected ?? []);
  const [extraSeats, setExtraSeats] = useState<Record<string, number>>(
    draft.extraSeats ?? {},
  );
  const [combine, setCombine] = useState(draft.combine ?? false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CruiseReservation | null>(null);
  const [paymentVerified, setPaymentVerified] = useState(false);
  const [existingHold, setExistingHold] = useState<CruiseReservation | null>(
    null,
  );
  const [emailWas, setEmailWas] = useState("");
  const [now, setNow] = useState(Date.now());
  const heading = useRef<HTMLHeadingElement>(null);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const nameEdited = useRef(!!draft.name);
  const sailing = sailings.find((item) => item.id === sailingId);
  const extras = useExtrasState(sailing?.extras ?? []);
  const returnPayment = new URLSearchParams(window.location.search).get(
    "payment",
  );
  const guests = adults + children;

  // Sailings, refreshed so a seat taken by someone else disappears from the plan.
  useEffect(() => {
    let stopped = false;
    const load = () =>
      api<Sailing[]>("/sailings?vessel=unicorn")
        .then((data) => {
          if (stopped) return;
          setSailings(data);
          setLoadError("");
          // A remembered sailing that is no longer on sale is cleared, never swapped for another
          // date; with nothing remembered, a lone sailing is chosen for the customer.
          const previous = sailingIdRef.current;
          if (data.some((item) => item.id === previous)) return;
          if (previous) {
            setSailingId("");
            setSection(null);
            setSelected([]);
            setExtraSeats({});
            setNotice(
              t(
                "รอบที่เลือกไม่เปิดรับจองแล้ว กรุณาเลือกรอบใหม่ ระบบไม่ได้เปลี่ยนรอบให้คุณ",
                "Your selected sailing is unavailable. Please choose another sailing; your selection has not been switched.",
              ),
            );
            setStep(0);
          } else if (data.length === 1) {
            setSailingId(data[0].id);
          }
        })
        .catch(() => {
          if (!stopped) {
            setLoadError(
              t(
                "โหลดรอบเรือไม่ได้ กรุณาลองใหม่",
                "Unable to load sailings. Please retry.",
              ),
            );
            setSailings([]);
          }
        })
        .finally(() => {
          if (!stopped) setLoading(false);
        });
    void load();
    const timer = setInterval(load, 15000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [en]);

  useEffect(() => {
    try {
      if (sailingId)
        sessionStorage.setItem("riverlife.cruise.sailing", sailingId);
    } catch {
      /* The booking still works without browser storage. */
    }
  }, [sailingId]);

  // The account fills in the name and email; the email is where tickets are sent.
  useEffect(() => {
    if (!nameEdited.current && accountName) setName(accountName.slice(0, 60));
  }, [accountName]);
  useEffect(() => {
    if (authenticated && accountEmail && email !== accountEmail) {
      if (email) setEmailWas(email);
      setEmail(accountEmail);
    }
  }, [authenticated, accountEmail]);

  // Coming back from the payment provider.
  useEffect(() => {
    if (!authenticated || !returnPayment) return;
    let stopped = false;
    void api<CruiseReservation>(
      `/me/cruise-reservations/${encodeURIComponent(returnPayment)}`,
    )
      .then((saved) => {
        if (stopped) return;
        setResult(saved);
        setNow(Date.now());
        if (saved.status === "confirmed") setPaymentVerified(true);
      })
      .catch(() => {
        if (!stopped)
          setError(
            t(
              "โหลดรายการชำระเงินไม่ได้ กรุณาเปิดรายการจองของฉัน",
              "Unable to resume payment. Open My reservations.",
            ),
          );
      });
    return () => {
      stopped = true;
    };
  }, [authenticated, returnPayment]);

  useEffect(() => {
    if (!result) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [result]);

  // Keep the unfinished booking for this tab (see readDraft).
  useEffect(() => {
    if (result) {
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        /* nothing to clear */
      }
      return;
    }
    const value: Draft = {
      sailingId,
      name,
      email,
      phone,
      adults,
      children,
      section,
      mode,
      selected,
      extraSeats,
      combine,
      step,
    };
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(value));
    } catch {
      /* The booking still works without browser storage. */
    }
  }, [
    sailingId,
    name,
    email,
    phone,
    adults,
    children,
    section,
    mode,
    selected,
    extraSeats,
    combine,
    step,
    result,
  ]);

  const tables = sailing?.tables ?? [];
  const sectionList = sectionsOnSailing(tables);
  const sections = sectionList.map((item) =>
    sectionAvailability(tables, item.id, guests),
  );
  const current: SectionAvailability | undefined =
    section === null ? undefined : sections.find((item) => item.id === section);
  const chosen = tables.filter((table) =>
    selected.some((id) => id === table.id || id.startsWith(table.id + ":")),
  );
  const seatMode = mode === "seats";
  const extraFor = (table: SailingTable) =>
    seatMode
      ? 0
      : Math.max(
          0,
          Math.min(extraSeats[table.id] ?? 0, table.max_extra_seats ?? 0),
        );
  const extraMap = Object.fromEntries(
    chosen.map((table) => [table.id, extraFor(table)]),
  );
  const fare = fareTotal(mode, chosen, selected, extraMap);
  const total = fare + extras.total;
  const tableChoice = wholeTablesChoice(chosen, extraMap, guests);
  const sameDeck = new Set(chosen.map((table) => table.deck)).size <= 1;
  const seatsValid =
    seatMode &&
    selected.length === guests &&
    selected.every((id) =>
      tables.some(
        (table) =>
          (table.section ?? "") === section &&
          (table.available_seats ?? []).includes(id),
      ),
    );
  // Tables on different decks stay separate, so a ticked "together" choice is dropped.
  useEffect(() => {
    if (combine && !sameDeck) setCombine(false);
  }, [combine, sameDeck]);
  const tablesValid =
    !seatMode &&
    tableChoice.ok &&
    chosen.length === selected.length &&
    chosen.every(
      (table) => table.available && (table.section ?? "") === section,
    ) &&
    (!combine || (chosen.length >= 2 && sameDeck));
  const seatChoiceValid =
    !!sailing && !loadError && (seatsValid || tablesValid);
  const detailsErrors = {
    sailing: !sailing,
    name: name.trim().length < 2 || name.trim().length > 60,
    email: !emailOk(email),
    phone: !phoneOk(phone),
    party:
      !whole(adults, 1, MAX_GUESTS) ||
      !whole(children, 0, MAX_GUESTS - 1) ||
      guests > MAX_GUESTS,
  };
  const detailsValid = !Object.values(detailsErrors).some(Boolean);
  const sectionOpen =
    !!current && ["ok", "seats-only", "tables-only"].includes(current.verdict);

  // A seat someone else just paid for leaves the choice; say so instead of failing at payment.
  useEffect(() => {
    if (!sailing || selected.length === 0) return;
    const still = selected.filter((id) =>
      seatMode
        ? tables.some((table) => (table.available_seats ?? []).includes(id))
        : tables.some((table) => table.id === id && table.available),
    );
    if (still.length !== selected.length) {
      setSelected(still);
      setNotice(
        t(
          "บางที่นั่งที่คุณเลือกเพิ่งมีคนจองไป กรุณาเลือกที่นั่งใหม่",
          "Some seats you chose were just taken. Please choose again.",
        ),
      );
      if (step === 3) setStep(2);
    }
  }, [sailing]);

  // A restored draft only goes as far as its answers still allow.
  useEffect(() => {
    if (loading || result) return;
    if (step >= 1 && !detailsValid) setStep(0);
    else if (step >= 2 && !sectionOpen) setStep(1);
    else if (step >= 3 && !seatChoiceValid) setStep(2);
  }, [loading, step, detailsValid, sectionOpen, seatChoiceValid]);

  const move = (next: number) => {
    setStep(next);
    setError("");
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    });
  };
  const resetChoice = () => {
    setSelected([]);
    setExtraSeats({});
    setCombine(false);
    setNotice("");
    attempt.current = null;
  };
  const pickSection = (item: SectionAvailability) => {
    if (!["ok", "seats-only", "tables-only"].includes(item.verdict)) return;
    setSection(item.id);
    setMode(item.canSeats ? "seats" : "table");
    resetChoice();
    move(2);
  };
  const toggle = (id: string) => {
    attempt.current = null;
    setNotice("");
    setSelected((previous) => {
      if (previous.includes(id))
        return previous.filter((value) => value !== id);
      // One chair per guest: a full party asks to untick before adding another.
      if (seatMode && previous.length >= guests) return previous;
      return [...previous, id];
    });
  };

  async function reserve() {
    if (!authenticated) {
      onLogin(emailOk(email) ? email.trim() : undefined);
      return;
    }
    if (!seatChoiceValid || !detailsValid || !extras.ok || busy) return;
    const body = JSON.stringify({
      sailing_id: sailingId,
      table_ids: seatMode ? [] : [...selected].sort(),
      combine_tables: !seatMode && combine && chosen.length >= 2,
      extra_seats: seatMode
        ? {}
        : Object.fromEntries(
            chosen
              .filter((table) => extraFor(table) > 0)
              .map((table) => [table.id, extraFor(table)]),
          ),
      seat_ids: seatMode ? [...selected].sort() : [],
      guest_count: guests,
      adults,
      children,
      expected_total: total,
      extras: extras.selected
        .map((item) => ({ id: item.id, quantity: extras.quantities[item.id] }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      notes: extras.notes,
      requests: [...extras.requests].sort(),
      customer_name: name.trim(),
      customer_phone: phone.trim(),
    });
    if (attempt.current?.body !== body)
      attempt.current = { body, key: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const saved = await api<CruiseReservation>("/cruise-reservations", {
        method: "POST",
        headers: { "Idempotency-Key": attempt.current.key },
        body,
      });
      setResult(saved);
      setNow(Date.now());
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // An unpaid hold of this customer is different from a seat being sold.
        try {
          const all = await api<CruiseReservation[]>("/me/cruise-reservations");
          const held = Array.isArray(all)
            ? all.find(
                (item) =>
                  item.status === "held" &&
                  Date.parse(item.expires_at) > Date.now(),
              )
            : undefined;
          if (held) {
            setExistingHold(held);
            setError(
              t(
                "คุณมีรายการจองเดิมรอชำระเงิน กรุณาชำระรายการเดิม หรือยกเลิกรายการเดิมก่อนจองใหม่",
                "You have an unpaid reservation. Continue its payment or cancel it before making a new reservation.",
              ),
            );
            return;
          }
        } catch {
          setError(
            t(
              "ตรวจรายการจองค้างไม่ได้ กรุณาลองอีกครั้ง หรือเปิดรายการจองของฉัน",
              "Unable to check existing reservations. Retry or open My reservations.",
            ),
          );
          return;
        }
        attempt.current = null;
        // Back to the seats first: moving clears the message, so the message is set after.
        move(2);
        try {
          setSailings(await api<Sailing[]>("/sailings?vessel=unicorn"));
          setError(
            t(
              "สำรองไม่สำเร็จ ที่นั่ง ราคา หรือเงื่อนไขอาจเปลี่ยนไป อัปเดตผังล่าสุดแล้ว กรุณาเลือกที่นั่งว่างอีกครั้ง",
              "Reservation could not be completed. Availability or prices may have changed. The plan is updated; please choose your seats again.",
            ),
          );
        } catch {
          setLoadError(
            t(
              "อัปเดตผังไม่ได้ กรุณาลองโหลดใหม่",
              "Unable to refresh availability. Please reload.",
            ),
          );
        }
        return;
      }
      setError(
        e instanceof Error
          ? e.message
          : t("สำรองที่นั่งไม่สำเร็จ", "Unable to reserve"),
      );
    } finally {
      setBusy(false);
    }
  }
  async function cancelExistingHold() {
    if (!existingHold || busy) return;
    setBusy(true);
    setError("");
    try {
      await api(
        `/me/cruise-reservations/${encodeURIComponent(existingHold.id)}/cancel`,
        {
          method: "POST",
        },
      );
      setExistingHold(null);
      attempt.current = null;
      setSailings(await api<Sailing[]>("/sailings?vessel=unicorn"));
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t("ยกเลิกไม่สำเร็จ", "Unable to cancel"),
      );
    } finally {
      setBusy(false);
    }
  }

  // Concert sailings keep their own booking page until that flow is redesigned.
  if (sailing?.booking_mode === "dynamic")
    return <LiveCruiseBooking {...props} />;
  // With nothing on sale the customer sees the preview of the experience, marked "not on sale".
  if (!loading && !loadError && sailings.length === 0) {
    return <BookingPreview language={language} onBack={onBack} />;
  }

  if (result) {
    if (paymentVerified)
      return (
        <CruiseBookingComplete
          id={result.id}
          language={language}
          onOrders={onOrders}
        />
      );
    return (
      <CruisePayment
        result={result}
        language={language}
        now={now}
        resume={!!returnPayment}
        headingRef={heading}
        onPaid={() => setPaymentVerified(true)}
        onOrders={onOrders}
        onContact={onContact}
      />
    );
  }

  const stages = [
    t("ข้อมูลผู้จอง", "Your details"),
    t("เลือกโซน", "Section"),
    t("เลือกที่นั่ง", "Seats"),
    t("ชำระเงิน", "Pay"),
    t("ตั๋ว", "Ticket"),
  ];
  const sectionName = (id: string) => {
    const meta = sectionById(id);
    return meta
      ? en
        ? meta.name_en
        : meta.name_th
      : t("โต๊ะอื่นๆ", "Other tables");
  };
  const deckText = (id: string) => {
    const meta = sectionById(id);
    if (!meta) return "";
    const deck =
      meta.deck === "upper"
        ? t("ชั้นบน · เปิดโล่ง", "Upper deck · open-air")
        : t("ชั้นล่าง · ห้องแอร์", "Lower deck · air-conditioned");
    const side =
      meta.position === "outer"
        ? ` · ${t("โต๊ะริมหัวเรือ", "outer tables, along the bow rim")}`
        : meta.position === "inner"
          ? ` · ${t("โต๊ะกลางหัวเรือ", "inner tables, middle of the bow")}`
          : ` · ${meta.side === "left" ? t("ด้านซ้าย", "left side") : t("ด้านขวา", "right side")}`;
    const back =
      meta.backrest === null
        ? ""
        : meta.backrest
          ? ` · ${t("มีพนักพิง", "backrest")}`
          : ` · ${t("ไม่มีพนักพิง", "no backrest")}`;
    return deck + side + back;
  };
  const verdictText = (item: SectionAvailability) => {
    switch (item.verdict) {
      case "ok":
        return t(
          `ว่างพอสำหรับ ${guests} ท่าน`,
          `Available for your party of ${guests}`,
        );
      case "seats-only":
        return t(
          "ว่าง · เลือกเป็นที่นั่งรายคนเท่านั้น",
          "Available · single seats only",
        );
      case "tables-only":
        return t("ว่าง · จองเป็นโต๊ะเท่านั้น", "Available · whole tables only");
      case "too-few":
        return t(
          `ที่ว่างไม่พอสำหรับ ${guests} ท่าน (เหลือ ${Math.max(item.freeSeats, item.freeTableCapacity)} ที่)`,
          `Not enough room for ${guests} guests (${Math.max(item.freeSeats, item.freeTableCapacity)} places free)`,
        );
      case "sold-out":
        return t("เต็มแล้ว", "Sold out");
      default:
        return t("ไม่มีในรอบนี้", "Not on this sailing");
    }
  };
  const sectionTables = tables
    .filter((table) => (table.section ?? "") === section)
    .sort((a, b) => a.id.localeCompare(b.id));
  const meta = section ? sectionById(section) : undefined;
  const planTables: SailingTable[] = tables.map((table) => ({
    ...table,
    available_seats:
      (table.seat_price ?? 0) > 0 ? (table.available_seats ?? []) : [],
  }));
  // A section sits on one deck; the group of tables with no section can span both.
  const decksOfSection = (
    sectionTables.length
      ? (["upper", "lower"] as const).filter((deck) =>
          sectionTables.some((table) => table.deck === deck),
        )
      : [meta?.deck ?? "upper"]
  ) as ("upper" | "lower")[];
  const chosenTables = [...new Set(selected.map((id) => id.split(":")[0]))];
  const where = seatListWithExtras(selected, extraMap, en);
  const emailMismatch = authenticated && emailWas && emailWas !== accountEmail;
  const guestBlocked = !authenticated;
  const heads = [
    t("จองที่นั่งบน Unicorn Cruise", "Book Unicorn Cruise"),
    t("เลือกโซนที่ต้องการ", "Choose a section"),
    t("เลือกโต๊ะและที่นั่งของคุณ", "Choose your table and seats"),
    t("ตรวจสอบและชำระเงิน", "Review and pay"),
  ];

  return (
    <section className="booking-preview bb">
      <button
        className="bp-back"
        onClick={step === 0 ? onBack : () => move(step - 1)}
      >
        <ArrowLeft size={17} />
        {step === 0
          ? t("กลับไปรอบล่องเรือ", "Back to cruises")
          : t("ย้อนกลับ", "Back")}
      </button>
      <nav
        className="bp-progress"
        aria-label={t("ขั้นตอนการจอง", "Booking steps")}
      >
        {stages.map((label, index) => (
          <button
            key={label}
            type="button"
            aria-current={Math.min(step, 3) === index ? "step" : undefined}
            disabled={index >= step}
            onClick={() => move(index)}
          >
            <span>{index < step ? <Check size={16} /> : index + 1}</span>
            <strong>{label}</strong>
          </button>
        ))}
      </nav>
      <PolicyLinks language={language} />
      <div className="bp-heading-row">
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {heads[step]}
          </h1>
          <p>
            {sailing
              ? `${cruiseDisplayText(sailing.title)} · ${sailingDate(sailing.departure_at, en)}`
              : t(
                  "เริ่มจากกรอกข้อมูลผู้จอง",
                  "Start with your booking details",
                )}
          </p>
        </div>
      </div>
      {step <= 1 &&
        sailing &&
        (sailing.concert?.title ||
          sailing.concert?.description ||
          sailing.concert?.artists?.length) && (
          <section className="bp-concert" aria-labelledby="bp-concert-title">
            <span className="bp-extras-eyebrow">
              {t("คอนเสิร์ตบนเรือ", "CONCERT ON BOARD")}
            </span>
            <h2 id="bp-concert-title">
              {sailing.concert?.title ||
                t("เกี่ยวกับคอนเสิร์ต", "About the concert")}
            </h2>
            {!!sailing.concert?.artists?.length && (
              <p className="bp-concert-artists">
                {sailing.concert.artists.join(" · ")}
              </p>
            )}
            {sailing.concert?.description && (
              <p>{sailing.concert.description}</p>
            )}
          </section>
        )}
      {error && (
        <p className="bp-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="bb-notice" role="alert">
          {notice}
        </p>
      )}
      {loadError && (
        <p className="bp-error" role="alert">
          {loadError}{" "}
          <button
            className="bp-text-button"
            onClick={() => window.location.reload()}
          >
            {t("โหลดใหม่", "Reload")}
          </button>
        </p>
      )}
      {existingHold && (
        <div
          className="bp-review-block"
          aria-label={t("รายการรอชำระเดิม", "Existing unpaid reservation")}
        >
          <h2>{t("รายการรอชำระเดิม", "Existing unpaid reservation")}</h2>
          <p>
            {seatListWithExtras(
              existingHold.seat_ids?.length
                ? existingHold.seat_ids
                : existingHold.table_ids,
              existingHold.extra_seats,
              en,
            )}
            {" · "}
            {money(existingHold.total)}
          </p>
          <div className="bp-actions">
            <button
              className="bp-primary"
              disabled={busy}
              onClick={() => {
                if (Date.parse(existingHold.expires_at) <= Date.now()) {
                  setExistingHold(null);
                  setError(
                    t(
                      "รายการเดิมหมดเวลาแล้ว กรุณาลองจองอีกครั้ง",
                      "The previous hold expired. Please retry your reservation.",
                    ),
                  );
                  return;
                }
                setResult(existingHold);
                setNow(Date.now());
                setExistingHold(null);
                setError("");
              }}
            >
              {t("ชำระรายการเดิม", "Pay existing reservation")}
            </button>
            <button
              className="bp-secondary"
              disabled={busy}
              onClick={() => void cancelExistingHold()}
            >
              {t(
                "ยกเลิกรายการเดิมเพื่อจองใหม่",
                "Cancel previous reservation to book again",
              )}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <p role="status">{t("กำลังโหลดรอบเรือ…", "Loading sailings…")}</p>
      ) : !loadError && sailings.length === 0 ? (
        <p role="status">
          {t(
            "ขณะนี้ยังไม่มีรอบเปิดจอง กรุณากลับมาดูใหม่",
            "No sailings are open for booking yet. Please check back soon.",
          )}
        </p>
      ) : (
        <div className="bb-layout">
          <div className="bb-main">
            {step === 0 && (
              <form
                className="bb-details"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  setTouched(true);
                  if (detailsValid) move(1);
                }}
              >
                <label>
                  {t("รอบเดินทาง (เวลาไทย) *", "Sailing (Bangkok time) *")}
                  <select
                    id="sale-sailing"
                    value={sailingId}
                    onChange={(e) => {
                      setSailingId(e.target.value);
                      setSection(null);
                      resetChoice();
                    }}
                  >
                    <option value="">
                      {t("กรุณาเลือกรอบ", "Select a sailing")}
                    </option>
                    {sailings.map((item) => (
                      <option value={item.id} key={item.id}>
                        {cruiseDisplayText(item.title)} ·{" "}
                        {sailingDate(item.departure_at, en)}
                      </option>
                    ))}
                  </select>
                  {touched && detailsErrors.sailing && (
                    <small role="alert">
                      {t("กรุณาเลือกรอบ", "Please choose a sailing")}
                    </small>
                  )}
                </label>
                {sailing && (
                  <p className="bb-fixed">
                    {cruiseDisplayText(sailing.pier)} ·{" "}
                    {t("ขึ้นเรือ", "Boarding")}{" "}
                    {sailingDate(sailing.boarding_at, en)}
                  </p>
                )}
                <div className="bp-fields">
                  <label>
                    {t("ชื่อผู้จอง *", "Booking name *")}
                    <input
                      required
                      maxLength={60}
                      autoComplete="name"
                      value={name}
                      onChange={(e) => {
                        nameEdited.current = true;
                        setName(e.target.value);
                      }}
                    />
                    {touched && detailsErrors.name && (
                      <small role="alert">
                        {t("กรุณากรอกชื่อ", "Please enter your name")}
                      </small>
                    )}
                  </label>
                  <label>
                    {t("อีเมล *", "Email *")}
                    <input
                      required
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      maxLength={254}
                      value={email}
                      readOnly={authenticated && !!accountEmail}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                    {authenticated && accountEmail && (
                      <small>
                        {t(
                          "ตั๋วจะส่งไปที่อีเมลบัญชีของคุณ",
                          "Tickets are sent to your account email",
                        )}
                      </small>
                    )}
                    {touched && detailsErrors.email && (
                      <small role="alert">
                        {t(
                          "กรุณากรอกอีเมลให้ถูกต้อง",
                          "Please enter a valid email",
                        )}
                      </small>
                    )}
                  </label>
                  <label>
                    {t("เบอร์โทรศัพท์ *", "Phone number *")}
                    <input
                      required
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      maxLength={30}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                    {touched && detailsErrors.phone && (
                      <small role="alert">
                        {t(
                          "กรุณากรอกเบอร์โทรให้ถูกต้อง (8–15 หลัก)",
                          "Please enter a valid phone number (8–15 digits)",
                        )}
                      </small>
                    )}
                  </label>
                </div>
                <div
                  className="bb-party"
                  role="group"
                  aria-label={t("จำนวนผู้เดินทาง", "Guests")}
                >
                  {(
                    [
                      ["adults", t("ผู้ใหญ่", "Adults"), adults, setAdults, 1],
                      [
                        "children",
                        t("เด็ก", "Children"),
                        children,
                        setChildren,
                        0,
                      ],
                    ] as const
                  ).map(([key, label, value, set, min]) => (
                    <div key={key} className="bb-stepper">
                      <span id={`bb-${key}`}>{label}</span>
                      <button
                        type="button"
                        aria-label={`${t("ลด", "Fewer")} ${label}`}
                        disabled={value <= min}
                        onClick={() => {
                          set(value - 1);
                          resetChoice();
                        }}
                      >
                        −
                      </button>
                      <output aria-labelledby={`bb-${key}`}>{value}</output>
                      <button
                        type="button"
                        aria-label={`${t("เพิ่ม", "More")} ${label}`}
                        disabled={guests >= MAX_GUESTS}
                        onClick={() => {
                          set(value + 1);
                          resetChoice();
                        }}
                      >
                        +
                      </button>
                    </div>
                  ))}
                  <p className="bp-muted">
                    {t(
                      `รวม ${guests} ท่าน · เด็กและผู้ใหญ่ต่างใช้ 1 ที่นั่ง ราคาตามโซนที่เลือก`,
                      `${guests} guest${guests === 1 ? "" : "s"} · children and adults each take a seat at the section's price`,
                    )}
                  </p>
                </div>
                {!authenticated && (
                  <p className="bp-muted">
                    {t(
                      "เลือกโซนและที่นั่งได้เลยโดยไม่ต้องมีบัญชี คุณจะสร้างบัญชีหรือเข้าสู่ระบบก่อนชำระเงิน",
                      "You can choose your section and seats without an account. You will create an account or log in before you pay.",
                    )}
                  </p>
                )}
                <button className="bp-primary" type="submit">
                  {t("เลือกโซน", "Choose a section")} <ArrowRight size={18} />
                </button>
              </form>
            )}

            {step === 1 && sailing && (
              <>
                <p className="bp-muted">
                  {t(
                    `ผู้เดินทาง ${adults} ผู้ใหญ่${children ? ` · ${children} เด็ก` : ""} — คลิกโซนบนผังเรือเพื่อดูว่ามีที่ว่างพอหรือไม่`,
                    `${adults} adult${adults === 1 ? "" : "s"}${children ? ` · ${children} child${children === 1 ? "" : "ren"}` : ""} — click a section on the ship plan to see whether there is room for your party`,
                  )}
                </p>
                {/* Tables that belong to no section have no place on the plan to click: offer them here. */}
                {sections.some((item) => !item.id) && (
                <ul className="bb-sections">
                  {sections
                    .filter((item) => !item.id)
                    .map((item) => {
                      const open = ["ok", "seats-only", "tables-only"].includes(item.verdict);
                      return (
                        <li key="other">
                          <button
                            type="button"
                            className={`bb-section bb-${item.verdict}`}
                            disabled={!open}
                            aria-pressed={section === item.id}
                            onClick={() => pickSection(item)}
                          >
                            <span className="bb-code">—</span>
                            <span className="bb-body">
                              <strong>{sectionName(item.id)}</strong>
                              <small>{deckText(item.id)}</small>
                            </span>
                            <span className="bb-verdict">{verdictText(item)}</span>
                          </button>
                        </li>
                      );
                    })}
                </ul>
                )}
                <div className="bb-decks">
                  {(["upper", "lower"] as const).map((deck) => (
                    <div key={deck}>
                      <h3>
                        {deck === "upper"
                          ? t("ชั้นบน", "Upper deck")
                          : t("ชั้นล่าง", "Lower deck")}
                      </h3>
                      <BuffetPlan
                        tables={planTables}
                        deck={deck}
                        language={language}
                        focusSection={preview ?? section ?? undefined}
                        sectionPicker={{
                          active: preview ?? section ?? undefined,
                          // Every section with tables can be clicked, so a guest also learns why one is not open.
                          pickable: sections.filter((item) => item.id).map((item) => item.id),
                          onPick: setPreview,
                        }}
                      />
                    </div>
                  ))}
                </div>
                {(() => {
                  const chosenZone = sections.find((item) => item.id === preview);
                  if (!chosenZone || !preview) return null;
                  const open = ["ok", "seats-only", "tables-only"].includes(chosenZone.verdict);
                  return (
                    <div className="bb-picked" role="status">
                      <strong>
                        {preview} · {sectionName(preview)}
                      </strong>
                      <small>{deckText(preview)}</small>
                      <span className="bb-verdict">
                        {open && <Check size={15} aria-hidden="true" />}
                        {verdictText(chosenZone)}
                      </span>
                      <span className="bb-left">
                        {t(
                          `เหลือ ${chosenZone.freeTables.length} โต๊ะ จาก ${chosenZone.tables.length} · ${chosenZone.freeSeats} ที่นั่ง`,
                          `${chosenZone.freeTables.length} of ${chosenZone.tables.length} tables left · ${chosenZone.freeSeats} seats`,
                        )}
                      </span>
                      <span className="bb-prices">
                        {chosenZone.fromSeat !== null && (
                          <>
                            {t("ที่นั่งละ", "Seat")} {money(chosenZone.fromSeat)}{" "}
                          </>
                        )}
                        {chosenZone.fromTable !== null && (
                          <>
                            · {t("ทั้งโต๊ะ", "Table")} {money(chosenZone.fromTable)}
                          </>
                        )}
                      </span>
                      <button
                        type="button"
                        className="bp-primary"
                        disabled={!open}
                        onClick={() => pickSection(chosenZone)}
                      >
                        {t(`เลือกโซน ${preview}`, `Choose section ${preview}`)} <ArrowRight size={18} />
                      </button>
                    </div>
                  );
                })()}
              </>
            )}

            {step === 2 && sailing && current && (
              <>
                <h2 className="bb-subhead">
                  {section || "—"} · {sectionName(section ?? OTHER_SECTION)}
                </h2>
                <div className="bb-choices">
                  {current.canSeats && current.canTables && (
                    <div
                      className="bp-mode"
                      role="group"
                      aria-label={t(
                        "รูปแบบการจอง",
                        "How would you like to book?",
                      )}
                    >
                      {(["seats", "table"] as const).map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={mode === value}
                          onClick={() => {
                            if (mode === value) return;
                            setMode(value);
                            resetChoice();
                          }}
                        >
                          <strong>
                            {value === "seats"
                              ? t("เลือกเป็นที่นั่ง", "Choose seats")
                              : t("จองทั้งโต๊ะ", "Book a whole table")}
                          </strong>
                          <small>
                            {value === "seats"
                              ? t(
                                  "จ่ายตามจำนวนเก้าอี้ อาจนั่งร่วมโต๊ะกับท่านอื่น",
                                  "Pay per chair · may share a table",
                                )
                              : t(
                                  "ได้ทั้งโต๊ะเป็นของคุณ",
                                  "The whole table is yours",
                                )}
                          </small>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <p className="bp-muted" role="status">
                  {seatMode
                    ? t(
                        `เลือกเก้าอี้ ${guests} ตัวให้ครบจำนวนผู้เดินทาง · เลือกแล้ว ${selected.length}/${guests}`,
                        `Choose ${guests} chair${guests === 1 ? "" : "s"}, one per guest · chosen ${selected.length}/${guests}`,
                      )
                    : t(
                        "แตะโต๊ะว่างเพื่อจองทั้งโต๊ะ · ราคาต่อโต๊ะ",
                        "Tap a free table to book all of it · priced per table",
                      )}
                </p>
                {decksOfSection.map((deck) => (
                  <div key={deck}>
                    {decksOfSection.length > 1 && (
                      <h3>
                        {deck === "upper"
                          ? t("ชั้นบน", "Upper deck")
                          : t("ชั้นล่าง", "Lower deck")}
                      </h3>
                    )}
                    <BuffetPlan
                      tables={planTables}
                      deck={deck}
                      language={language}
                      focusSection={section ?? OTHER_SECTION}
                      mode={mode}
                      selected={selected}
                      onToggle={toggle}
                      zoom
                    />
                  </div>
                ))}
                {!seatMode && chosen.length > 0 && (
                  <div
                    className="bp-extra-seats"
                    aria-label={t("เพิ่มที่นั่งในโต๊ะ", "Extra seats")}
                  >
                    {chosen.map((table) => {
                      const max = table.max_extra_seats ?? 0;
                      const n = extraFor(table);
                      return (
                        <div key={table.id}>
                          <strong>{seatLabel(table.id, en)}</strong>
                          <span>
                            {table.seats} {t("ที่นั่ง", "seats")} ·{" "}
                            {money(table.price)}
                          </span>
                          {max === 0 && (
                            <small>
                              {t(
                                "ไม่เปิดให้เพิ่มที่นั่ง",
                                "No extra seats at this table",
                              )}
                            </small>
                          )}
                          {max > 0 && (table.seat_price ?? 0) > 0 && (
                            <div className="bp-quantity">
                              <span>
                                {t("เพิ่มที่นั่ง", "Extra seats")} +
                                {money(table.seat_price ?? 0)}{" "}
                                {t("/ ที่นั่ง", "each")} ·{" "}
                                {t("สูงสุด", "up to")} {max}
                              </span>
                              <button
                                type="button"
                                aria-label={`${t("ลดที่นั่งเพิ่ม", "Fewer extra seats")} ${table.id}`}
                                disabled={n === 0}
                                onClick={() =>
                                  setExtraSeats((p) => ({
                                    ...p,
                                    [table.id]: Math.max(0, n - 1),
                                  }))
                                }
                              >
                                −
                              </button>
                              <output>{n}</output>
                              <button
                                type="button"
                                aria-label={`${t("เพิ่มที่นั่งเพิ่ม", "More extra seats")} ${table.id}`}
                                disabled={n >= max}
                                onClick={() =>
                                  setExtraSeats((p) => ({
                                    ...p,
                                    [table.id]: n + 1,
                                  }))
                                }
                              >
                                +
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {chosen.length >= 2 &&
                      (sameDeck ? (
                        <label className="bp-combine">
                          <input
                            type="checkbox"
                            checked={combine}
                            onChange={(e) => setCombine(e.target.checked)}
                          />
                          {t(
                            "จัดโต๊ะที่เลือกให้ติดกัน",
                            "Set the chosen tables up together",
                          )}
                        </label>
                      ) : (
                        <p className="bp-muted" role="status">
                          {t(
                            "โต๊ะต่างชั้นจัดให้ติดกันไม่ได้ ต้องอยู่ชั้นเดียวกัน โต๊ะจะแยกกันตามผัง",
                            "Tables on different decks cannot be set up together; they must be on the same deck. They stay separate.",
                          )}
                        </p>
                      ))}
                  </div>
                )}
                {!seatMode && selected.length > 0 && !tableChoice.ok && (
                  <p className="bp-error" role="alert">
                    {tableChoice.reason === "few"
                      ? t(
                          `โต๊ะที่เลือกนั่งได้ไม่พอสำหรับ ${guests} ท่าน กรุณาเลือกโต๊ะเพิ่ม หรือเพิ่มที่นั่งเสริม`,
                          `The chosen tables do not seat ${guests} guests. Add a table or extra seats.`,
                        )
                      : t(
                          "เลือกโต๊ะเกินจำนวนที่ต้องใช้ กรุณาเอาโต๊ะออก",
                          "That is more tables than your party needs. Please remove one.",
                        )}
                  </p>
                )}
                <details className="bb-list">
                  <summary>
                    {t(
                      "เลือกจากรายการแทนการแตะบนผัง",
                      "Prefer a list? Choose from here",
                    )}
                  </summary>
                  <ul>
                    {sectionTables.map((table) => (
                      <li key={table.id}>
                        <b>{table.id}</b>
                        <small>
                          {table.side === "left"
                            ? t("ซ้าย", "left")
                            : table.side === "right"
                              ? t("ขวา", "right")
                              : ""}{" "}
                          · {table.seats} {t("ที่นั่ง", "seats")}
                        </small>
                        {seatMode ? (
                          (table.seat_price ?? 0) > 0 ? (
                            Array.from(
                              { length: table.seats },
                              (_, i) => `${table.id}:${i + 1}`,
                            ).map((id, i) => {
                              const free = (
                                table.available_seats ?? []
                              ).includes(id);
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  aria-pressed={selected.includes(id)}
                                  disabled={
                                    !free ||
                                    (!selected.includes(id) &&
                                      selected.length >= guests)
                                  }
                                  onClick={() => toggle(id)}
                                >
                                  {t("ที่นั่ง", "Seat")} {i + 1}
                                </button>
                              );
                            })
                          ) : (
                            <small>
                              {t("ขายเป็นโต๊ะเท่านั้น", "Whole table only")}
                            </small>
                          )
                        ) : (
                          <button
                            type="button"
                            aria-pressed={selected.includes(table.id)}
                            disabled={!table.available}
                            onClick={() => toggle(table.id)}
                          >
                            {table.available
                              ? t("เลือกโต๊ะนี้", "Choose this table")
                              : t("ไม่ว่าง", "Taken")}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
                <div className="bb-nav">
                  <button
                    className="bp-secondary"
                    type="button"
                    onClick={() => move(1)}
                  >
                    {t("เปลี่ยนโซน", "Change section")}
                  </button>
                  <button
                    className="bp-primary"
                    type="button"
                    disabled={!seatChoiceValid}
                    onClick={() => move(3)}
                  >
                    {t("ตรวจสอบรายการ", "Review booking")}{" "}
                    <ArrowRight size={18} />
                  </button>
                </div>
              </>
            )}

            {step === 3 && sailing && (
              <>
                <div className="bp-review-block">
                  <h2>{t("ที่นั่งของคุณ", "Where you will sit")}</h2>
                  <p>
                    <strong>{section || "—"}</strong> ·{" "}
                    {sectionName(section ?? OTHER_SECTION)} · {where}
                    {combine && !seatMode
                      ? ` · ${t("จัดโต๊ะติดกัน", "tables set up together")}`
                      : ""}
                  </p>
                  {decksOfSection
                    .filter((deck) =>
                      chosen.some((table) => table.deck === deck),
                    )
                    .map((deck) => (
                      <BuffetPlan
                        key={deck}
                        tables={planTables}
                        deck={deck}
                        language={language}
                        focusSection={section ?? OTHER_SECTION}
                        mine={chosenTables}
                        mineSeats={seatMode ? selected : []}
                        zoom
                      />
                    ))}
                  <button
                    className="bp-text-button"
                    type="button"
                    onClick={() => move(2)}
                  >
                    {t("แก้ไขที่นั่ง", "Change seats")}
                  </button>
                </div>
                <div className="bp-review-block">
                  <h2>{t("ผู้จอง", "Booked by")}</h2>
                  <p>
                    {name} · {email} · {phone}
                  </p>
                  <p>
                    {adults} {t("ผู้ใหญ่", "adult(s)")}
                    {children
                      ? ` · ${children} ${t("เด็ก", "child(ren)")}`
                      : ""}
                  </p>
                  <button
                    className="bp-text-button"
                    type="button"
                    onClick={() => move(0)}
                  >
                    {t("แก้ไขข้อมูล", "Edit details")}
                  </button>
                </div>
                <BookingExtras state={extras} language={language} />
              </>
            )}
          </div>

          <aside className="bp-summary bb-summary">
            <h2>{t("สรุปรายการ", "Your reservation")}</h2>
            <p>Unicorn Cruise</p>
            <p>
              {sailing
                ? sailingDate(sailing.departure_at, en)
                : t("ยังไม่ได้เลือกรอบ", "Select a sailing")}
            </p>
            <p>
              {guests} {t("ท่าน", "guests")}
              {section !== null && step >= 2
                ? ` · ${section || t("โต๊ะอื่นๆ", "other")}`
                : ""}
            </p>
            <p>{selected.length ? where : "—"}</p>
            {step >= 2 && (
              <div className="bp-price-rows">
                <div>
                  <span>{t("ค่าที่นั่ง", "Seat fare")}</span>
                  <b>{money(fare)}</b>
                </div>
                {extras.selected.map((item) => (
                  <div key={item.id}>
                    <span>
                      {cruiseDisplayText(item.name)} ×{" "}
                      {extras.quantities[item.id]}
                    </span>
                    <b>{money(item.price * extras.quantities[item.id])}</b>
                  </div>
                ))}
              </div>
            )}
            {step >= 2 && (
              <div className="bp-grand-total">
                <span>{t("ยอดรวม", "Total")}</span>
                <strong>{money(total)}</strong>
              </div>
            )}
            <p className="bp-summary-buffet">
              <Check size={16} />
              {t("รวมบุฟเฟ่ต์แล้ว", "Buffet included")}
            </p>
            {extras.requests.length > 0 && (
              <p className="bp-summary-enquiry">
                {extras.requests.length}{" "}
                {t(
                  "คำขอรอยืนยัน · ยังไม่รวมค่าใช้จ่าย",
                  "enquiries pending pricing",
                )}
              </p>
            )}
            {step === 3 && (
              <>
                {guestBlocked && (
                  <p className="bb-account" role="note">
                    {t(
                      "ที่นั่งจะถูกพักไว้ 15 นาทีหลังคุณสร้างบัญชีหรือเข้าสู่ระบบและกดชำระเงิน",
                      "Seats are held for 15 minutes once you have an account and continue to payment.",
                    )}
                  </p>
                )}
                {emailMismatch && (
                  <p className="bb-account" role="note">
                    {t(
                      `ตั๋วจะส่งไปที่อีเมลบัญชีของคุณ (${accountEmail})`,
                      `Tickets will be sent to your account email (${accountEmail}).`,
                    )}
                  </p>
                )}
                <button
                  className="bp-primary"
                  type="button"
                  disabled={
                    busy || !seatChoiceValid || !detailsValid || !extras.ok
                  }
                  onClick={() => void reserve()}
                >
                  {busy
                    ? t("กำลังบันทึก…", "Saving…")
                    : authenticated
                      ? t(`ชำระเงิน ${money(total)}`, `Pay ${money(total)}`)
                      : t(
                          "สร้างบัญชีหรือเข้าสู่ระบบเพื่อชำระเงิน",
                          "Create an account or log in to pay",
                        )}
                  <ArrowRight size={18} />
                </button>
                <small className="bp-summary-hint">
                  {t(
                    "กดชำระเงินเพื่อยอมรับยอดรวมนี้และเวลาพักที่นั่ง 15 นาที · ตั๋วออกหลังระบบยืนยันการชำระเงิน",
                    "By paying you accept this total and the 15-minute hold. Tickets are issued after payment is verified.",
                  )}
                </small>
              </>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
