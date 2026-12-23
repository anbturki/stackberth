type Props = {
  logoUrl: string | null;
  displayName: string;
};

export function TenantLogoField({ logoUrl, displayName }: Props) {
  if (!logoUrl) {
    return (
      <span className="text-muted-foreground text-[12px] italic">none</span>
    );
  }
  return (
    <div className="flex items-start gap-3">
      <div className="bg-background border-border/60 flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border p-1">
        <img
          src={logoUrl}
          alt={`${displayName} logo`}
          className="h-full w-full object-contain"
        />
      </div>
      <a
        href={logoUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary mt-0.5 break-all text-[11px] underline-offset-2 hover:underline"
      >
        {logoUrl}
      </a>
    </div>
  );
}
