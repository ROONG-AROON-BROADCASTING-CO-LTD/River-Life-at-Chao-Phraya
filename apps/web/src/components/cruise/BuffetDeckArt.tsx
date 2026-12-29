import { BUFFET_SECTIONS, ribbonOutline, rowOutline, rowsPolyline, type SectionRow } from "../../data/buffetSections";

// The ship drawn on the 1000 x 580 plan, bow on the left. Layout follows the operator's section
// pictures (docs/additionalplans/fetchedplans):
//   upper deck: stage and the long buffet counter in the middle, a rim row and an inner row of
//   tables down each side, short rim and inner blocks by the bar at the stern, and the bow
//   tables at the nose (the outer ones form a V, the inner ones a smaller V inside it);
//   lower deck (air-conditioned): stage at the nose, buffet and bar down the middle, window
//   tables (rim) and inner tables along each side, stairs and WC at the stern.
// Tables are only placed inside x 200-800, y 110-470, which is where the lanes below sit.
const HULL =
  "M88 290 Q112 96 336 78 L808 78 Q896 80 912 156 L912 424 Q896 500 808 502 L336 502 Q112 484 88 290 Z";
const DECK =
  "M108 290 Q128 112 340 94 L806 94 Q880 96 894 160 L894 420 Q880 484 806 486 L340 486 Q128 468 108 290 Z";

const LANE_X_PAD = 44;
const LANE_HALF = 24;

export default function BuffetDeckArt({
  deck,
  en,
  rows,
}: {
  deck: "upper" | "lower";
  en: boolean;
  /** Admin: planned rows moved away from the defaults, by section id. */
  rows?: Record<string, SectionRow[]>;
}) {
  const t = (th: string, english: string) => (en ? english : th);
  type Lane = SectionRow & { key: string; points?: [number, number][] };
  const lanes = BUFFET_SECTIONS.filter((section) => section.deck === deck).flatMap((section): Lane[] => {
    const own = rows?.[section.id] ?? section.rows;
    // A sloping section (the V at the bow) is one lane along all its rows, not one per row.
    if (own.some((row) => row.y1 !== undefined))
      return [
        {
          key: `${section.id}-all`,
          x0: 0,
          x1: 0,
          y: 0,
          y1: 0,
          points: ribbonOutline(rowsPolyline(own), LANE_HALF),
        },
      ];
    if (section.position === "inner" && own.length > 1) {
      // The inner bow block is one square lane.
      const x0 = Math.min(...own.map((row) => row.x0)) - LANE_X_PAD + 8;
      const x1 = Math.max(...own.map((row) => row.x1)) + LANE_X_PAD - 8;
      const y0 = Math.min(...own.map((row) => row.y)) - LANE_HALF + 4;
      const y1 = Math.max(...own.map((row) => row.y)) + LANE_HALF - 4;
      return [{ key: `${section.id}-all`, x0: 0, x1: 0, y: 0, y1: 0, points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] }];
    }
    return own.map((row, i) => ({ key: `${section.id}-${i}`, ...row }));
  });
  return (
    <>
      <path d={HULL} className="bplan-hull" />
      <path d={DECK} className="bplan-deck" />
      {lanes.map((lane) =>
        lane.points === undefined && lane.y1 === undefined ? (
          <rect
            key={lane.key}
            className="bplan-lane"
            x={lane.x0 - LANE_X_PAD}
            y={lane.y - LANE_HALF}
            width={lane.x1 - lane.x0 + LANE_X_PAD * 2}
            height={LANE_HALF * 2}
            rx="10"
          />
        ) : (
          <polygon
            key={lane.key}
            className="bplan-lane"
            points={(lane.points ?? rowOutline(lane, LANE_X_PAD - 4, LANE_HALF - 2))
              .map((point) => point.join(","))
              .join(" ")}
          />
        ),
      )}
      <text x="112" y="230" className="bplan-end">{t("หัวเรือ", "BOW")}</text>
      <text x="890" y="230" className="bplan-end" textAnchor="end">{t("ท้ายเรือ", "STERN")}</text>

      {deck === "upper" ? (
        <>
          <rect x="294" y="262" width="52" height="56" rx="6" className="bplan-fixed" />
          <text x="320" y="295" className="bplan-fixed-text">{t("เวที", "Stage")}</text>
          <rect x="374" y="277" width="196" height="26" rx="5" className="bplan-fixed" />
          <text x="472" y="294" className="bplan-fixed-text">{t("บุฟเฟ่ต์", "Buffet")}</text>
          <rect x="840" y="258" width="56" height="64" rx="6" className="bplan-fixed" />
          <text x="868" y="294" className="bplan-fixed-text">{t("บาร์", "Bar")}</text>
        </>
      ) : (
        <>
          <rect x="120" y="262" width="76" height="56" rx="8" className="bplan-fixed" />
          <text x="158" y="294" className="bplan-fixed-text">{t("เวที", "Stage")}</text>
          <rect x="330" y="275" width="320" height="30" rx="5" className="bplan-fixed" />
          <text x="490" y="294" className="bplan-fixed-text">{t("บุฟเฟ่ต์", "Buffet")}</text>
          <rect x="672" y="262" width="62" height="26" rx="5" className="bplan-fixed" />
          <text x="703" y="279" className="bplan-fixed-text">{t("บาร์", "Bar")}</text>
          <rect x="808" y="258" width="44" height="64" rx="5" className="bplan-stairs" />
          <text x="830" y="294" className="bplan-fixed-text">{t("บันได", "Stairs")}</text>
          <rect x="862" y="258" width="30" height="64" rx="5" className="bplan-fixed" />
          <text x="877" y="294" className="bplan-fixed-text">WC</text>
          <rect x="340" y="81" width="460" height="5" rx="2" className="bplan-window" />
          <rect x="340" y="494" width="460" height="5" rx="2" className="bplan-window" />
        </>
      )}
    </>
  );
}
