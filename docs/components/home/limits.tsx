import Link from "next/link";
import { DOCS, LICENCE_URL, LIMITS, REPOSITORY_URL } from "./content";
import styles from "./limits.module.css";

export function Limits() {
  return (
    <>
      <ul className={styles.limits}>
        {LIMITS.map(({ title, detail, link }) => (
          <li key={title}>
            <h3>{title}</h3>
            <p>{detail}</p>
            <Link href={link.href}>{link.label}</Link>
          </li>
        ))}
      </ul>
      <div className={styles.links}>
        <Link href={DOCS.start}>Get started</Link>
        <Link href={DOCS.selfHost}>Run it on a server</Link>
        <a href={REPOSITORY_URL}>GitHub</a>
        <a href={LICENCE_URL}>Apache-2.0 licence</a>
      </div>
    </>
  );
}
