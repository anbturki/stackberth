import Link from "next/link";
import { CommandBox } from "./command-box";
import { DOCS, REPOSITORY_URL } from "./content";
import { Crane } from "./crane";
import styles from "./hero.module.css";
import { Ship } from "./ship";

export function Hero() {
  return (
    <section className={styles.hero}>
      <Backdrop />
      <div className={styles.grid}>
        <div className={styles.words}>
          <h1>Dock your apps on servers you own.</h1>
          <p>
            Stackberth is an open source platform that runs your apps and
            databases on your own servers.
          </p>
          <div className={styles.links}>
            <Link href={DOCS.start}>Get started</Link>
            <a href={REPOSITORY_URL}>View on GitHub</a>
          </div>
        </div>
        <div className={styles.ship}>
          <Ship />
        </div>
        <Crane>
          <CommandBox />
        </Crane>
      </div>
    </section>
  );
}

function Backdrop() {
  return (
    <div>
      <span className={styles.moon} />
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
      <svg className={styles.sea} aria-hidden="true">
        <path
          d="M20 104h120M210 126h190M430 102h90M560 130h90M30 136h80"
          stroke="var(--wave)"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
