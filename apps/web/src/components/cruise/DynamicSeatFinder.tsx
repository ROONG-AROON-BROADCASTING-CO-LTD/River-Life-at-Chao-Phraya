import { useState } from "react";
import { api, money } from "../../data/api";
import type {
  DynamicPlacement,
  DynamicProposal,
  DynamicSection,
  Sailing,
} from "../../data/cruises";
import { deckName, sideName, viewName } from "./DynamicSectionsEditor";

// What the customer confirmed: the server re-checks this when the hold is created.
export type DynamicPlan = {
  section_id: string;
  table: string;
  guests: number;
  total: number;
  placement: DynamicPlacement;
};

export const placementText = (p: DynamicPlacement, en: boolean) =>
  `${en ? p.name_en : p.name_th} · ${deckName(p.deck, en)} · ${sideName(p.side, en)}${p.view ? ` · ${viewName(p.view, en)}` : ""}`;
export const dynamicSeatText = (plan: DynamicPlan, en: boolean) =>
  `${en ? "Table" : "โต๊ะ"} ${plan.table} · ${plan.guests} ${en ? (plan.guests === 1 ? "seat" : "seats") : "ที่นั่ง"}`;

// Customers give a party size and where they would like to sit. The server says whether
// that works and which table they would get, and nothing is held until they confirm.
export default function DynamicSeatFinder({
  sailing,
  en,
  plan,
  onPlan,
}: {
  sailing: Sailing;
  en: boolean;
  plan: DynamicPlan | null;
  onPlan: (plan: DynamicPlan | null) => void;
}) {
  const t = (th: string, english: string) => (en ? english : th);
  const sections = sailing.sections ?? [];
  const [guests, setGuests] = useState(2);
  const [deck, setDeck] = useState("");
  const [side, setSide] = useState("");
  const [view, setView] = useState("");
  const [pinned, setPinned] = useState("");
  const [proposal, setProposal] = useState<DynamicProposal | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const decks = [...new Set(sections.map((c) => c.deck))];
  const sides = [...new Set(sections.map((c) => c.side))];
  const views = [...new Set(sections.map((c) => c.view).filter(Boolean))];
  const largest = Math.max(1, ...sections.map((c) => c.max_party));

  const reset = () => {
    setProposal(null);
    setError("");
    onPlan(null);
  };
  async function check(section = "") {
    if (busy) return;
    setBusy(true);
    reset();
    setPinned(section);
    try {
      setProposal(
        await api<DynamicProposal>("/cruise-dynamic/proposal", {
          method: "POST",
          body: JSON.stringify({
            sailing_id: sailing.id,
            guest_count: guests,
            deck: section ? "" : deck,
            side: section ? "" : side,
            view: section ? "" : view,
            section_id: section,
          }),
        }),
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t("ตรวจสอบที่นั่งไม่สำเร็จ", "Unable to check seats"),
      );
    } finally {
      setBusy(false);
    }
  }
  const confirm = () => {
    if (!proposal?.possible || !proposal.placement) return;
    onPlan({
      section_id: proposal.placement.section_id,
      table: proposal.placement.table,
      guests: proposal.guests,
      total: proposal.total,
      placement: proposal.placement,
    });
  };
  const reasonText = (reason: DynamicProposal["reason"]) =>
    reason === "party_too_large"
      ? t(
          `กลุ่มของคุณใหญ่เกินกว่าที่โซนนี้รับต่อการจอง (สูงสุด ${largest} คน) กรุณาแยกเป็นหลายการจอง หรือติดต่อทีมงาน`,
          `Your group is larger than this area takes in one booking (up to ${largest}). Split it into separate bookings or contact us.`,
        )
      : reason === "no_section"
        ? t(
            "ไม่มีโซนที่ตรงกับความต้องการนี้ในรอบนี้",
            "No area on this sailing matches that preference.",
          )
        : t(
            "โซนที่เลือกเต็มสำหรับจำนวนคนนี้แล้ว",
            "That area is full for this group size.",
          );
  const sectionLine = (c: DynamicSection) =>
    `${en ? c.name_en : c.name_th} · ${deckName(c.deck, en)} · ${sideName(c.side, en)}${c.view ? ` · ${viewName(c.view, en)}` : ""}`;
  const select = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    options: [string, string][],
  ) => (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          reset();
        }}
      >
        <option value="">{t("ไม่ระบุ", "No preference")}</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <section className="bp-dynamic" aria-labelledby="bp-dynamic-title">
      <h2 id="bp-dynamic-title">
        {t("บอกเราว่ามากี่คน", "Tell us about your group")}
      </h2>
      <p>
        {t(
          "ระบบจะจัดโต๊ะขนาดพอดีกับกลุ่มของคุณ และแจ้งตำแหน่งให้ยืนยันก่อนชำระเงิน",
          "We set a table that fits your group and show you the position to confirm before you pay.",
        )}
      </p>
      <div className="bp-dynamic-form">
        <label>
          {t("จำนวนผู้เดินทาง", "Number of guests")}
          <input
            type="number"
            min={1}
            max={20}
            value={guests}
            onChange={(e) => {
              setGuests(Math.min(20, Math.max(1, Math.floor(Number(e.target.value) || 1))));
              reset();
            }}
          />
        </label>
        {decks.length > 0 &&
          select(
            t("ชั้น", "Deck"),
            deck,
            setDeck,
            decks.map((d) => [d, deckName(d, en)]),
          )}
        {sides.length > 0 &&
          select(
            t("ฝั่งเรือ", "Side of the boat"),
            side,
            setSide,
            sides.map((d) => [d, sideName(d, en)]),
          )}
        {views.length > 0 &&
          select(
            t("วิว", "View"),
            view,
            setView,
            views.map((d) => [d, viewName(d, en)]),
          )}
        <button
          type="button"
          className="bp-primary"
          disabled={busy}
          onClick={() => void check()}
        >
          {busy ? t("กำลังตรวจสอบ…", "Checking…") : t("ตรวจสอบที่นั่งว่าง", "Check availability")}
        </button>
      </div>
      <ul className="bp-dynamic-areas" aria-label={t("ที่นั่งว่างแต่ละโซน", "Seats left by area")}>
        {sections.map((c) => (
          <li key={c.id}>
            {sectionLine(c)} ·{" "}
            <strong>
              {(c.remaining ?? 0) > 0
                ? t(`เหลือ ${c.remaining} ที่นั่ง`, `${c.remaining} seats left`)
                : t("เต็ม", "Full")}
            </strong>
          </li>
        ))}
      </ul>
      {error && (
        <p className="bp-error" role="alert">
          {error}
        </p>
      )}
      {proposal?.possible && proposal.placement && (
        <div className="bp-dynamic-result is-ok" role="status">
          <h3>
            {plan
              ? t("ยืนยันตำแหน่งแล้ว", "Position confirmed")
              : t("จัดที่นั่งให้ได้", "We can seat your group")}
          </h3>
          <p>
            <strong>{placementText(proposal.placement, en)}</strong>
          </p>
          <p>
            {t("โต๊ะ", "Table")} {proposal.placement.table} · {proposal.guests}{" "}
            {t("ที่นั่ง", proposal.guests === 1 ? "seat" : "seats")}
            {proposal.placement.footprint > proposal.guests
              ? t(
                  ` (โต๊ะขนาด ${proposal.placement.footprint} ที่นั่ง)`,
                  ` (a ${proposal.placement.footprint}-seat table)`,
                )
              : ""}{" "}
            · {money(proposal.total)}
          </p>
          {!proposal.matches_preference && (
            <p>{t("ตำแหน่งนี้ไม่ตรงกับความต้องการทั้งหมด", "This is not an exact match for your preferences.")}</p>
          )}
          {plan ? (
            <button type="button" className="bp-text-button" onClick={() => onPlan(null)}>
              {t("เปลี่ยนตำแหน่ง", "Change position")}
            </button>
          ) : (
            <button type="button" className="bp-primary" onClick={confirm}>
              {t("ยืนยันตำแหน่งนี้", "Confirm this position")}
            </button>
          )}
          {!plan && (
            <small>
              {t(
                "ยังไม่ได้ล็อกที่นั่ง ระบบจะพักที่นั่ง 15 นาทีเมื่อคุณกดชำระเงิน",
                "Nothing is held yet. Seats are held for 15 minutes when you go to payment.",
              )}
            </small>
          )}
        </div>
      )}
      {proposal && !proposal.possible && (
        <div className="bp-dynamic-result is-no" role="status">
          <h3>{t("ที่นั่งไม่พอตามที่เลือก", "That is not possible")}</h3>
          <p>{reasonText(proposal.reason)}</p>
          {proposal.alternatives.length > 0 && (
            <>
              <p>{t("ลองโซนอื่นที่ยังมีที่:", "These areas can take your group:")}</p>
              <ul>
                {proposal.alternatives.map((c) => (
                  <li key={c.id}>
                    {sectionLine(c)}{" "}
                    <button
                      type="button"
                      className="bp-text-button"
                      disabled={busy}
                      onClick={() => void check(c.id)}
                    >
                      {t("ดูตำแหน่ง", "See position")}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {pinned && proposal?.possible && <span hidden>{pinned}</span>}
    </section>
  );
}
