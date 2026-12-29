import type { SailingTable } from "./cruises";

/**
 * Cruise Buffet (fixed seats) deck sections. Customers navigate by a short code:
 *   A = bow (upper deck), B = upper deck without backrest, C = upper deck with backrest,
 *   D = lower deck (air-conditioned).
 * B, C and D each have two sections, one for each side of the boat, as seen facing the bow:
 *   number 1 = left side, number 2 = right side (B1 left, B2 right, C1 left, ...).
 * The bow (A) is the exception: it is not split left and right. A1 is the outer tables, the ring
 * of tables along the rim of the bow, and A2 the inner tables in the middle of the bow
 * (docs/additionalplans/fetchedplans/upper-deck-bow-left.png "โต๊ะริม หัวเรือ" and
 * upper-deck-bow-right.png "โต๊ะกลาง หัวเรือ"). A table in A has no side.
 * A table takes its side from its section, so a table in B1 is on the left and a table in B2
 * is on the right. This mapping is the only place that says which section is on which side;
 * the server keeps the same one (buffetSections in apps/api/internal/service/cruises.go).
 *
 * The operator's section plan pictures label B, C and D as edge and middle; the operator has
 * replaced that with left and right, so only the bow pair keeps its outer and inner names.
 *
 * `estimatedTables` is NOT operator data. It is a rough starting point sized so the
 * vessel lands between the 380 and 400 passengers quoted by third-party sources, in
 * 4-seat tables. An admin must replace it with the real count and confirm the sailing.
 */
export type BuffetSide = "left" | "right";
/** A row of tables from (x0, y) to (x1, y1); without y1 the row is level. */
export type SectionRow = { x0: number; x1: number; y: number; y1?: number };
export type BuffetSection = {
  /** Customer-facing code: A1, A2, B1, B2, C1, C2, D1, D2. */
  id: string;
  /** Number of the operator's plan picture the section came from (originally unicorn1TH to unicorn8TH). */
  plan: number;
  deck: "upper" | "lower";
  /** Side of the boat, facing the bow. "" for the bow sections (A1, A2), which have no side. */
  side: BuffetSide | "";
  /** Bow sections only: A1 is the outer (rim) tables, A2 the inner (middle) tables. */
  position?: "outer" | "inner";
  backrest: boolean | null;
  name_th: string;
  name_en: string;
  estimatedTables: number;
  // Placement rows on the 1000 x 580 plan (published sailings allow x 200-800, y 110-470).
  // The bow is on the left of the plan. Facing the bow, right is the top (small y) and left
  // is the bottom (large y). The outer bow tables (A1) form a V with its point at the nose of the boat:
  // two short rows that slope back from the nose along each rim, with A2 (a smaller V) nested inside it. In B, C and D each side has a rim row (against the window rail) and
  // an inner row; the outer bow tables run along both rims of the bow. A section's tables are
  // spread over its rows in order, so the rim row (listed first) fills first.
  rows: SectionRow[];
};

/** The only table sizes Cruise Buffet sells: a table of 2 seats or a table of 4. */
export const TABLE_SIZES = [2, 4] as const;
export type TableSize = (typeof TABLE_SIZES)[number];
export const isTableSize = (seats: number): seats is TableSize =>
  seats === 2 || seats === 4;
export const REFERENCE_CAPACITY = { min: 380, max: 400 };

