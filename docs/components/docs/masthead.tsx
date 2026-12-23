import { PageBreadcrumb } from "fumadocs-ui/layouts/docs/page";
import type { ReactNode } from "react";
import { CargoBox, PAINTS } from "@/components/home/cargo-box";
import { cn } from "@/lib/cn";
import styles from "./masthead.module.css";

type MastheadProps = {
  title: string;
  description?: string;
  berth: number;
  children: ReactNode;
};

export function Masthead({
  title,
  description,
  berth,
  children,
}: MastheadProps) {
  return (
    <header className={styles.masthead}>
      <svg className={styles.boom} aria-hidden="true">
        <defs>
          <pattern
            id="docs-truss"
            width="26"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M-1 20L13 5l14 15"
              fill="none"
              stroke="var(--steel-shade)"
              strokeWidth="3"
            />
            <path d="M0 0h26v5H0zM0 17h26v7H0z" fill="var(--steel)" />
          </pattern>
        </defs>
        <rect width="100%" height="24" fill="url(#docs-truss)" />
      </svg>
      <Hills />
      <Cargo berth={berth} />
      <div className={styles.words}>
        <PageBreadcrumb className={styles.breadcrumb} />
        <h1 className={styles.title}>{breakAfterSlash(title)}</h1>
        {description && <p className={styles.description}>{description}</p>}
        <div className={cn("not-prose", styles.actions)}>{children}</div>
      </div>
    </header>
  );
}

function breakAfterSlash(title: string) {
  const [scope, name] = title.split("/");
  if (!name) return title;
  return (
    <>
      {scope}/<wbr />
      {name}
    </>
  );
}

function Hills() {
  return (
    <svg
      className={styles.hills}
      viewBox="0 0 1440 150"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M0 120C160 40 300 82 430 64S700 0 860 56 1140 82 1440 26V150H0Z"
        fill="var(--hills)"
      />
    </svg>
  );
}

const COLUMN_HEIGHT = 3;
const COLUMNS = 6;
const BOX_WIDTH = 60;
const COLUMN_STEP = 64;
const ROW_STEP = 29;
const FLOOR = 400;
const LIFT = 34;

function slotOf(berth: number) {
  const column = Math.floor(berth / COLUMN_HEIGHT);
  const row = berth % COLUMN_HEIGHT;
  return {
    x: (COLUMNS - 1 - column) * COLUMN_STEP,
    y: FLOOR - ROW_STEP * (row + 1),
    paint: PAINTS[(column * 3 + row * 2) % PAINTS.length],
  };
}

/** Pages in reading order: earlier ones are stacked, this one is on the hook. */
function Cargo({ berth }: { berth: number }) {
  const landed = Array.from({ length: berth }, (_, index) => slotOf(index));
  const current = slotOf(berth);
  const top = current.y - LIFT;
  return (
    <svg
      className={styles.cargo}
      viewBox={`0 0 ${COLUMNS * COLUMN_STEP} ${FLOOR}`}
      aria-hidden="true"
    >
      {landed.map((slot) => (
        <CargoBox key={`${slot.x}-${slot.y}`} {...slot} width={BOX_WIDTH} />
      ))}
      <path
        d={`M${current.x + 8} 0V${top}M${current.x + BOX_WIDTH - 8} 0V${top}`}
        stroke="var(--ink)"
        strokeWidth="3"
      />
      <CargoBox {...current} y={top} width={BOX_WIDTH} />
      <path
        d={`M${current.x} ${top - 6}h${BOX_WIDTH}v6h-${BOX_WIDTH}z`}
        fill="var(--ink)"
      />
    </svg>
  );
}
