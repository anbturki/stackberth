import {
  MCP_SCOPES,
  type McpScope,
} from "@aliturki/stackberth-common/constants";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/layout/auth-shell";
import { api } from "@/lib/api-client";
import { getSessionWithOrg } from "@/lib/auth-client";
import type { SearchParams } from "@/lib/continue-to";
import { ConsentForm } from "./consent-form";

const SCOPE_LABELS: Record<McpScope, string> = {
  [MCP_SCOPES.read]: "See your projects, services, logs and settings",
  [MCP_SCOPES.write]: "Create, change, deploy and delete your resources",
  [MCP_SCOPES.admin]:
    "Use platform administration, if you are an administrator",
};

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const reqHeaders = await headers();
  const { session } = await getSessionWithOrg(reqHeaders);
  if (!session) redirect("/sign-in");

  const { consent_code: consentCode } = await searchParams;
  if (typeof consentCode !== "string") redirect("/");

  const { data: pending } = await api.api.mcp.consent.get({
    query: { consent_code: consentCode },
    headers: reqHeaders,
  });

  if (!pending) {
    return (
      <AuthShell>
        <h1 className="text-[18px] font-[640] tracking-tight">
          This request has expired
        </h1>
        <p className="text-muted-foreground mt-1.5 text-[12px]">
          Go back to the app you were connecting and start again.
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="flex flex-col gap-5">
        <div className="space-y-1.5">
          <h1 className="text-[18px] font-[640] tracking-tight break-words">
            Allow {pending.clientName} to use your account?
          </h1>
          <p className="text-muted-foreground text-[12px]">
            Signed in as {session.user.email}. Anyone can choose an app name, so
            allow this only if you started it yourself.
          </p>
        </div>
        <ul className="list-disc space-y-1 pl-4 text-[13px]">
          {pending.scopes.map((scope) => (
            <li key={scope}>{SCOPE_LABELS[scope]}</li>
          ))}
        </ul>
        <p className="text-[13px]">
          Access will be sent to{" "}
          <span className="font-mono break-all">{pending.redirectTo}</span>
        </p>
        <ConsentForm
          consentCode={consentCode}
          workspaces={pending.workspaces}
          selectedWorkspaceId={pending.selectedWorkspaceId}
        />
      </div>
    </AuthShell>
  );
}
