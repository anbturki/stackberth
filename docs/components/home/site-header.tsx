"use client";
import { useSearchContext } from "fumadocs-ui/contexts/search";
import { ThemeSwitch } from "fumadocs-ui/layouts/shared/slots/theme-switch";
import Link from "next/link";
import { appName } from "@/lib/shared";
import { BrandMark } from "./brand-mark";
import { DOCS, REPOSITORY_URL } from "./content";
import styles from "./site-header.module.css";

export function SiteHeader() {
  const { setOpenSearch } = useSearchContext();
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.brand}>
        <BrandMark />
        {appName}
      </Link>
      <nav aria-label="Main" className={styles.nav}>
        <Link href={DOCS.introduction}>Docs</Link>
        <a href={REPOSITORY_URL}>GitHub</a>
        <button
          type="button"
          aria-label="Search the docs"
          className={styles.search}
          onClick={() => setOpenSearch(true)}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M14 14l5 5M9 2a7 7 0 1 0 0 14A7 7 0 0 0 9 2z"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
            />
          </svg>
        </button>
        <ThemeSwitch className={styles.theme} />
      </nav>
    </header>
  );
}
