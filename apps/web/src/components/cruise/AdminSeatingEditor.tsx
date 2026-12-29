import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { Language } from "../../data/i18n";
import type { SailingTable } from "../../data/cruises";
import type { PreviewTable } from "../../data/bookingPreviewPlan";
import { sectionMinX } from "../../data/buffetSections";
import DetailedDeckPlan from "./DetailedDeckPlan";
import TableLayoutTemplates from "./TableLayoutTemplates";

// Plan coordinates share the customer deck plan's 1000 x 580 drawing space.
const WIDTH = 1000;
const HEIGHT = 580;
// Published sailings only accept tables inside these bounds, so the editor keeps to them.
const MIN_X = 200;
const MAX_X = 800;
const MIN_Y = 110;
const MAX_Y = 470;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
export const GRID_SIZES = [10, 20, 30, 40, 50, 60];
const GRID_KEY = "riverlife.seating.grid";

type Grid = { snap: boolean; show: boolean; size: number };
const defaultGrid: Grid = { snap: true, show: true, size: 20 };
function readGrid(): Grid {
  try {
    const saved = JSON.parse(localStorage.getItem(GRID_KEY) || "{}");
    return {
      snap: saved.snap !== false,
      show: saved.show !== false,
      size: GRID_SIZES.includes(saved.size) ? saved.size : defaultGrid.size,
    };
  } catch {
    return defaultGrid;
  }
}
// Grid lines start at the top-left corner of the placeable area, so the area's edges
// are always grid lines. A position is the nearest grid point inside the bounds; with
// the grid off it is only rounded to a whole unit.
export function place(value: number, min: number, max: number, grid: Grid) {
  if (!grid.snap) return clamp(Math.round(value), min, max);
  const steps = Math.floor((max - min) / grid.size);
  return (
    min + clamp(Math.round((value - min) / grid.size), 0, steps) * grid.size
  );
}
const placed = (table: SailingTable) => !!table.x && !!table.y;

// Same mapping the customer booking page uses, so the preview shows what guests see.
export function previewInventory(tables: SailingTable[]): PreviewTable[] {
  const seen = new Set<string>();
  return tables
    .filter((table) => {
      if (!table.id || seen.has(table.id)) return false;
      seen.add(table.id);
      return true;
    })
    .map((table) => ({
      id: table.id,
      deck: table.deck,
      seats: table.seats,
      price: table.price / 100,
      unavailable: false,
      seatPrice: (table.seat_price ?? 0) / 100,
      availableSeats: table.available_seats,
      x: table.x ?? 0,
      y: table.y ?? 0,
      side: (table.y ?? 0) < 290 ? "starboard" : "port",
      nearStage: (table.x ?? 0) < 350,
    }));
}

