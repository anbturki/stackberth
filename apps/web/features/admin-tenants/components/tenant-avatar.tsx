"use client";

import { Building } from "lucide-react";
import { useState } from "react";

type Size = "sm" | "md" | "lg";

type Props = {
  logoUrl: string | null;
  displayName: string;
  size?: Size;
};

const BOX_CLASS: Record<Size, string> = {
  sm: "h-7 w-7",
  md: "h-9 w-9",
  lg: "h-12 w-12",
};

const ICON_CLASS: Record<Size, string> = {
  sm: "h-3.5 w-3.5",
  md: "h-4 w-4",
  lg: "h-5 w-5",
};

export function TenantAvatar({ logoUrl, displayName, size = "sm" }: Props) {
  const [failed, setFailed] = useState(false);
  const showLogo = logoUrl && !failed;
  return (
    <div
      className={`bg-secondary text-muted-foreground border-border/60 flex shrink-0 items-center justify-center overflow-hidden rounded-md border ${BOX_CLASS[size]}`}
    >
      {showLogo ? (
        <img
          src={logoUrl}
          alt={`${displayName} logo`}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <Building className={ICON_CLASS[size]} />
      )}
    </div>
  );
}
