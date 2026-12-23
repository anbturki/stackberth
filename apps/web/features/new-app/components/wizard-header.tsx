"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { SourceKind, WizardStep } from "../types";

interface Props {
  step: WizardStep;
  source: SourceKind;
}

const SOURCE_COPY: Record<SourceKind, { title: string; subtitle: string }> = {
  github: {
    title: "Import a repository",
    subtitle: "Deploy from a GitHub repository.",
  },
  folder: {
    title: "Upload your project",
    subtitle: "Deploy from your own project files - no Git required.",
  },
};

const CONFIGURE_COPY = {
  title: "Configure project",
  subtitle: "We inspected your source - review the build and deploy.",
};

export function WizardHeader({ step, source }: Props) {
  const { title, subtitle } =
    step === "configure" ? CONFIGURE_COPY : SOURCE_COPY[source];
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-[20px] font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground text-[12.5px]">{subtitle}</p>
      </div>
      <Button asChild variant="ghost" size="sm">
        <Link href="/">Cancel</Link>
      </Button>
    </header>
  );
}
