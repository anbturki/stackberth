import type { ReactNode } from "react";
import { CargoStacks } from "./cargo-box";
import styles from "./crane.module.css";

export function Crane({ children }: { children: ReactNode }) {
  return (
    <div className={styles.crane}>
      <Boom />
      <Braces />
      <span className={styles.leg} />
      <span className={styles.leg} />
      <div className={styles.lowering}>
        <div className={styles.hoist}>
          <div className={styles.trolley}>Berth 3600</div>
          <Cables />
          <div className={styles.spreader} />
          {children}
        </div>
      </div>
      <Yard />
    </div>
  );
}

function Boom() {
  return (
    <svg className={styles.boom} aria-hidden="true">
      <defs>
        <pattern
          id="truss"
          width="50"
          height="54"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M-2 46L25 14l27 32"
            fill="none"
            stroke="var(--steel-shade)"
            strokeWidth="5"
          />
          <path d="M0 6h50v9H0zM0 40h50v14H0z" fill="var(--steel)" />
        </pattern>
      </defs>
      <rect width="100%" height="54" fill="url(#truss)" />
    </svg>
  );
}

function Braces() {
  return (
    <svg
      className={styles.braces}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M0 100L16 0M100 100L84 0"
        stroke="var(--steel-shade)"
        strokeWidth="9"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Cables() {
  return (
    <svg
      className={styles.cables}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M36 0L2 100M42 0L18 100M58 0L82 100M64 0L98 100"
        stroke="var(--ink)"
        strokeWidth="3"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Yard() {
  return (
    <div className={styles.yard}>
      <svg className={styles.rope} viewBox="0 0 150 90" aria-hidden="true">
        <path
          d="M2 16Q22 70 130 78"
          fill="none"
          stroke="var(--paper)"
          strokeWidth="4"
        />
        <path d="M126 70h16v20h-16z" fill="var(--hull)" />
      </svg>
      <svg className={styles.stock} viewBox="0 0 446 87" aria-hidden="true">
        <CargoStacks heights={[2, 3, 2]} x={0} floor={87} width={86} />
        <CargoStacks heights={[1]} x={360} floor={87} width={86} />
      </svg>
      <div className={styles.quay} />
    </div>
  );
}
