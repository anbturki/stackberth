import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AuthShell } from "@/components/layout/auth-shell";
import { getSessionWithOrg } from "@/lib/auth-client";

export default async function AuthLayout({
  children,
}: {
  children: ReactNode;
}) {
  const reqHeaders = await headers();
  const { session } = await getSessionWithOrg(reqHeaders);
  if (session) redirect("/");

  return <AuthShell>{children}</AuthShell>;
}
