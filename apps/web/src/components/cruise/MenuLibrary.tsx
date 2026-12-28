import { useCallback, useEffect, useState } from "react";
import { api } from "../../data/api";
import type { Language } from "../../data/i18n";
import { categoryName, type MenuCategory } from "./menuCategories";

export type LibraryItem = {
  id: string;
  name: string;
  description: string;
  category: string;
  image: string;
  default_price: number;
  archived: boolean;
};
type LibraryImage = {
  id: string;
  url: string;
  original_name: string;
  size: number;
};
const blank = (): LibraryItem => ({
  id: "",
  name: "",
  description: "",
  category: "food",
  image: "",
  default_price: 0,
  archived: false,
});
const normal = (value: string) => value.trim().toLowerCase();

// Choose a picture from the shared library, or upload a new one. The server stores
// each distinct file once, so uploading a picture that already exists reuses it.
export function ImagePicker({
  value,
  onChange,
  language,
  name = "",
}: {
  value: string;
  onChange: (url: string) => void;
  language: Language;
  name?: string;
}) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const [open, setOpen] = useState(false);
  const [images, setImages] = useState<LibraryImage[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const loadImages = useCallback(async () => {
    try {
      setImages(await api<LibraryImage[]>("/dashboard/admin/cruises/images"));
    } catch {
      setError(t("โหลดคลังรูปไม่ได้", "Unable to load the image library."));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [en]);
  useEffect(() => {
    if (open && images === null) void loadImages();
  }, [open, images, loadImages]);

  async function upload(file: File) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const body = new FormData();
      body.append("image", file);
      const response = await fetch("/api/v1/dashboard/admin/cruises/images", {
        method: "POST",
        credentials: "include",
        body,
      });
      if (!response.ok)
        throw new Error(
          t(
            "อัปโหลดไม่สำเร็จ ใช้ JPEG, PNG หรือ WebP ไม่เกิน 5 MB",
            "Image upload failed. Use JPEG, PNG or WebP up to 5 MB.",
          ),
        );
      const data = (await response.json()) as {
        url: string;
        existing: boolean;
      };
      onChange(data.url);
      setNote(
        data.existing
          ? t(
              "รูปนี้มีอยู่ในคลังแล้ว ใช้รูปเดิมให้",
              "This picture was already in the library, so the existing copy is used.",
            )
          : t("เพิ่มรูปเข้าคลังแล้ว", "Added to the image library."),
      );
      setImages(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rx-image-picker">
      {value && (
        <img
          src={value}
          alt={name || t("รูปที่เลือก", "Selected picture")}
          width={160}
        />
      )}
      <div className="rx-image-actions">
        <label className="rx-file">
          {t("อัปโหลดรูปใหม่", "Upload new picture")}
          <input
            type="file"
            disabled={busy}
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void upload(file);
            }}
          />
        </label>
        <button type="button" onClick={() => setOpen((v) => !v)}>
          {open
            ? t("ซ่อนคลังรูป", "Hide image library")
            : t("เลือกจากคลังรูป", "Choose from library")}
        </button>
        {value && (
          <button type="button" onClick={() => onChange("")}>
            {t("เอารูปออก", "Remove picture")}
          </button>
        )}
      </div>
      {note && <p role="status">{note}</p>}
      {error && <p role="alert">{error}</p>}
      {open && (
        <div className="rx-image-grid" role="list">
          {images === null && <p>{t("กำลังโหลด…", "Loading…")}</p>}
          {images?.length === 0 && (
            <p>{t("ยังไม่มีรูปในคลัง", "No pictures in the library yet.")}</p>
          )}
          {images?.map((image) => (
            <button
              key={image.id}
              type="button"
              role="listitem"
              aria-pressed={image.url === value}
              title={image.original_name || image.id.slice(0, 8)}
              onClick={() => {
                onChange(image.url);
                setOpen(false);
              }}
            >
              <img
                src={image.url}
                alt={image.original_name || image.id.slice(0, 8)}
                loading="lazy"
                width={96}
                height={72}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Shared list of food and wine entries. Adding one copies it into the sailing, so
// editing the library later never changes a sailing that is already on sale.
export default function MenuLibrary({
  language,
  alreadyAdded,
  onAdd,
  refreshKey,
  categories,
}: {
  language: Language;
  categories: MenuCategory[];
  alreadyAdded: (item: LibraryItem) => boolean;
  onAdd: (item: LibraryItem) => void;
  refreshKey: number;
}) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<LibraryItem | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(
        await api<LibraryItem[]>(
          `/dashboard/admin/menu-items${showArchived ? "?archived=1" : ""}`,
        ),
      );
    } catch {
      setError(t("โหลดคลังเมนูไม่ได้", "Unable to load the menu library."));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showArchived, en]);
  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const shown = items.filter(
    (item) =>
      (category === "all" || item.category === category) &&
      (!query || normal(item.name).includes(normal(query))),
  );
  const money = (satang: number) =>
    new Intl.NumberFormat(en ? "en-GB" : "th-TH", {
      style: "currency",
      currency: "THB",
      maximumFractionDigits: 0,
    }).format(satang / 100);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api<LibraryItem>("/dashboard/admin/menu-items", {
        method: "POST",
        body: JSON.stringify(editing),
      });
      setEditing(null);
      setMessage(t("บันทึกเข้าคลังเมนูแล้ว", "Saved to the menu library."));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }
  async function importFromSailings() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api<{
        added: number;
        existing: number;
        skipped: number;
      }>("/dashboard/admin/menu-items/import-sailings", { method: "POST" });
      setMessage(
        t(
          `นำเข้าแล้ว ${result.added} รายการ · มีในคลังอยู่แล้ว ${result.existing} · ข้าม ${result.skipped}`,
          `Imported ${result.added} · already in library ${result.existing} · skipped ${result.skipped}`,
        ),
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }
  async function archive(item: LibraryItem, archived: boolean) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(`/dashboard/admin/menu-items/${item.id}/archive`, {
        method: "POST",
        body: JSON.stringify({ archived }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details
      className="rx-library"
      onKeyDown={(event) => {
        // This panel sits inside the sailing form; Enter must not save the sailing.
        const target = event.target as HTMLInputElement;
        if (
          event.key === "Enter" &&
          target.tagName === "INPUT" &&
          target.type !== "file"
        )
          event.preventDefault();
      }}
    >
      <summary>
        {t("คลังเมนู (ใช้ซ้ำได้)", "Menu library (reuse items)")} (
        {items.length})
      </summary>
      <p>
        {t(
          "สร้างรายการครั้งเดียว แล้วเพิ่มเข้ารอบเรือได้ทุกรอบ ราคาและจำนวนที่เปิดขายตั้งแยกในแต่ละรอบ การแก้คลังไม่กระทบรอบที่เปิดขายแล้ว",
          "Create an entry once, then add it to any sailing. Price and quantity are set per sailing, and editing the library never changes a sailing that is already on sale.",
        )}
      </p>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="rx-library-filters">
        <input
          type="search"
          aria-label={t("ค้นหาเมนู", "Search menu")}
          placeholder={t("ค้นหาเมนู", "Search menu")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label={t("หมวดหมู่", "Category")}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="all">{t("ทุกหมวด", "All categories")}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {en ? c.name_en : c.name_th}
              {c.archived ? ` (${t("ซ่อนไว้", "hidden")})` : ""}
            </option>
          ))}
        </select>
        <label className="rx-check">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          {t("แสดงที่ซ่อนไว้", "Show archived")}
        </label>
        <button type="button" onClick={() => setEditing(blank())}>
          {t("สร้างรายการใหม่ในคลัง", "New library item")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void importFromSailings()}
        >
          {t(
            "นำเข้าบริการเสริมจากรอบเรือที่มีอยู่",
            "Import all extras from existing sailings",
          )}
        </button>
      </div>
      {editing && (
        <div className="rx-library-form" role="group">
          <h4>
            {editing.id
              ? t("แก้ไขรายการในคลัง", "Edit library item")
              : t("รายการใหม่ในคลัง", "New library item")}
          </h4>
          <label>
            {t("ชื่อรายการ", "Name")}
            <input
              maxLength={200}
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </label>
          <label>
            {t("หมวดหมู่", "Category")}
            <select
              value={editing.category}
              onChange={(e) =>
                setEditing({ ...editing, category: e.target.value })
              }
            >
              {categories
                .filter((c) => !c.archived || c.id === editing.category)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {en ? c.name_en : c.name_th}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {t("รายละเอียด", "Description")}
            <textarea
              maxLength={1000}
              value={editing.description}
              onChange={(e) =>
                setEditing({ ...editing, description: e.target.value })
              }
            />
          </label>
          <label>
            {t("ราคาตั้งต้น (บาท)", "Default price (THB)")}
            <input
              type="number"
              min={0}
              max={1000000}
              step={0.01}
              value={editing.default_price / 100}
              onChange={(e) =>
                setEditing({
                  ...editing,
                  default_price: Math.round(Number(e.target.value) * 100),
                })
              }
            />
          </label>
          <ImagePicker
            value={editing.image}
            name={editing.name}
            language={language}
            onChange={(image) => setEditing({ ...editing, image })}
          />
          <div className="rx-image-actions">
            <button
              type="button"
              className="rx-primary"
              disabled={busy || !editing.name.trim()}
              onClick={(event) => void save(event)}
            >
              {t("บันทึกเข้าคลัง", "Save to library")}
            </button>
            <button type="button" onClick={() => setEditing(null)}>
              {t("ยกเลิก", "Cancel")}
            </button>
          </div>
        </div>
      )}
      {shown.length === 0 && (
        <p>
          {items.length === 0
            ? t("ยังไม่มีรายการในคลัง", "The library is empty.")
            : t("ไม่พบรายการที่ตรงกัน", "No matching items.")}
        </p>
      )}
      <ul className="rx-library-list">
        {shown.map((item) => (
          <li key={item.id} className={item.archived ? "is-archived" : ""}>
            {item.image ? (
              <img src={item.image} alt="" width={56} height={42} />
            ) : (
              <span className="rx-library-noimage" aria-hidden="true" />
            )}
            <span className="rx-library-text">
              <strong>{item.name}</strong>
              <small>
                {categoryName(categories, item.category, en)} ·{" "}
                {money(item.default_price)}
                {item.archived ? ` · ${t("ซ่อนไว้", "archived")}` : ""}
              </small>
            </span>
            {!item.archived && (
              <button
                type="button"
                disabled={alreadyAdded(item)}
                onClick={() => onAdd(item)}
              >
                {alreadyAdded(item)
                  ? t("เพิ่มแล้ว", "Added")
                  : t("เพิ่มเข้ารอบนี้", "Add to this sailing")}
              </button>
            )}
            <button type="button" onClick={() => setEditing({ ...item })}>
              {t("แก้ไข", "Edit")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void archive(item, !item.archived)}
            >
              {item.archived ? t("นำกลับ", "Restore") : t("ซ่อน", "Archive")}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
