import { useState } from "react";
import { api } from "../../data/api";
import type { Language } from "../../data/i18n";
import type { MenuCategory } from "./menuCategories";

// Admin list of menu categories: add a new one, rename a custom one, hide or
// restore it. Categories are never deleted, so sailings that already use one
// keep their heading.
export default function MenuCategoryManager({
  language,
  categories,
  onChanged,
}: {
  language: Language;
  categories: MenuCategory[];
  onChanged: () => void;
}) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const [nameTH, setNameTH] = useState("");
  const [nameEN, setNameEN] = useState("");
  const [editing, setEditing] = useState<MenuCategory | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<void>, done: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
      setMessage(done);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }
  const create = () =>
    run(
      async () => {
        await api("/dashboard/admin/menu-categories", {
          method: "POST",
          body: JSON.stringify({ name_th: nameTH, name_en: nameEN }),
        });
        setNameTH("");
        setNameEN("");
      },
      t("เพิ่มหมวดหมู่แล้ว", "Category added."),
    );
  const rename = () =>
    editing &&
    run(
      async () => {
        await api("/dashboard/admin/menu-categories", {
          method: "POST",
          body: JSON.stringify({
            id: editing.id,
            name_th: editing.name_th,
            name_en: editing.name_en,
            sort_order: editing.sort_order,
          }),
        });
        setEditing(null);
      },
      t("บันทึกชื่อหมวดหมู่แล้ว", "Category renamed."),
    );
  const archive = (category: MenuCategory, archived: boolean) =>
    run(
      async () => {
        await api(`/dashboard/admin/menu-categories/${category.id}/archive`, {
          method: "POST",
          body: JSON.stringify({ archived }),
        });
      },
      archived
        ? t("ซ่อนหมวดหมู่แล้ว", "Category hidden.")
        : t("นำหมวดหมู่กลับแล้ว", "Category restored."),
    );
  // These inputs sit inside the sailing form, so Enter must not save the sailing.
  const enter = (action: () => unknown) => (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    void action();
  };

  return (
    <details className="rx-categories">
      <summary>
        {t("หมวดหมู่เมนู", "Menu categories")} (
        {categories.filter((c) => !c.archived).length})
      </summary>
      <p>
        {t(
          "เพิ่มหมวดหมู่ใหม่ เช่น ของหวาน หรือค็อกเทล จะแสดงให้ลูกค้าเมื่อรอบเรือมีรายการในหมวดนั้น อาหารและไวน์เป็นหมวดตั้งต้น ซ่อนไม่ได้",
          "Add categories such as Dessert or Cocktails. Customers see a category once a sailing sells something in it. Food and Wine are built in and cannot be hidden.",
        )}
      </p>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <div
        className="rx-library-form"
        role="group"
        aria-label={t("เพิ่มหมวดหมู่", "Add a category")}
      >
        <label>
          {t("ชื่อหมวด (ไทย)", "Name (Thai)")}
          <input
            maxLength={60}
            value={nameTH}
            onChange={(e) => setNameTH(e.target.value)}
            onKeyDown={enter(create)}
          />
        </label>
        <label>
          {t("ชื่อหมวด (อังกฤษ)", "Name (English)")}
          <input
            maxLength={60}
            value={nameEN}
            onChange={(e) => setNameEN(e.target.value)}
            onKeyDown={enter(create)}
          />
        </label>
        <button
          type="button"
          className="rx-primary"
          disabled={busy || !nameTH.trim() || !nameEN.trim()}
          onClick={() => void create()}
        >
          {t("เพิ่มหมวดหมู่", "Add category")}
        </button>
      </div>
      <ul className="rx-library-list">
        {categories.map((category) => (
          <li
            key={category.id}
            className={category.archived ? "is-archived" : ""}
          >
            {editing?.id === category.id ? (
              <span className="rx-library-text">
                <input
                  aria-label={t("ชื่อไทย", "Thai name")}
                  maxLength={60}
                  value={editing.name_th}
                  onChange={(e) =>
                    setEditing({ ...editing, name_th: e.target.value })
                  }
                  onKeyDown={enter(rename)}
                />
                <input
                  aria-label={t("ชื่ออังกฤษ", "English name")}
                  maxLength={60}
                  value={editing.name_en}
                  onChange={(e) =>
                    setEditing({ ...editing, name_en: e.target.value })
                  }
                  onKeyDown={enter(rename)}
                />
              </span>
            ) : (
              <span className="rx-library-text">
                <strong>{en ? category.name_en : category.name_th}</strong>
                <small>
                  {en ? category.name_th : category.name_en} ·{" "}
                  {t(
                    `${category.items ?? 0} รายการ`,
                    `${category.items ?? 0} items`,
                  )}
                  {category.builtin ? ` · ${t("หมวดตั้งต้น", "built in")}` : ""}
                  {category.archived ? ` · ${t("ซ่อนไว้", "hidden")}` : ""}
                </small>
              </span>
            )}
            {editing?.id === category.id ? (
              <>
                <button
                  type="button"
                  disabled={
                    busy || !editing.name_th.trim() || !editing.name_en.trim()
                  }
                  onClick={() => void rename()}
                >
                  {t("บันทึก", "Save")}
                </button>
                <button type="button" onClick={() => setEditing(null)}>
                  {t("ยกเลิก", "Cancel")}
                </button>
              </>
            ) : (
              !category.builtin && (
                <>
                  <button
                    type="button"
                    onClick={() => setEditing({ ...category })}
                  >
                    {t("เปลี่ยนชื่อ", "Rename")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void archive(category, !category.archived)}
                  >
                    {category.archived
                      ? t("นำกลับ", "Restore")
                      : t("ซ่อน", "Hide")}
                  </button>
                </>
              )
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