export const BUFFET_SECTIONS: BuffetSection[] = [
  { id: "A1", plan: 5, deck: "upper", side: "", position: "outer", backrest: null, name_th: "หัวเรือ โต๊ะริม", name_en: "Bow, outer tables", estimatedTables: 4, rows: [{ x0: 160, x1: 216, y: 266, y1: 170 }, { x0: 160, x1: 216, y: 314, y1: 410 }] },
  { id: "A2", plan: 6, deck: "upper", side: "", position: "inner", backrest: null, name_th: "หัวเรือ โต๊ะกลาง", name_en: "Bow, inner tables", estimatedTables: 4, rows: [{ x0: 214, x1: 262, y: 266 }, { x0: 214, x1: 262, y: 314 }] },
  { id: "B1", plan: 1, deck: "upper", side: "left", backrest: false, name_th: "ดาดฟ้า ไม่มีพนักพิง ด้านซ้าย", name_en: "Upper deck, no backrest, left side", estimatedTables: 10, rows: [{ x0: 305, x1: 620, y: 460 }, { x0: 305, x1: 620, y: 390 }] },
  { id: "B2", plan: 2, deck: "upper", side: "right", backrest: false, name_th: "ดาดฟ้า ไม่มีพนักพิง ด้านขวา", name_en: "Upper deck, no backrest, right side", estimatedTables: 10, rows: [{ x0: 305, x1: 620, y: 120 }, { x0: 305, x1: 620, y: 190 }] },
  { id: "C1", plan: 3, deck: "upper", side: "left", backrest: true, name_th: "ดาดฟ้า มีพนักพิง ด้านซ้าย", name_en: "Upper deck, backrest, left side", estimatedTables: 4, rows: [{ x0: 692, x1: 790, y: 460 }, { x0: 692, x1: 790, y: 390 }] },
  { id: "C2", plan: 4, deck: "upper", side: "right", backrest: true, name_th: "ดาดฟ้า มีพนักพิง ด้านขวา", name_en: "Upper deck, backrest, right side", estimatedTables: 4, rows: [{ x0: 692, x1: 790, y: 120 }, { x0: 692, x1: 790, y: 190 }] },
  { id: "D1", plan: 7, deck: "lower", side: "left", backrest: null, name_th: "ชั้น 1 ด้านซ้าย", name_en: "Lower deck, left side", estimatedTables: 14, rows: [{ x0: 290, x1: 780, y: 460 }, { x0: 290, x1: 780, y: 390 }] },
  { id: "D2", plan: 8, deck: "lower", side: "right", backrest: null, name_th: "ชั้น 1 ด้านขวา", name_en: "Lower deck, right side", estimatedTables: 14, rows: [{ x0: 290, x1: 780, y: 120 }, { x0: 290, x1: 780, y: 190 }] },
];

export const sectionById = (id: string | undefined) =>
  BUFFET_SECTIONS.find((section) => section.id === id);

/** The side a section is on, or "" for a table that belongs to no section. */
export const sideOfSection = (id: string | undefined): BuffetSide | "" =>
  sectionById(id)?.side ?? "";

export type SectionPlan = {
  /** Tables of 4 seats and of 2 seats in the whole section. */
  fours: number;
  twos: number;
  /** Whole-table price in satang for each size. */
  fourPrice: number;
  twoPrice: number;
  /** Price of one chair in satang; 0 sells the section by whole table only. */
  seatPrice: number;
};

/** Table number: the section code and a running number, for example B1-01. */
export const tableNumber = (section: BuffetSection, n: number) =>
  `${section.id}-${String(n).padStart(2, "0")}`;

/**
 * Spreads the section's tables evenly along its rows (the first rows fullest). The 4-seat tables
 * come first and the 2-seat tables last, numbered in that order.
 */
export function generateSectionTables(
  section: BuffetSection,
  plan: SectionPlan,
): SailingTable[] {
  const fours = Math.max(0, Math.floor(plan.fours));
  const twos = Math.max(0, Math.floor(plan.twos));
  const n = fours + twos;
  const rows = section.rows;
  const out: SailingTable[] = [];
  let made = 0;
  rows.forEach((row, r) => {
    const count = Math.ceil((n - made) / (rows.length - r));
    for (let i = 0; i < count; i++) {
      const four = made + i < fours;
      out.push({
        id: tableNumber(section, made + i + 1),
        section: section.id,
        side: section.side,
        deck: section.deck,
        seats: four ? 4 : 2,
        price: four ? plan.fourPrice : plan.twoPrice,
        seat_price: plan.seatPrice,
        available: true,
        x: Math.round(
          count === 1 ? (row.x0 + row.x1) / 2 : row.x0 + (i * (row.x1 - row.x0)) / (count - 1),
        ),
        y: Math.round(
          count === 1 || row.y1 === undefined
            ? row.y1 === undefined
              ? row.y
              : (row.y + row.y1) / 2
            : row.y + (i * (row.y1 - row.y)) / (count - 1),
        ),
      });
    }
    made += count;
  });
  return out;
}

