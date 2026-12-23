import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isPlatformAdmin } from "@/lib/auth-client";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function DevicePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user_code } = await searchParams;
  return (
    <div className="bg-background flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-md space-y-4 rounded border bg-card p-6">
        <header>
          <h1 className="text-base font-semibold">Authorize a device</h1>
          <p className="text-muted-foreground mt-1 text-[13px]">
            Enter the code shown by the CLI. A platform admin will approve and
            bind it to a host cluster.
          </p>
        </header>
        <form action={routeUserCode} className="flex flex-col gap-3">
          <input
            name="user_code"
            defaultValue={typeof user_code === "string" ? user_code : ""}
            placeholder="XXXX-XXXX"
            className="border-input bg-background rounded border px-3 py-2 font-mono text-sm uppercase tracking-widest"
            autoComplete="off"
            spellCheck={false}
            required
          />
          <button
            type="submit"
            className="bg-primary text-primary-foreground rounded px-3 py-2 text-sm font-medium"
          >
            Continue
          </button>
        </form>
      </div>
    </div>
  );
}

async function routeUserCode(formData: FormData) {
  "use server";
  const raw = String(formData.get("user_code") ?? "").trim();
  if (!raw) return;
  // Strip everything but the alphanumerics. Better Auth normalizes the same
  // way when looking up. Uppercase: code charset is uppercase letters + digits.
  const cleanCode = raw.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const reqHeaders = await headers();
  if (!(await isPlatformAdmin(reqHeaders))) {
    redirect(
      `/sign-in?next=${encodeURIComponent(`/device?user_code=${cleanCode}`)}`,
    );
  }
  redirect(`/admin/device-auth/${cleanCode}`);
}
