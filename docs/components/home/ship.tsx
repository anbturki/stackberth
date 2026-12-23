import { CargoStacks } from "./cargo-box";
import styles from "./hero.module.css";

const ROWS = [0, 1, 2, 3] as const;
const WINDOWS = ROWS.flatMap((row) =>
  ROWS.map((column) => `M${664 + column * 20} ${176 + row * 30}h12v13h-12z`),
).join("");

export function Ship() {
  return (
    <svg viewBox="26 96 828 324" className={styles.shipDrawing}>
      <title>A container ship moored at the quay</title>
      <CargoStacks
        heights={[3, 5, 5, 4, 6, 5, 4]}
        x={90}
        floor={330}
        width={74}
      />
      <path d="M690 160v-58h26v58z" fill="var(--hull)" />
      <path d="M654 158h92v172h-92z" fill="var(--paper)" />
      <path d="M640 146h120v16H640z" fill="var(--steel)" />
      <path d={WINDOWS} fill="var(--paper-ink)" />
      <path d={WINDOWS} fill="var(--yellow)" className={styles.nightLight} />
      <path d="M30 330h820l-38 88H86z" fill="var(--hull)" />
      <path d="M78 400h742l-8 18H86z" fill="var(--steel)" />
      <path d="M30 330h820l-3 8H34z" fill="#fff" fillOpacity=".28" />
    </svg>
  );
}
