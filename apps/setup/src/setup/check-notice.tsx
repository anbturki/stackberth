export function CheckNotice({ message }: { message: string | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-warn">
      {message} These settings were not checked. Try again, or continue without
      the check.
    </p>
  );
}