/** Replaces one section's tables and keeps every other table untouched. */
export const replaceSectionTables = (
  all: SailingTable[],
  section: BuffetSection,
  generated: SailingTable[],
) => [...all.filter((table) => table.section !== section.id), ...generated];

export const sectionSummary = (tables: SailingTable[], id: string) => {
  const own = tables.filter((table) => table.section === id);
  return {
    tables: own.length,
    fours: own.filter((table) => table.seats === 4).length,
    twos: own.filter((table) => table.seats === 2).length,
    /** Tables of any other size; these can no longer be sold. */
    other: own.filter((table) => !isTableSize(table.seats)).length,
    seats: own.reduce((sum, table) => sum + table.seats, 0),
  };
};

/**
 * Outline of the area a row covers, padded around the tables: a rectangle for a level row, and
 * the hull of its two end rectangles for a sloping one. Used for the drawn lanes and for the
 * clickable section areas.
 */
export function rowOutline(row: SectionRow, padX: number, padY: number): [number, number][] {
  const y1 = row.y1 ?? row.y;
  const corner = (x: number, y: number): [number, number][] => [
    [x - padX, y - padY],
    [x + padX, y - padY],
    [x + padX, y + padY],
    [x - padX, y + padY],
  ];
  if (y1 === row.y)
    return [
      [row.x0 - padX, row.y - padY],
      [row.x1 + padX, row.y - padY],
      [row.x1 + padX, row.y + padY],
      [row.x0 - padX, row.y + padY],
    ];
  return hullOf([...corner(row.x0, row.y), ...corner(row.x1, y1)]);
}

/** Convex hull (monotone chain) of some points. */
export function hullOf(points: [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const build = (list: [number, number][]) => {
    const hull: [number, number][] = [];
    for (const point of list) {
      while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) hull.pop();
      hull.push(point);
    }
    hull.pop();
    return hull;
  };
  return [...build(pts), ...build([...pts].reverse())];
}

// Moving and resizing the planned rows of a section that has no tables yet (tables are placed on
// these rows when the section is generated). Same allowed area as the tables themselves.
export const TABLE_AREA = { x: [200, 800], y: [110, 470] } as const;
/** The bow sections (A1, A2) may sit further towards the nose than the rest (the API allows x 140+ for them). */
export const sectionMinX = (id: string | undefined) => (id === "A1" || id === "A2" ? 140 : TABLE_AREA.x[0]);

/** How far a section's planned rows can still move each way inside the allowed area. */
export function roomOfRows(rows: SectionRow[], minX: number = TABLE_AREA.x[0]) {
  const xs = rows.flatMap((row) => [row.x0, row.x1]);
  const ys = rows.flatMap((row) => [row.y, row.y1 ?? row.y]);
  return {
    left: Math.min(...xs) - minX,
    right: TABLE_AREA.x[1] - Math.max(...xs),
    up: Math.min(...ys) - TABLE_AREA.y[0],
    down: TABLE_AREA.y[1] - Math.max(...ys),
  };
}

export const shiftRows = (rows: SectionRow[], dx: number, dy: number): SectionRow[] =>
  rows.map((row) => ({
    x0: row.x0 + dx,
    x1: row.x1 + dx,
    y: row.y + dy,
    ...(row.y1 === undefined ? {} : { y1: row.y1 + dy }),
  }));

/**
 * The rows made wider/taller (or narrower/shorter) by `delta` plan units about their centre, kept
 * inside the allowed area. Null when that is not possible: no spread that way yet, it would not
 * fit, a row would get too short for a table, or rows would run into each other.
 */
