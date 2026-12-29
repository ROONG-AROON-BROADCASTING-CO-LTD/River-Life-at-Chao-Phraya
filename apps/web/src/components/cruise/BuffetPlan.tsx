import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { Language } from "../../data/i18n";
import { BUFFET_SECTIONS, ribbonOutline, rowOutline, rowsPolyline, type SectionRow } from "../../data/buffetSections";
import BuffetDeckArt from "./BuffetDeckArt";
import "../../BuffetBooking.css";

/** What the plan needs to know about a table; sailing tables and ticket plan rows both fit. */
export type PlanTable = {
  id: string;
  section?: string;
  side?: "left" | "right" | "";
  deck: "upper" | "lower";
  seats: number;
  x?: number;
  y?: number;
  /** Booking pages only: whole table free, and which chairs are free. */
  available?: boolean;
  available_seats?: string[];
};

const W = 1000;
const H = 580;
const TABLE_W = 44;
/** A 2-seat table is drawn narrower than a 4-seat table. */
const widthOf = (seats: number) => (seats <= 2 ? 30 : TABLE_W);
const TABLE_H = 30;
const SEAT_R = 7;

// Drawing space: 1000 x 580, bow on the left; tables go inside x 200-800, y 110-470.

/** Room a chair takes beside a table (its width and the gap to the table). */
const CHAIR_SPACE = SEAT_R * 2 + 2;

/**
 * Chairs of a table. The boat runs west (bow, left of the plan) to east (stern), and guests sit
 * facing along it: half the chairs are on the west end of the table, half on the east end.
 */
function seatSpots(table: PlanTable) {
  const cx = table.x ?? 0;
  const cy = table.y ?? 0;
  const west = Math.ceil(table.seats / 2);
  const w = widthOf(table.seats);
  const spots: { id: string; x: number; y: number }[] = [];
  for (let n = 1; n <= table.seats; n++) {
    const onWest = n <= west;
    const count = onWest ? west : table.seats - west;
    const index = onWest ? n - 1 : n - west - 1;
    const x = cx + (onWest ? -(w / 2 + SEAT_R + 2) : w / 2 + SEAT_R + 2);
    const y = cy - TABLE_H / 2 + ((index + 0.5) * TABLE_H) / Math.max(1, count);
    spots.push({ id: `${table.id}:${n}`, x, y });
  }
  return spots;
}

export type SectionPicker = {
  /** The highlighted section. */
  active?: string;
  /** Sections that can be clicked; other sections that exist on the plan are drawn dim. */
  pickable: string[];
  onPick: (id: string) => void;
  /** Admin: drag a section's area to move all its tables together (total plan units from the start). */
  onDragStart?: (id: string) => void;
  onDragMove?: (id: string, dx: number, dy: number) => void;
  /** Admin: where a section with no tables is planned (moved or resized); default is its own rows. */
  rows?: Record<string, SectionRow[]>;
};

/** Admin editing: tables of the focused section can be dragged or nudged with the arrow keys. */
export type TableEdit = {
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Called with plan coordinates; the caller keeps them inside the allowed area. */
  onMove: (id: string, x: number, y: number) => void;
};

type Rect = { x0: number; x1: number; y0: number; y1: number };
/** A clickable area: a level rectangle, or a polygon for a sloping row (the bow V). */
type Shape = Rect & { points?: [number, number][] };
type Zone = { id: string; shapes: Shape[] };

const bounds = (points: [number, number][]): Rect => ({
  x0: Math.min(...points.map((p) => p[0])),
  x1: Math.max(...points.map((p) => p[0])),
  y0: Math.min(...points.map((p) => p[1])),
  y1: Math.max(...points.map((p) => p[1])),
});

/** The inner bow block (A2) is one square, not a shape per row: the rows' shapes merged into one box. */
const squareIf = (merge: boolean, shapes: Shape[]): Shape[] =>
  merge && shapes.length > 1
    ? [{
        x0: Math.min(...shapes.map((s) => s.x0)),
        x1: Math.max(...shapes.map((s) => s.x1)),
        y0: Math.min(...shapes.map((s) => s.y0)),
        y1: Math.max(...shapes.map((s) => s.y1)),
      }]
    : shapes;

/**
 * Clickable areas per section on this deck: one shape per row of tables, sized from the
 * section's tables (level rows) or its planned rows (sloping rows, and sections with no tables).
 */
