interface ReadOnlyFieldProps {
  label: string;
  value: string;
  mono?: boolean;
}

/**
 * Term/definition row used by the *-detail.tsx configuration panels.
 * Lives at the app level (not under `ui/`) because it is a domain
 * convention, not a shadcn primitive.
 */
export function ReadOnlyField({ label, value, mono }: ReadOnlyFieldProps) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={mono ? "font-mono text-xs" : "text-sm"}>{value}</dd>
    </div>
  );
}
