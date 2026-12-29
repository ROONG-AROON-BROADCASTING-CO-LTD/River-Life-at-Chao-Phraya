import type { SailingTable } from "./cruises";
import { BUFFET_SECTIONS, type BuffetSection } from "./buffetSections";

/**
 * Rules for the Cruise Buffet booking flow. They mirror what the server enforces when the
 * seats are held (apps/api/internal/service/cruises.go), so the customer hears "not
 * possible" before choosing seats; the server still has the final word.
 */

/** Section id used for tables an admin placed without a section. */
export const OTHER_SECTION = "";

export type Verdict =
  | "ok" // seats or whole tables both fit the party
  | "seats-only" // only single seats fit
  | "tables-only" // only whole tables fit
  | "too-few" // some places are free, but not enough for this party
  | "sold-out"
  | "empty"; // the sailing has no tables in this section

export type SectionAvailability = {
  id: string;
  tables: SailingTable[];
  freeTables: SailingTable[];
  freeSeats: number;
  /** Seats that can be bought one by one (the table has a chair price). */
  sellsSeats: boolean;
  /** Whole-table capacity, counting the extra chairs a table allows. */
  freeTableCapacity: number;
  canSeats: boolean;
  canTables: boolean;
  verdict: Verdict;
  /** Cheapest price in satang, for display: per chair and per whole table. */
  fromSeat: number | null;
  fromTable: number | null;
};

const sellsSeat = (table: SailingTable) => (table.seat_price ?? 0) > 0;
const extraCapacity = (table: SailingTable) =>
  sellsSeat(table) ? (table.max_extra_seats ?? 0) : 0;

export function sectionAvailability(
  all: SailingTable[],
  id: string,
  guests: number,
): SectionAvailability {
  const tables = all.filter((table) => (table.section ?? "") === id);
  const freeTables = tables.filter((table) => table.available);
  const seatTables = tables.filter(sellsSeat);
  const freeSeats = seatTables.reduce(
    (sum, table) => sum + (table.available_seats?.length ?? 0),
    0,
  );
  const freeTableCapacity = freeTables.reduce(
    (sum, table) => sum + table.seats + extraCapacity(table),
    0,
  );
  const canSeats = freeSeats >= guests && guests > 0;
  const canTables = freeTableCapacity >= guests && guests > 0;
  const verdict: Verdict =
    tables.length === 0
      ? "empty"
      : freeSeats === 0 && freeTables.length === 0
        ? "sold-out"
        : canSeats && canTables
          ? "ok"
          : canSeats
            ? "seats-only"
            : canTables
              ? "tables-only"
              : "too-few";
  const min = (values: number[]) => (values.length ? Math.min(...values) : null);
  return {
    id,
    tables,
    freeTables,
    freeSeats,
    sellsSeats: seatTables.length > 0,
    freeTableCapacity,
    canSeats,
    canTables,
    verdict,
    fromSeat: min(seatTables.map((table) => table.seat_price ?? 0)),
    fromTable: min(tables.map((table) => table.price)),
  };
}

/** The sections that exist on this sailing, in A1..D2 order, plus "other" tables if any. */
export function sectionsOnSailing(
  tables: SailingTable[],
): (BuffetSection | { id: typeof OTHER_SECTION })[] {
  const present = new Set(tables.map((table) => table.section ?? ""));
  const list: (BuffetSection | { id: typeof OTHER_SECTION })[] =
    BUFFET_SECTIONS.filter((section) => present.has(section.id));
  if (present.has(OTHER_SECTION)) list.push({ id: OTHER_SECTION });
  return list;
}

export type TableChoice = { ok: boolean; reason: "" | "few" | "many" | "none" };

/**
 * Whole-table rule: the chosen tables (with any extra chairs) must seat the party, and the
 * party must not fit without the smallest of them (no table booked for nothing).
 */
export function wholeTablesChoice(
  chosen: SailingTable[],
  extras: Record<string, number>,
  guests: number,
): TableChoice {
  if (chosen.length === 0) return { ok: false, reason: "none" };
  const sizes = chosen.map((table) => table.seats + (extras[table.id] ?? 0));
  const capacity = sizes.reduce((sum, n) => sum + n, 0);
  if (capacity < guests) return { ok: false, reason: "few" };
  if (capacity - Math.min(...sizes) >= guests) return { ok: false, reason: "many" };
  return { ok: true, reason: "" };
}

/** Total in satang for the chosen seats or whole tables, as the server computes it. */
export function fareTotal(
  mode: "seats" | "table",
  chosen: SailingTable[],
  selected: string[],
  extras: Record<string, number>,
): number {
  return chosen.reduce((sum, table) => {
    if (mode === "seats")
      return (
        sum +
        (table.seat_price ?? 0) *
          selected.filter((id) => id.startsWith(table.id + ":")).length
      );
    return sum + table.price + (extras[table.id] ?? 0) * (table.seat_price ?? 0);
  }, 0);
}

export const tableName = (table: Pick<SailingTable, "id">) => table.id;
