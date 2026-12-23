// Resolves the flat internal shorthand `<svc>.stackberth.internal` to
// `<svc>.<caller-namespace>.svc.cluster.local` (same environment), reading the
// requesting pod's namespace at query time via the `template` plugin + the
// `kubernetes/client-namespace` metadata. One static cluster-wide block serves
// every namespace - no per-namespace rule, no per-deploy reconcile.
//
// Requires (confirm in the live smoke - this is generated config, not yet
// wired): the `metadata` plugin enabled, `kubernetes` in `pods verified` mode,
// and the Corefile quoting below (double-quoted answer, backtick `.Meta` arg).

import { STACKBERTH_INTERNAL_SUFFIX } from "@aliturki/stackberth-common/constants";

export const STACKBERTH_DNS_BEGIN_MARKER = "# BEGIN stackberth-internal-dns";
export const STACKBERTH_DNS_END_MARKER = "# END stackberth-internal-dns";

const INTERNAL_DNS_TYPES = ["A", "AAAA"] as const;

// Double-quoted answer (the documented CoreDNS form) with the `.Meta` argument
// in a Go-template backtick raw string, so no quote nesting collides.
const CLIENT_NS = "{{ .Meta `kubernetes/client-namespace` }}";
const CNAME_TARGET = `{{ index .Match 1 }}.${CLIENT_NS}.svc.cluster.local`;

export function buildInternalDnsTemplate(): string {
  const blocks = INTERNAL_DNS_TYPES.map(renderTypeBlock).join("\n");
  return `    ${STACKBERTH_DNS_BEGIN_MARKER}\n${blocks}\n    ${STACKBERTH_DNS_END_MARKER}`;
}

function renderTypeBlock(type: (typeof INTERNAL_DNS_TYPES)[number]): string {
  const matchRe = `(.+)\\.${escapeRegex(STACKBERTH_INTERNAL_SUFFIX)}\\.`;
  return [
    `    template IN ${type} ${STACKBERTH_INTERNAL_SUFFIX} {`,
    `      match ${matchRe}`,
    `      answer "{{ .Name }} 60 IN CNAME ${CNAME_TARGET}"`,
    "      fallthrough",
    "    }",
  ].join("\n");
}

export function withStackberthInternalDns(
  currentCorefile: string,
  enabled: boolean,
): string {
  const cleaned = stripManagedBlock(currentCorefile);
  if (!enabled) return cleaned;
  return insertIntoCatchAllBlock(cleaned, buildInternalDnsTemplate());
}

function stripManagedBlock(corefile: string): string {
  // Whole managed-block lines (leading indent of BEGIN through the newline after
  // END), without eating the following line's indentation, so strip is the exact
  // inverse of insert and re-applying is idempotent.
  const pattern = new RegExp(
    `[ \\t]*${escapeRegex(STACKBERTH_DNS_BEGIN_MARKER)}[\\s\\S]*?${escapeRegex(STACKBERTH_DNS_END_MARKER)}[^\\n]*\\n?`,
    "g",
  );
  return corefile.replace(pattern, "");
}

function insertIntoCatchAllBlock(corefile: string, block: string): string {
  // Inject right after the opening brace of the catch-all server block (`.` /
  // `.:53`), the one that handles every zone, so `stackberth.internal` queries land
  // here. Anchor on the `.` zone header (not merely the first `{`, which may open
  // an earlier block) and tolerate plugins on the same line as the brace.
  const re = /(^[ \t]*\.(?::\d+)?[ \t]*\{)[ \t]*\n?/m;
  if (!re.test(corefile)) {
    throw new Error(
      "CoreDNS Corefile has no catch-all (`.`) server block to inject the stackberth internal-DNS template into",
    );
  }
  return corefile.replace(re, `$1\n${block}\n`);
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
