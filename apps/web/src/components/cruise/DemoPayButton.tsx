import { useEffect, useState } from "react";
import { api } from "../../data/api";
import type { Language } from "../../data/i18n";

// Demo only. Renders nothing unless the server was started with DEMO_PAYMENT_BYPASS=true.
export default function DemoPayButton({
  id,
  language,
  onPaid,
}: {
  id: string;
  language: Language;
  onPaid: () => void;
}) {
  const en = language === "en";
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api<{ demo_payment?: boolean }>("/cruise-checkout/config")
      .then((config) => alive && setEnabled(Boolean(config.demo_payment)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!enabled) return null;
  const pay = async () => {
    setBusy(true);
    setError("");
    try {
      await api(`/me/cruise-reservations/${encodeURIComponent(id)}/demo-pay`, {
        method: "POST",
      });
      onPaid();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="demo-pay">
      <button type="button" disabled={busy} onClick={() => void pay()}>
        {busy
          ? en
            ? "Completing…"
            : "กำลังดำเนินการ…"
          : en
            ? "Complete payment (demo)"
            : "ชำระเงินสำเร็จ (โหมดทดลอง)"}
      </button>
      <small>
        {en
          ? "Demo mode only: no money is charged and the tickets are marked as test tickets."
          : "ใช้ในโหมดทดลองเท่านั้น ไม่มีการเก็บเงินจริง และตั๋วจะระบุว่าเป็นตั๋วทดสอบ"}
      </small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
