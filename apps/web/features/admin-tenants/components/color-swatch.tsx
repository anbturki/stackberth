type Props = {
  color: string | null;
  size?: "sm" | "md";
  showHex?: boolean;
};

const SIZE = { sm: "h-3 w-3", md: "h-4 w-4" } as const;

export function ColorSwatch({ color, size = "sm", showHex = false }: Props) {
  if (!color) {
    return (
      <span className="text-muted-foreground text-[11px] italic">none</span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`${SIZE[size]} border-border/60 inline-block rounded-sm border shadow-sm`}
        style={{ backgroundColor: color }}
        title={color}
      />
      {showHex && <code className="font-mono text-[11px]">{color}</code>}
    </span>
  );
}
