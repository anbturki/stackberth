import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import theme from "./theme.module.css";

export const SURFACES = ["sea", "quay", "sky"] as const;
type Surface = (typeof SURFACES)[number];

type SectionProps = {
  id?: string;
  surface: Surface;
  title: string;
  intro: ReactNode;
  children: ReactNode;
};

export function Section({ id, surface, title, intro, children }: SectionProps) {
  return (
    <section id={id} className={cn(theme.section, theme[surface])}>
      <div className={theme.lead}>
        <h2>{title}</h2>
        <p>{intro}</p>
      </div>
      {children}
    </section>
  );
}
