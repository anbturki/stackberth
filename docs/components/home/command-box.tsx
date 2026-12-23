"use client";
import { useState } from "react";
import styles from "./command-box.module.css";
import { RUNNERS, type Runner } from "./content";
import { CopyButton } from "./copy-button";

export function CommandBox() {
  const [runner, setRunner] = useState<Runner>("npx");
  const command = `${runner} stackberth`;
  return (
    <div className={styles.box}>
      <div className={styles.controls}>
        <fieldset aria-label="Run with" className={styles.runners}>
          {RUNNERS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === runner}
              onClick={() => setRunner(name)}
            >
              {name}
            </button>
          ))}
        </fieldset>
        <CopyButton text={command} className={styles.copy} />
      </div>
      <code className={styles.command}>{command}</code>
      <ul className={styles.needs}>
        <li>Needs Docker with Compose</li>
        <li>Node.js 20.12 or later, or Bun</li>
      </ul>
    </div>
  );
}
