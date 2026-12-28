// "1:2" becomes "Table 1 Seat 2" (Thai: "โต๊ะ 1 ที่นั่ง 2"); a whole table "1" becomes "Table 1".
// Ids are kept as stored for the API; only the words shown to people change.
export function seatLabel(id: string, english: boolean): string {
  const [table, seat] = id.split(":");
  const tableWord = english ? "Table" : "โต๊ะ";
  const seatWord = english ? "Seat" : "ที่นั่ง";
  return seat
    ? `${tableWord} ${table} ${seatWord} ${seat}`
    : `${tableWord} ${table}`;
}
export const seatList = (ids: string[], english: boolean) =>
  ids.map((id) => seatLabel(id, english)).join(", ");

// "Table 1 (+2 extra seats)" for whole tables that include extra chairs.
export const seatListWithExtras = (
  ids: string[],
  extras: Record<string, number> | undefined,
  english: boolean,
) =>
  ids
    .map((id) => {
      const n = extras?.[id] ?? 0;
      return (
        seatLabel(id, english) +
        (n > 0
          ? english
            ? ` (+${n} extra seat${n === 1 ? "" : "s"})`
            : ` (เพิ่มที่นั่ง ${n})`
          : "")
      );
    })
    .join(", ");