export default function AdminSeatingEditor({
  tables,
  language,
  selected,
  onSelect,
  onMove,
  onReplaceTables,
}: {
  tables: SailingTable[];
  language: Language;
  selected: number | null;
  onSelect: (index: number | null) => void;
  onMove: (index: number, x: number, y: number) => void;
  onReplaceTables: (tables: SailingTable[]) => void;
}) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const [deck, setDeck] = useState<"upper" | "lower">("upper");
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const [grid, setGrid] = useState<Grid>(readGrid);
  useEffect(() => {
    try {
      localStorage.setItem(GRID_KEY, JSON.stringify(grid));
    } catch {
      /* a blocked store only loses the remembered grid choice */
    }
  }, [grid]);

  const toPlan = (event: PointerEvent, section?: string) => {
    const element = svg.current;
    const matrix = element?.getScreenCTM();
    if (!element || !matrix) return null;
    const point = element.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(matrix.inverse());
    return {
      x: place(local.x, sectionMinX(section), MAX_X, grid),
      y: place(local.y, MIN_Y, MAX_Y, grid),
    };
  };
  const nudge = (event: KeyboardEvent, index: number, table: SailingTable) => {
    const unit = grid.snap ? grid.size : 10;
    const step = event.shiftKey ? unit * 5 : unit;
    const dx =
      event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy =
      event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    onMove(
      index,
      place((table.x || 500) + dx, sectionMinX(table.section), MAX_X, grid),
      place((table.y || 290) + dy, MIN_Y, MAX_Y, grid),
    );
  };

  const onDeck = tables
    .map((table, index) => ({ table, index }))
    .filter(({ table }) => table.deck === deck);
  const snapAll = () =>
    tables.forEach((table, index) => {
      if (!placed(table)) return;
      const x = place(table.x ?? 0, sectionMinX(table.section), MAX_X, grid);
      const y = place(table.y ?? 0, MIN_Y, MAX_Y, grid);
      if (x !== table.x || y !== table.y) onMove(index, x, y);
    });
  const unplaced = onDeck.filter(({ table }) => !placed(table)).length;

  return (
    <div className="rx-seating-editor">
      <div className="rx-seating-toolbar" role="group">
        {(["upper", "lower"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={deck === value}
            onClick={() => setDeck(value)}
          >
            {value === "upper"
              ? t("ชั้นบน", "Upper deck")
              : t("ชั้นล่าง", "Lower deck")}{" "}
            ({tables.filter((table) => table.deck === value).length})
          </button>
        ))}
      </div>
      <div className="rx-seating-grid" role="group" aria-label={t("ตาราง", "Grid")}>
        <label>
          <input
            type="checkbox"
            checked={grid.snap}
            onChange={(e) => setGrid({ ...grid, snap: e.target.checked })}
          />
          {t("จัดโต๊ะให้ตรงตาราง", "Snap tables to grid")}
        </label>
        <label>
          <input
            type="checkbox"
            checked={grid.show && grid.snap}
            disabled={!grid.snap}
            onChange={(e) => setGrid({ ...grid, show: e.target.checked })}
          />
          {t("แสดงตาราง", "Show grid")}
        </label>
        <label>
          {t("ขนาดช่อง", "Grid size")}
          <select
            value={grid.size}
            disabled={!grid.snap}
            onChange={(e) => setGrid({ ...grid, size: Number(e.target.value) })}
          >
            {GRID_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={!grid.snap} onClick={snapAll}>
          {t("จัดทุกโต๊ะเข้าตาราง", "Snap all tables to grid")}
        </button>
      </div>
      <p>
        {t(
          "ลากโต๊ะเพื่อจัดตำแหน่ง โต๊ะจะเข้าตารางเสมอ (ปิดได้ด้านบน) หรือกดโต๊ะแล้วใช้ปุ่มลูกศร (Shift = 5 ช่อง) พิกัด X/Y ด้านล่างจะอัปเดตเอง",
          "Drag a table to place it; it snaps to the grid (turn that off above). Or select it and use the arrow keys (Shift = 5 cells). The X/Y fields below update automatically.",
        )}
      </p>
      {unplaced > 0 && (
        <p role="status">
          {t(
            `${unplaced} โต๊ะยังไม่ได้วางในผัง (วงกลมเส้นประ)`,
            `${unplaced} table(s) not placed yet (dashed circles). Drag them onto the plan.`,
          )}
        </p>
      )}
      <svg
        ref={svg}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="rx-seating-svg"
        role="group"
        aria-label={t("ผังเรือสำหรับจัดโต๊ะ", "Vessel plan for placing tables")}
        onPointerMove={(event) => {
          if (drag.current === null) return;
          const next = toPlan(event, tables[drag.current]?.section);
          if (next) onMove(drag.current, next.x, next.y);
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) onSelect(null);
        }}
      >
        <defs>
          <pattern
            id="rx-grid"
            x={MIN_X}
            y={MIN_Y}
            width={grid.size}
            height={grid.size}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M${grid.size} 0H0V${grid.size}`}
              fill="none"
              stroke="#2c3648"
              strokeWidth=".6"
            />
          </pattern>
        </defs>
        <path
          d="M28 290 Q65 45 235 40 H875 Q947 40 947 110 V470 Q947 540 875 540 H235 Q65 535 28 290Z"
          fill="#1b2332"
          stroke="#8aa0b3"
          strokeWidth="3"
          pointerEvents="none"
        />
        <path
          d="M43 290 Q78 61 237 55 H875 Q932 55 932 110 V470 Q932 525 875 525 H237 Q78 519 43 290Z"
          fill="#161e2c"
          stroke="#43506a"
          pointerEvents="none"
        />
        <rect
          x={MIN_X}
          y={MIN_Y}
          width={MAX_X - MIN_X}
          height={MAX_Y - MIN_Y}
          fill={grid.snap && grid.show ? "url(#rx-grid)" : "none"}
          stroke="#43506a"
          strokeDasharray="4 6"
          data-testid="seating-grid"
          pointerEvents="none"
        />
        <rect
          x="85"
          y="211"
          width="98"
          height="154"
          rx="12"
          fill="#3a3220"
          stroke="#b69454"
          pointerEvents="none"
        />
        <text x="134" y="292" className="rx-seating-label" pointerEvents="none">
          {t("เวที", "STAGE")}
        </text>
        <rect
          x="225"
          y="238"
          width="574"
          height="102"
          rx="6"
          fill="#222c3d"
          stroke="#43506a"
          strokeDasharray="6 7"
          pointerEvents="none"
        />
        <text x="512" y="294" className="rx-seating-label" pointerEvents="none">
          {deck === "lower"
            ? t("ไลน์บุฟเฟ่ต์", "BUFFET LINE")
            : t("ทางเดินกลาง", "CENTRAL AISLE")}
        </text>
        <rect
          x="850"
          y="262"
          width="95"
          height="53"
          rx="5"
          fill="#1f3a2d"
          stroke="#6c947d"
          pointerEvents="none"
        />
        <text x="897" y="293" className="rx-seating-label" pointerEvents="none">
          {t("ทางเข้า", "ENTRY")}
        </text>
        {onDeck.map(({ table, index }) => {
          const x = table.x || 500;
          const y = table.y || 290;
          const active = selected === index;
          return (
            <g
              key={index}
              role="button"
              tabIndex={0}
              aria-pressed={active}
              aria-label={`${t("โต๊ะ", "Table")} ${table.id || index + 1} · ${table.seats} ${t("ที่นั่ง", "seats")} · X ${x}, Y ${y}${(table.max_extra_seats ?? 0) > 0 ? ` · ${t("เพิ่มที่นั่งได้", "extra seats")} ${table.max_extra_seats}` : ""}`}
              className={`rx-seating-table${active ? " is-active" : ""}`}
              transform={`translate(${x} ${y})`}
              onPointerDown={(event) => {
                event.stopPropagation();
                drag.current = index;
                onSelect(index);
                (event.currentTarget as SVGGElement).setPointerCapture(
                  event.pointerId,
                );
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") onSelect(null);
                else nudge(event, index, table);
              }}
              onFocus={() => onSelect(index)}
            >
              <circle
                r="30"
                strokeDasharray={placed(table) ? undefined : "5 5"}
              />
              <text y="-3" className="rx-seating-id">
                {table.id || "?"}
              </text>
              <text y="13" className="rx-seating-seats">
                {table.seats}
              </text>
            </g>
          );
        })}
      </svg>
      <TableLayoutTemplates tables={tables} en={en} onLoad={onReplaceTables} />
      <details className="rx-seating-preview">
        <summary>
          {t(
            "ดูตัวอย่างแบบที่ลูกค้าเห็น (ผังละเอียด / รายการ / เรือ 3D)",
            "Preview as customers see it (deck plan / list / 3D vessel)",
          )}
        </summary>
        <p>
          {t(
            "ตัวอย่างอ่านจากข้อมูลที่กำลังแก้ไข ยังไม่ต้องบันทึก โต๊ะที่รหัสว่างหรือซ้ำจะไม่แสดง",
            "The preview reads the table data you are editing, before saving. Tables with an empty or duplicate ID are left out.",
          )}
        </p>
        <DetailedDeckPlan
          deck={deck}
          language={language}
          selected={[]}
          onToggle={() => undefined}
          inventory={previewInventory(tables)}
          seatMode={tables.some((table) => !!table.seat_price)}
        />
      </details>
    </div>
  );
}
