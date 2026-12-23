import {
  GITHUB_CONNECT_PROBLEM,
  type GithubConnectProblem,
} from "stackberth-common/constants";
import { AuthShell } from "@/components/layout/auth-shell";
import { api } from "@/lib/api-client";
import { ConnectForm } from "./connect-form";

const MESSAGES: Record<GithubConnectProblem, { title: string; body: string }> =
  {
    [GITHUB_CONNECT_PROBLEM.expired]: {
      title: "This request has expired",
      body: "Go back to your workspace and connect GitHub again.",
    },
    [GITHUB_CONNECT_PROBLEM.notAdmin]: {
      title: "GitHub was not connected",
      body: "You need admin rights on every repository the app can use, and at least one repository. Change the selection on GitHub, or ask an admin to connect it, then try again.",
    },
  };

function Problem({ problem }: { problem: GithubConnectProblem }) {
  const { title, body } = MESSAGES[problem];
  return (
    <AuthShell>
      <h1 className="text-[18px] font-[640] tracking-tight">{title}</h1>
      <p className="text-muted-foreground mt-1.5 text-[12px]">{body}</p>
    </AuthShell>
  );
}

export default async function ConnectGithubPage({
  searchParams,
}: {
  searchParams: Promise<{
    request?: string | string[];
    problem?: string | string[];
  }>;
}) {
  const { request, problem } = await searchParams;
  if (problem === GITHUB_CONNECT_PROBLEM.notAdmin) {
    return <Problem problem={problem} />;
  }
  const token = typeof request === "string" ? request : "";
  const { data: pending } = await api.api.integrations.github[
    "install-request"
  ].get({ query: { request: token } });
  if (!pending) return <Problem problem={GITHUB_CONNECT_PROBLEM.expired} />;

  // The requester chooses the workspace name, so names stay in labelled rows
  // where they cannot read as part of this page's own text.
  const details = [
    { label: "GitHub account", value: pending.accountLogin },
    { label: "Workspace", value: pending.workspaceName },
    { label: "Address", value: pending.returnHost },
    { label: "Asked by", value: pending.requestedBy },
  ];

  return (
    <AuthShell>
      <div className="flex flex-col gap-5">
        <div className="space-y-1.5">
          <h1 className="text-[18px] font-[640] tracking-tight">
            Connect GitHub to this workspace?
          </h1>
          <p className="text-muted-foreground text-[12px]">
            Everyone in the workspace will be able to read and deploy the
            repositories you selected. Connect only if you started this
            yourself.
          </p>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px]">
          {details.map(({ label, value }) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="truncate" title={value}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <ConnectForm request={token} />
      </div>
    </AuthShell>
  );
}
