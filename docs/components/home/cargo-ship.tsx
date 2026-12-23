import { cn } from "@/lib/cn";
import styles from "./cargo-ship.module.css";
import { CARGO, type CargoItem } from "./content";
import theme from "./theme.module.css";

export function CargoShip() {
  return (
    <div>
      <div className={styles.deck}>
        {CARGO.map(({ title, items }) => (
          <ul key={title} aria-label={title} className={styles.stack}>
            {items.map((item) => (
              <CargoContainer key={item.title} {...item} />
            ))}
          </ul>
        ))}
      </div>
      <svg
        className={styles.hull}
        viewBox="0 0 1300 150"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M0 0h1300l-70 150H90z" fill="var(--hull)" />
        <path d="M66 112h1182l-18 38H90z" fill="var(--steel)" />
      </svg>
    </div>
  );
}

function CargoContainer({ title, detail, color }: CargoItem) {
  return (
    <li className={cn(styles.container, theme[color])}>
      <strong>{title}</strong>
      {detail}
    </li>
  );
}