export function resizeRows(
  rows: SectionRow[],
  axis: "x" | "y",
  delta: number,
  minX: number = TABLE_AREA.x[0],
): SectionRow[] | null {
  const values = rows.flatMap((row) => (axis === "x" ? [row.x0, row.x1] : [row.y, row.y1 ?? row.y]));
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo;
  const [min, max] = axis === "x" ? [minX, TABLE_AREA.x[1]] : TABLE_AREA.y;
  if (span === 0 || span + delta <= 0 || span + delta > max - min) return null;
  const factor = (span + delta) / span;
  const centre = (lo + hi) / 2;
  const scale = (value: number) => Math.round(centre + (value - centre) * factor);
  const scaled = values.map(scale);
  const over = Math.max(0, Math.max(...scaled) - max) - Math.max(0, min - Math.min(...scaled));
  const at = (value: number) => scale(value) - over;
  const next = rows.map((row) =>
    axis === "x"
      ? { ...row, x0: at(row.x0), x1: at(row.x1) }
      : { ...row, y: at(row.y), ...(row.y1 === undefined ? {} : { y1: at(row.y1) }) },
  );
  if (delta < 0) {
    if (next.some((row, i) => row.x1 - row.x0 < 50 && row.x1 - row.x0 < rows[i].x1 - rows[i].x0)) return null;
    for (let i = 0; i < next.length; i++)
      for (let j = i + 1; j < next.length; j++) {
        const apart = (list: SectionRow[]) =>
          Math.abs((list[i].y + (list[i].y1 ?? list[i].y)) / 2 - (list[j].y + (list[j].y1 ?? list[j].y)) / 2);
        if (apart(next) < 34 && apart(next) < apart(rows)) return null;
      }
  }
  return next;
}

/** The line a V-shaped (sloping) section's rows follow: out along one arm, round the point, back along the other. */
export function rowsPolyline(rows: SectionRow[]): [number, number][] {
  const mid = (row: SectionRow) => (row.y + (row.y1 ?? row.y)) / 2;
  return [...rows]
    .sort((a, b) => mid(a) - mid(b))
    .flatMap((row, i): [number, number][] =>
      i % 2 === 0
        ? [[row.x1, row.y1 ?? row.y], [row.x0, row.y]]
        : [[row.x0, row.y], [row.x1, row.y1 ?? row.y]],
    );
}

/**
 * The outline of a thick line through `points`: `half` to each side, a little past both ends, with
 * mitred corners. Used for the V of the bow, which a convex hull would fill in.
 */
export function ribbonOutline(points: [number, number][], half: number, cap = 14): [number, number][] {
  const pts = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
  if (pts.length < 2) return hullOf(pts.flatMap(([x, y]) => [[x - half, y - half], [x + half, y - half], [x + half, y + half], [x - half, y + half]] as [number, number][]));
  const unit = (dx: number, dy: number): [number, number] => {
    const length = Math.hypot(dx, dy) || 1;
    return [dx / length, dy / length];
  };
  const dirs = pts.slice(1).map((p, i) => unit(p[0] - pts[i][0], p[1] - pts[i][1]));
  const path = pts.map((p, i): [number, number] =>
    i === 0
      ? [p[0] - dirs[0][0] * cap, p[1] - dirs[0][1] * cap]
      : i === pts.length - 1
        ? [p[0] + dirs[i - 1][0] * cap, p[1] + dirs[i - 1][1] * cap]
        : p,
  );
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  path.forEach((p, i) => {
    const before = dirs[Math.max(0, i - 1)];
    const after = dirs[Math.min(dirs.length - 1, i)];
    const normal = unit(-(before[1] + after[1]), before[0] + after[0]);
    // Longer offset at a corner so the edges stay `half` away from the line.
    const reach = half / Math.max(0.4, normal[0] * -before[1] + normal[1] * before[0]);
    left.push([Math.round(p[0] + normal[0] * reach), Math.round(p[1] + normal[1] * reach)]);
    right.push([Math.round(p[0] - normal[0] * reach), Math.round(p[1] - normal[1] * reach)]);
  });
  return [...left, ...right.reverse()];
}