function sectionZones(tables: PlanTable[], deck: "upper" | "lower", picker: SectionPicker): Zone[] {
  const zones: Zone[] = [];
  for (const section of BUFFET_SECTIONS) {
    if (section.deck !== deck) continue;
    const own = tables.filter((table) => table.section === section.id && table.deck === deck && table.x && table.y);
    if (!own.length && !picker.pickable.includes(section.id)) continue;
    const planned = picker.rows?.[section.id] ?? section.rows;
    const sloped = planned.some((row) => row.y1 !== undefined);
    if (sloped && own.length) {
      // A bow section is one V-shaped outline through all its tables, wherever they are (a hull
      // would fill in the V where the inner tables sit).
      const points = ribbonOutline(
        [...own].sort((a, b) => (a.y ?? 0) - (b.y ?? 0)).map((table) => [table.x ?? 0, table.y ?? 0] as [number, number]),
        TABLE_H / 2 + 11,
      );
      zones.push({ id: section.id, shapes: [{ ...bounds(points), points }] });
      continue;
    }
    if (sloped) {
      // No tables yet: the same V around the planned rows.
      const points = ribbonOutline(rowsPolyline(planned), TABLE_H / 2 + 11);
      zones.push({ id: section.id, shapes: [{ ...bounds(points), points }] });
      continue;
    }
    if (!own.length) {
      zones.push({
        id: section.id,
        shapes: squareIf(
          section.position === "inner",
          planned.map((row) => ({ ...bounds(rowOutline(row, TABLE_W / 2 + 4 + CHAIR_SPACE, TABLE_H / 2 + 6)), points: undefined })),
        ),
      });
      continue;
    }
    const rows = new Map<number, number[]>();
    for (const table of own) rows.set(table.y ?? 0, [...(rows.get(table.y ?? 0) ?? []), table.x ?? 0]);
    zones.push({
      id: section.id,
      shapes: squareIf(
        section.position === "inner",
        [...rows.entries()].map(([y, xs]) => ({
          x0: Math.min(...xs) - TABLE_W / 2 - 4 - CHAIR_SPACE,
          x1: Math.max(...xs) + TABLE_W / 2 + 4 + CHAIR_SPACE,
          y0: y - 20,
          y1: y + 20,
        })),
      ),
    });
  }
  // Level neighbours in the same row meet in the middle instead of overlapping.
  const all = zones.flatMap((zone) => zone.shapes.filter((shape) => !shape.points));
  for (const a of all)
    for (const b of all) {
      if (a === b || Math.abs(a.y0 - b.y0) > 30 || a.x0 > b.x0) continue;
      if (a.x1 > b.x0) {
        const mid = (a.x1 + b.x0) / 2;
        a.x1 = mid - 1;
        b.x0 = mid + 1;
      }
    }
  return zones;
}

/** Frame that fits the focused tables with some room around them. */
function frame(tables: PlanTable[]) {
  if (tables.length === 0) return { x: 0, y: 0, w: W, h: H };
  const xs = tables.map((t) => t.x ?? 0);
  const ys = tables.map((t) => t.y ?? 0);
  let w = Math.max(Math.max(...xs) - Math.min(...xs) + 150, 380);
  let h = Math.max(Math.max(...ys) - Math.min(...ys) + 130, 220);
  const ratio = W / H;
  if (w / h < ratio) w = h * ratio;
  else h = w / ratio;
  w = Math.min(w, W);
  h = Math.min(h, H);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return {
    x: Math.min(Math.max(cx - w / 2, 0), W - w),
    y: Math.min(Math.max(cy - h / 2, 0), H - h),
    w,
    h,
  };
}

