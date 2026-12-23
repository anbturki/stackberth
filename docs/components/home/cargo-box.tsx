export const PAINTS = [
  "--cargo-red",
  "--cargo-teal",
  "--yellow",
  "--cargo-violet",
  "--paper",
] as const;
export type Paint = (typeof PAINTS)[number];

const HEIGHT = 27;
const RIB_SPACING = 8;

type CargoBoxProps = { x: number; y: number; width: number; paint: Paint };

export function CargoBox({ x, y, width, paint }: CargoBoxProps) {
  const ribCount = Math.floor((width - 9) / RIB_SPACING) + 1;
  const ribs = Array.from(
    { length: ribCount },
    (_, index) => `M${x + 6 + index * RIB_SPACING} ${y + 4}v19`,
  ).join("");
  return (
    <>
      <path
        d={`M${x} ${y}h${width}v${HEIGHT}h-${width}z`}
        fill={`var(${paint})`}
      />
      <path d={ribs} stroke="#000" strokeOpacity=".17" strokeWidth="2" />
    </>
  );
}

type CargoStackProps = {
  heights: readonly number[];
  x: number;
  floor: number;
  width: number;
};

const COLUMN_GAP = 4;
const ROW_STEP = 29;

export function CargoStacks({ heights, x, floor, width }: CargoStackProps) {
  return heights.flatMap((height, column) =>
    Array.from({ length: height }, (_, row) => {
      const left = x + column * (width + COLUMN_GAP);
      const top = floor - HEIGHT - row * ROW_STEP;
      return (
        <CargoBox
          key={`${left}-${top}`}
          x={left}
          y={top}
          width={width}
          paint={PAINTS[(column * 3 + row * 2) % PAINTS.length]}
        />
      );
    }),
  );
}
