import { PLATFORM_BRAND_NAME } from "@aliturki/stackberth-common/constants";
import { continueTo, type SearchParams } from "@/lib/continue-to";
import { getTenantBrand } from "@/lib/tenant";
import { AuthForm } from "./auth-form";

export default async function AuthPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const redirectTo = continueTo(await searchParams);
  const brand = await getTenantBrand();
  const name = brand?.displayName ?? PLATFORM_BRAND_NAME;
  return (
    <div className="bg-card rounded-xl border p-6 shadow-sm">
      <div className="mb-5 space-y-1.5">
        <h1 className="text-[18px] font-[640] tracking-tight">Welcome</h1>
        <p className="text-muted-foreground text-[12px]">
          Sign in to your {name} account.
        </p>
      </div>
      <AuthForm
        redirectTo={redirectTo}
        hasGoogle={brand?.googleSignIn ?? false}
      />
    </div>
  );
}
