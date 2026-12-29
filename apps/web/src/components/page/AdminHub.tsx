import { useEffect, useRef, useState } from "react";
import type { Language } from "../../data/i18n";
import CruiseAdmin from "../cruise/CruiseAdmin";
import SectionLayouts from "../cruise/SectionLayouts";
import { CruisePayments } from "../cruise/CruiseOperations";
import AdminManagement from "../staff/AdminManagement";
import AdminDashboard from "./AdminDashboard";

type TabId = "sailings" | "layouts" | "payments" | "team" | "legacy";
const tabs: {
  id: TabId;
  th: string;
  en: string;
  hintTh: string;
  hintEn: string;
}[] = [
  {
    id: "sailings",
    th: "รอบเรือและเมนู",
    en: "Sailings & menu",
    hintTh: "สร้างรอบ จัดผังโต๊ะ ตั้งราคา และเมนูเสริม",
    hintEn: "Create sailings, arrange tables, set prices and extras",
  },
  {
    id: "layouts",
    th: "ผังโซนเรือ",
    en: "Section layouts",
    hintTh: "จัดโซนและโต๊ะ Cruise Buffet ครั้งเดียว บันทึกเป็นเทมเพลตไว้ใช้กับทุกรอบ",
    hintEn: "Set up Cruise Buffet sections and tables once, save as a template for every sailing",
  },
  {
    id: "payments",
    th: "การจองและการชำระเงิน",
    en: "Reservations & payments",
    hintTh: "ตรวจยอดโอน ยืนยันการชำระเงิน เช็กอิน",
    hintEn: "Verify transfers, confirm payments, check in guests",
  },
  {
    id: "team",
    th: "ผู้ใช้และทีมงาน",
    en: "Team & support",
    hintTh: "สิทธิ์ผู้ใช้ ย้ายที่นั่ง คืนเงิน ส่งอีเมลซ้ำ",
    hintEn: "Roles, seat changes, refunds, resend emails",
  },
  {
    id: "legacy",
    th: "ระบบสาธิตเดิม",
    en: "Legacy demo",
    hintTh: "ข้อมูลโปรแกรมสาธิตเดิม",
    hintEn: "Earlier demo event data",
  },
];
const fromHash = (): TabId => {
  const id = window.location.hash.slice(1);
  return tabs.some((tab) => tab.id === id) ? (id as TabId) : "sailings";
};

// One place for every admin task. Each tab is a job the admin does, in plain words,
// and the address keeps the tab (#payments) so it can be bookmarked or shared.
export default function AdminHub({
  language,
  role,
  currentEmail,
  onSettingsUpdated,
}: {
  language: Language;
  role: string;
  currentEmail: string;
  onSettingsUpdated: () => void;
}) {
  const en = language === "en";
  const [active, setActive] = useState<TabId>(fromHash);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  useEffect(() => {
    const onHash = () => setActive(fromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const choose = (id: TabId, focus = false) => {
    setActive(id);
    window.history.replaceState(null, "", `#${id}`);
    if (focus) refs.current[id]?.focus();
  };
  const onKey = (event: React.KeyboardEvent, index: number) => {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      choose(tabs[event.key === "Home" ? 0 : tabs.length - 1].id, true);
    } else if (step) {
      event.preventDefault();
      choose(tabs[(index + step + tabs.length) % tabs.length].id, true);
    }
  };
  const current = tabs.find((tab) => tab.id === active) ?? tabs[0];
  return (
    <div className="rx-hub">
      <header className="rx-hub-head">
        <span>RIVER LIFE · ADMIN</span>
        <h1>{en ? "Admin" : "ผู้ดูแลระบบ"}</h1>
        <p>{en ? current.hintEn : current.hintTh}</p>
      </header>
      <div
        className="rx-hub-tabs"
        role="tablist"
        aria-label={en ? "Admin sections" : "หมวดงานผู้ดูแลระบบ"}
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(node) => {
              refs.current[tab.id] = node;
            }}
            type="button"
            role="tab"
            id={`rx-hub-tab-${tab.id}`}
            aria-selected={active === tab.id}
            aria-controls="rx-hub-panel"
            tabIndex={active === tab.id ? 0 : -1}
            onClick={() => choose(tab.id)}
            onKeyDown={(event) => onKey(event, index)}
          >
            {en ? tab.en : tab.th}
          </button>
        ))}
      </div>
      <div
        id="rx-hub-panel"
        role="tabpanel"
        aria-labelledby={`rx-hub-tab-${active}`}
      >
        {/* Stays mounted so unsaved sailing edits survive a trip to another tab. */}
        <div hidden={active !== "sailings"}>
          <CruiseAdmin language={language} />
        </div>
        {active === "layouts" && <SectionLayouts language={language} />}
        {active === "payments" && <CruisePayments language={language} />}
        {active === "team" && (
          <AdminManagement
            language={language}
            role={role}
            currentEmail={currentEmail}
          />
        )}
        {active === "legacy" && (
          <AdminDashboard
            language={language}
            currentEmail={currentEmail}
            onSettingsUpdated={onSettingsUpdated}
          />
        )}
      </div>
    </div>
  );
}