export default function BuffetPlan({
  tables,
  deck,
  language,
  focusSection,
  mode = "view",
  selected = [],
  onToggle,
  mine = [],
  mineSeats = [],
  zoom = false,
  sectionPicker,
  edit,
}: {
  tables: PlanTable[];
  deck: "upper" | "lower";
  language: Language;
  /** Tables outside this section are drawn faded (undefined: nothing is faded). */
  focusSection?: string;
  /** seats: click a chair; table: click a whole table; view: nothing to click. */
  mode?: "seats" | "table" | "view";
  /** Chosen chair ids ("B1-L03:2") or whole-table ids, depending on the mode. */
  selected?: string[];
  onToggle?: (id: string) => void;
  /** The guest's own tables and chairs, drawn highlighted (tickets). */
  mine?: string[];
  mineSeats?: string[];
  /** Zoom to the focused section so tables and chairs are large enough to tap. */
  zoom?: boolean;
  /** Draw each section as a clickable area; the active one is highlighted. */
  sectionPicker?: SectionPicker;
  /** Let the admin move the focused section's tables. */
  edit?: TableEdit;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<string | null>(null);
  const zoneDrag = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  // Plan coordinates of a pointer position, whatever the zoom or the size on screen.
  const toPlan = (event: PointerEvent) => {
    const el = svg.current;
    const matrix = el?.getScreenCTM();
    if (!el || !matrix) return null;
    const point = el.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  };
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const onDeck = tables.filter((table) => table.deck === deck && table.x && table.y);
  const focused =
    focusSection === undefined
      ? onDeck
      : onDeck.filter((table) => (table.section ?? "") === focusSection);
  // While editing, the zoomed view follows the section's planned area, not its tables, so it
  // does not shift under the pointer as a table is dragged.
  const planned = BUFFET_SECTIONS.find((section) => section.id === focusSection);
  const box = zoom
    ? frame(
        edit && planned
          ? planned.rows.flatMap((row) => [
              { id: "", deck, seats: 4, x: row.x0, y: row.y },
              { id: "", deck, seats: 4, x: row.x1, y: row.y1 ?? row.y },
            ])
          : focusSection !== undefined
          ? focused
          : mine.length
            ? onDeck.filter((x) => mine.includes(x.id))
            : onDeck,
      )
    : { x: 0, y: 0, w: W, h: H };
  const labelled = zoom || box.w < 600;
  const isFaded = (table: PlanTable) =>
    focusSection !== undefined && (table.section ?? "") !== focusSection;
  const press = (id: string) => (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onToggle?.(id);
    }
  };
  const sideRows = (() => {
    // Facing the bow (left of the drawing), right is the top of the plan and left the bottom.
    const rightYs = focused.filter((x) => x.side === "right").map((x) => x.y ?? 0);
    const leftYs = focused.filter((x) => x.side === "left").map((x) => x.y ?? 0);
    const xs = focused.map((x) => x.x ?? 0);
    return {
      x: xs.length ? Math.min(...xs) - 20 : 0,
      right: rightYs.length ? Math.min(...rightYs) - 38 : null,
      left: leftYs.length ? Math.max(...leftYs) + 46 : null,
    };
  })();

  return (
    <figure className="bplan">
      <svg
        ref={svg}
        className={[sectionPicker ? "has-zones" : "", edit ? "is-editing" : ""].filter(Boolean).join(" ") || undefined}
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        role="group"
        aria-label={
          deck === "upper"
            ? t("ผังที่นั่งชั้นบน", "Upper deck seating plan")
            : t("ผังที่นั่งชั้นล่าง", "Lower deck seating plan")
        }
      >
        <BuffetDeckArt deck={deck} en={en} rows={sectionPicker?.rows} />

        {focusSection !== undefined && sideRows.right !== null && (
          <text x={sideRows.x} y={sideRows.right} className="bplan-side">
            {t("ด้านขวา", "RIGHT SIDE")}
          </text>
        )}
        {focusSection !== undefined && sideRows.left !== null && (
          <text x={sideRows.x} y={sideRows.left} className="bplan-side">
            {t("ด้านซ้าย", "LEFT SIDE")}
          </text>
        )}

        {sectionPicker &&
          sectionZones(tables, deck, sectionPicker).map((zone) => {
            const pickable = sectionPicker.pickable.includes(zone.id);
            const active = sectionPicker.active === zone.id;
            return (
              <g
                key={zone.id}
                data-section={zone.id}
                data-active={active ? "true" : undefined}
                className={`bplan-zone${pickable ? " is-click" : " is-off"}${pickable && sectionPicker.onDragStart ? " is-draggable" : ""}${active ? " is-active" : ""}`}
                role={pickable ? "button" : undefined}
                tabIndex={pickable ? 0 : undefined}
                aria-pressed={pickable ? active : undefined}
                aria-label={`${t("โซน", "Section")} ${zone.id}`}
                onClick={
                  pickable
                    ? () => {
                        // A drag that moved the section is not a click.
                        if (zoneDrag.current?.moved) {
                          zoneDrag.current = null;
                          return;
                        }
                        sectionPicker.onPick(zone.id);
                      }
                    : undefined
                }
                onPointerDown={
                  pickable && sectionPicker.onDragStart
                    ? (event) => {
                        const start = toPlan(event);
                        if (!start) return;
                        zoneDrag.current = { id: zone.id, x: start.x, y: start.y, moved: false };
                        (event.currentTarget as SVGGElement).setPointerCapture(event.pointerId);
                      }
                    : undefined
                }
                onPointerMove={
                  pickable && sectionPicker.onDragMove
                    ? (event) => {
                        const drag = zoneDrag.current;
                        const now = toPlan(event);
                        if (!drag || drag.id !== zone.id || !now) return;
                        const dx = now.x - drag.x;
                        const dy = now.y - drag.y;
                        if (!drag.moved) {
                          if (Math.hypot(dx, dy) < 6) return;
                          drag.moved = true;
                          sectionPicker.onDragStart?.(zone.id);
                        }
                        sectionPicker.onDragMove?.(zone.id, dx, dy);
                      }
                    : undefined
                }
                onPointerUp={() => {
                  // Keep `moved` until the click that follows has been ignored.
                  if (zoneDrag.current && !zoneDrag.current.moved) zoneDrag.current = null;
                }}
                onPointerCancel={() => {
                  zoneDrag.current = null;
                }}
                onKeyDown={
                  pickable
                    ? (event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          sectionPicker.onPick(zone.id);
                        }
                      }
                    : undefined
                }
              >
                {zone.shapes.map((shape, i) =>
                  shape.points ? (
                    <polygon key={i} points={shape.points.map((point) => point.join(",")).join(" ")} />
                  ) : (
                    <rect key={i} x={shape.x0} y={shape.y0} width={shape.x1 - shape.x0} height={shape.y1 - shape.y0} rx="9" />
                  ),
                )}
                {zone.shapes.map((shape, i) => {
                  // One code per side of the plan: above the top row, below the bottom row.
                  const above = (shape.y0 + shape.y1) / 2 <= 290;
                  const side = zone.shapes.filter((other) => ((other.y0 + other.y1) / 2 <= 290) === above);
                  const outermost = above
                    ? Math.min(...side.map((other) => other.y0)) === shape.y0
                    : Math.max(...side.map((other) => other.y1)) === shape.y1;
                  if (!outermost) return null;
                  // The inner bow V is nested in the outer one: its code sits beside its open mouth.
                  if (BUFFET_SECTIONS.find((section) => section.id === zone.id)?.position === "inner" && shape.points)
                    return (
                      <text key={i} x={shape.x1 + 40} y={294}>
                        {zone.id}
                      </text>
                    );
                  return (
                    <text key={i} x={shape.x0 + 6} y={above ? shape.y0 - 10 : shape.y1 + 17}>
                      {zone.id}
                    </text>
                  );
                })}
              </g>
            );
          })}

        {onDeck.map((table) => {
          const cx = table.x ?? 0;
          const cy = table.y ?? 0;
          const faded = isFaded(table);
          const wholeFree = table.available !== false;
          const isMine = mine.includes(table.id);
          const editable = edit !== undefined && !faded;
          const picked =
            (mode === "table" && selected.includes(table.id)) ||
            (edit !== undefined && edit.selected === table.id);
          const tableState = isMine
            ? "mine"
            : picked
              ? "selected"
              : faded
                ? "faded"
                : wholeFree || mode === "seats" || mode === "view"
                  ? "free"
                  : "sold";
          const clickable = mode === "table" && !faded && wholeFree;
          const label = (table.section ?? "") && table.id.startsWith(`${table.section}-`)
            ? table.id.slice((table.section ?? "").length + 1)
            : table.id;
          return (
            <g key={table.id} data-table={table.id} data-seats={table.seats} data-state={tableState}>
              {isMine && (
                <rect
                  x={cx - widthOf(table.seats) / 2 - 9}
                  y={cy - TABLE_H / 2 - 21}
                  width={widthOf(table.seats) + 18}
                  height={TABLE_H + 42}
                  rx="11"
                  className="bplan-halo"
                />
              )}
              <g
                role={clickable || editable ? "button" : undefined}
                tabIndex={clickable || editable ? 0 : undefined}
                aria-pressed={clickable || editable ? picked : undefined}
                aria-label={
                  editable
                    ? `${t("โต๊ะ", "Table")} ${table.id} · ${table.seats} ${t("ที่นั่ง", "seats")} · X ${cx}, Y ${cy}`
                    : clickable
                      ? `${t("โต๊ะ", "Table")} ${table.id}`
                      : undefined
                }
                onClick={clickable ? () => onToggle?.(table.id) : undefined}
                onKeyDown={
                  editable
                    ? (event) => {
                        const step = event.shiftKey ? 1 : 10;
                        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
                        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
                        if (dx || dy) {
                          event.preventDefault();
                          edit.onSelect(table.id);
                          edit.onMove(table.id, cx + dx, cy + dy);
                        } else if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          edit.onSelect(table.id);
                        } else if (event.key === "Escape") edit.onSelect(null);
                      }
                    : clickable
                      ? press(table.id)
                      : undefined
                }
                onPointerDown={
                  editable
                    ? (event) => {
                        event.stopPropagation();
                        dragging.current = table.id;
                        edit.onSelect(table.id);
                        (event.currentTarget as SVGGElement).setPointerCapture(event.pointerId);
                      }
                    : undefined
                }
                onPointerMove={
                  editable
                    ? (event) => {
                        if (dragging.current !== table.id) return;
                        const next = toPlan(event);
                        if (next) edit.onMove(table.id, next.x, next.y);
                      }
                    : undefined
                }
                onPointerUp={editable ? () => { dragging.current = null; } : undefined}
                onPointerCancel={editable ? () => { dragging.current = null; } : undefined}
                className={`bplan-table${clickable ? " is-click" : ""}${editable ? " is-edit" : ""}`}
              >
                <rect
                  x={cx - widthOf(table.seats) / 2}
                  y={cy - TABLE_H / 2}
                  width={widthOf(table.seats)}
                  height={TABLE_H}
                  rx="5"
                />
                {labelled && !faded && (
                  <text x={cx} y={cy + 3.5} className="bplan-label">{label}</text>
                )}
              </g>
              {seatSpots(table).map((spot) => {
                const free = (table.available_seats ?? []).includes(spot.id);
                const knowsSeats = table.available_seats !== undefined;
                // A whole table of the guest's own has every chair marked.
                const mineSeat =
                  mineSeats.includes(spot.id) ||
                  (isMine && !mineSeats.some((id) => id.startsWith(`${table.id}:`)));
                const choosing = mode === "seats" && !faded && (free || !knowsSeats);
                const chosen = mode === "seats" && selected.includes(spot.id);
                const state = mineSeat
                  ? "mine"
                  : chosen
                    ? "selected"
                    : faded
                      ? "faded"
                      : knowsSeats && !free
                        ? "sold"
                        : tableState === "selected"
                          ? "selected"
                          : "free";
                return (
                  <circle
                    key={spot.id}
                    cx={spot.x}
                    cy={spot.y}
                    r={SEAT_R}
                    data-seat={spot.id}
                    data-state={state}
                    className={`bplan-seat${choosing ? " is-click" : ""}`}
                    role={choosing ? "button" : undefined}
                    tabIndex={choosing ? 0 : undefined}
                    aria-pressed={choosing ? chosen : undefined}
                    aria-label={
                      choosing
                        ? `${t("ที่นั่ง", "Seat")} ${spot.id.replace(":", " · ")}`
                        : undefined
                    }
                    onClick={choosing ? () => onToggle?.(spot.id) : undefined}
                    onKeyDown={choosing ? press(spot.id) : undefined}
                  />
                );
              })}
              {isMine && (
                <text x={cx} y={cy - TABLE_H / 2 - 28} className="bplan-you">
                  {t("ที่นั่งของคุณ", "YOUR SEAT")}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="bplan-legend">
        {mode !== "view" && <span data-k="free">{t("ว่าง", "Free")}</span>}
        {mode !== "view" && <span data-k="sold">{t("ไม่ว่าง", "Taken")}</span>}
        {(mode !== "view" || selected.length > 0) && (
          <span data-k="selected">{t("ที่คุณเลือก", "Your choice")}</span>
        )}
        {(mine.length > 0 || mineSeats.length > 0) && (
          <span data-k="mine">{t("ที่นั่งของคุณ", "Your seat")}</span>
        )}
        <small>
          {t("ผังแบบย่อ ไม่ตรงมาตราส่วน", "Schematic plan, not to scale")}
        </small>
      </figcaption>
    </figure>
  );
}
