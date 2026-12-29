import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { api } from "../../data/api";
import type { SailingTable } from "../../data/cruises";

type Template = {
  id: string;
  name: string;
  tables: SailingTable[];
  updated_at: string;
};

// Saved table/seat layouts. Loading replaces the tables in the sailing being edited;
// nothing reaches the sailing until the admin saves it.
export default function TableLayoutTemplates({
  tables,
  en,
  onLoad,
  standalone = false,
}: {
  tables: SailingTable[];
  en: boolean;
  onLoad: (tables: SailingTable[]) => void;
  /** On the Section layouts page: open by default, and loading a template fills the name. */
  standalone?: boolean;
}) {
  const t = (th: string, english: string) => (en ? english : th);
  const [list, setList] = useState<Template[]>([]);
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      setList(await api<Template[]>("/dashboard/admin/table-templates"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load templates");
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const current = list.find((item) => item.id === picked);
  async function run(work: () => Promise<string>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setMessage(await work());
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }
  const layout = () =>
    tables.map((table) => ({
      id: table.id,
      section: table.section ?? "",
      side: table.side ?? "",
      deck: table.deck,
      seats: table.seats,
      price: table.price,
      seat_price: table.seat_price ?? 0,
      max_extra_seats: table.max_extra_seats ?? 0,
      x: table.x ?? 0,
      y: table.y ?? 0,
    }));
  const save = () => {
    const trimmed = name.trim();
    const same = list.find(
      (item) => item.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (
      same &&
      !window.confirm(
        t(
          `มีเทมเพลต "${same.name}" อยู่แล้ว ต้องการแทนที่ด้วยผังปัจจุบันหรือไม่`,
          `A template called "${same.name}" exists. Replace it with the current layout?`,
        ),
      )
    )
      return;
    void run(async () => {
      const saved = await api<Template>("/dashboard/admin/table-templates", {
        method: "POST",
        body: JSON.stringify({
          id: same?.id ?? "",
          name: trimmed,
          tables: layout(),
        }),
      });
      setPicked(saved.id);
      return t("บันทึกเทมเพลตแล้ว", "Template saved.");
    });
  };
  const load = () => {
    if (!current) return;
    if (
      tables.length > 0 &&
      !standalone &&
      !window.confirm(
        t(
          `โหลด "${current.name}" จะแทนที่โต๊ะ ${tables.length} โต๊ะในรอบนี้ (ยังไม่บันทึกจนกว่าจะกดบันทึกรอบเรือ)`,
          `Loading "${current.name}" replaces the ${tables.length} table(s) in this sailing. Nothing is saved until you save the sailing.`,
        ),
      )
    )
      return;
    if (standalone) setName(current.name);
    onLoad(
      current.tables.map((table) => ({
        ...table,
        seat_price: table.seat_price ?? 0,
        max_extra_seats: table.max_extra_seats ?? 0,
        available: true,
      })),
    );
    setMessage(
      t(
        `โหลด ${current.tables.length} โต๊ะแล้ว อย่าลืมบันทึกรอบเรือ`,
        `Loaded ${current.tables.length} table(s). Remember to save the sailing.`,
      ),
    );
    setError("");
  };
  const remove = () => {
    if (
      !current ||
      !window.confirm(
        t(
          `ลบเทมเพลต "${current.name}" รอบเรือที่ใช้ไปแล้วไม่ได้รับผลกระทบ`,
          `Delete template "${current.name}"? Sailings already using it are not affected.`,
        ),
      )
    )
      return;
    void run(async () => {
      await api(`/dashboard/admin/table-templates/${current.id}`, {
        method: "DELETE",
      });
      setPicked("");
      return t("ลบเทมเพลตแล้ว", "Template deleted.");
    });
  };
  // These controls sit inside the sailing form, so Enter must not save the sailing.
  const enter = (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (name.trim() && tables.length && !busy) save();
  };

  return (
    <details className="rx-layout-templates" open={standalone || undefined}>
      <summary>
        {t("เทมเพลตผังโต๊ะ", "Layout templates")} ({list.length})
      </summary>
      <p>
        {t(
          "บันทึกผังโต๊ะ ที่นั่ง ราคา และตำแหน่งไว้ใช้ซ้ำกับรอบเรืออื่น",
          "Save the tables, seats, prices and positions to reuse on other sailings.",
        )}
      </p>
      <div className="rx-layout-row">
        <label>
          {t("เทมเพลตที่บันทึกไว้", "Saved templates")}
          <select value={picked} onChange={(e) => setPicked(e.target.value)}>
            <option value="">{t("— เลือก —", "— choose —")}</option>
            {list.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.tables.length})
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={!current || busy} onClick={load}>
          {standalone ? t("โหลดมาแก้ไข", "Load to edit") : t("โหลดเข้ารอบนี้", "Load into this sailing")}
        </button>
        <button type="button" disabled={!current || busy} onClick={remove}>
          {t("ลบ", "Delete")}
        </button>
      </div>
      <div className="rx-layout-row">
        <label>
          {t("ชื่อเทมเพลตใหม่", "Template name")}
          <input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={enter}
          />
        </label>
        <button
          type="button"
          disabled={!name.trim() || tables.length === 0 || busy}
          onClick={save}
        >
          {t("บันทึกผังปัจจุบันเป็นเทมเพลต", "Save current layout")}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </details>
  );
}
