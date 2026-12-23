#!/usr/bin/env bash
# stackberth-install.sh - bootstrap a fresh K3s + Cilium + Tailscale node and
# register it with Stackberth console via RFC 8628 device-auth + handback.
#
# Operators do NOT run this URL directly. The console's per-host install
# route (/i/<id>) prepends a preamble that exports STACKBERTH_CONSOLE_API_BASE_URL
# + STACKBERTH_HOST_CLUSTER_ID, then concatenates this script body. Operator runs:
#   curl -fsSL https://example.com/i/<host-id> | sudo bash
#
# After preflight + device-auth (operator approves in console UI), the script
# calls /api/cluster-bootstrap/issue which returns a server-issued
# Tailscale auth-key + hostname. No secrets are pasted on the box.
#
# Env contract (set by the personalized /i/<id> preamble OR by the operator
# for manual smoke testing):
#   STACKBERTH_CONSOLE_API_BASE_URL   prod: https://example.com / dev: https://dev.example.com
#   STACKBERTH_HOST_CLUSTER_ID        cuid2 of the host_cluster row to bind to
#
# Pinned versions:
#   K3s              v1.34.7+k3s1
#   Cilium           1.19.5  (docs.cilium.io/en/stable/installation/k3s/)
#   Traefik          41.0.0 chart / v3.7.5 (github.com/traefik/traefik-helm-chart)
#   Tailscale operator 1.98.4 (pkgs.tailscale.com/helmcharts)
#
# Idempotent for re-runs: each stage no-ops if its target already exists.

set -euo pipefail
shopt -s inherit_errexit

K3S_VERSION="v1.34.7+k3s1"
CILIUM_VERSION="1.19.5"
K3S_POD_CIDR="10.42.0.0/16"
# Traefik serves direct public ingress in hostNetwork mode (Cilium stays CNI-only).
TRAEFIK_CHART_VERSION="41.0.0"
TRAEFIK_HELM_REPO="https://traefik.github.io/charts"
# Tailscale operator: the console reaches this cluster's apiserver via the
# operator's API server proxy (auth mode + tailnet identity). Chart pinned;
# helm CLI itself is fetched latest-stable (build-time tool, like cilium-cli).
TAILSCALE_OPERATOR_VERSION="1.98.4"
TAILSCALE_HELM_REPO="https://pkgs.tailscale.com/helmcharts"
DEVICE_GRANT="urn:ietf:params:oauth:grant-type:device_code"
CLIENT_ID="stackberth-init-sh"
LOG_PREFIX="[stackberth-install]"
CURL_MAX_TIME=15
# Large release binaries (the ~66MB cilium-cli tarball) need a far longer budget
# than the short control-plane/API calls above; 15s starved the tarball on a slow
# link (partial download -> tar EOF). Kept separate so a real hang on a small call
# still fails fast.
CURL_DOWNLOAD_MAX_TIME=300
# Full local transcript. The console only receives per-stage summaries + the
# failure tail; an operator who SSHes in reads everything here. set -x is
# deliberately NOT enabled, so curl --data bodies (auth-key, kubeconfig) never
# land in this file.
LOG_FILE="/var/log/stackberth-install.log"

DEVICE_CODE=""
ACCESS_TOKEN=""
HOST_CLUSTER_SLUG=""
# Stage the script is currently in + whether its failure was already reported,
# so the EXIT trap can report a catch-all failure (e.g. from `die`) exactly once.
CURRENT_STAGE=""
STAGE_ERROR_REPORTED=0
TAILSCALE_AUTH_KEY=""
TAILSCALE_HOSTNAME=""
TAILSCALE_FQDN=""
OPERATOR_HOSTNAME=""
OPERATOR_OAUTH_CLIENT_ID=""
OPERATOR_OAUTH_CLIENT_SECRET=""
# How the console reaches this cluster's apiserver, handed back by
# /api/cluster-bootstrap/issue. tailscale-proxy installs the Tailscale
# operator; cf-tunnel-access installs cloudflared instead and never installs
# the operator (its only job is the API-server proxy).
APISERVER_REACH_MODE=""
CLOUDFLARED_TUNNEL_TOKEN=""
CLOUDFLARED_NAMESPACE="cloudflare-tunnel"
CLOUDFLARED_IMAGE="cloudflare/cloudflared:2026.6.1"

log() { printf '%s %s\n' "$LOG_PREFIX" "$*"; }
die() { printf '%s FAIL: %s\n' "$LOG_PREFIX" "$*" >&2; exit 1; }

# Sampled once at startup: command-substitution wrappers like hyperlink() run
# with stdout redirected to a pipe, so an inline [[ -t 1 ]] would lie.
STDOUT_IS_TTY=0
[[ -t 1 ]] && STDOUT_IS_TTY=1

# OSC 8 hyperlink wrapper. On modern terminals (iTerm2, Terminal.app on
# Sequoia+, Windows Terminal >= 1.4, VS Code >= 1.72, Warp, kitty, wezterm,
# alacritty >= 0.11, VTE >= 0.50) the label becomes a click-to-open-in-local-
# browser link. Non-supporting terminals silently strip the unknown OSC and
# print the label - the URL stays copy-pasteable either way.
hyperlink() {
  local url="$1" label="${2:-$1}"
  if (( STDOUT_IS_TTY )); then
    printf '\e]8;;%s\e\\%s\e]8;;\e\\' "$url" "$label"
  else
    printf '%s' "$label"
  fi
}

# Best-effort open the URL in the operator's local default browser when this
# script is running on their own machine (no SSH). Bounded by timeout so a
# hung opener cannot stall the install, and never fails the script.
maybe_open_local_browser() {
  local url="$1"
  [[ -n "${SSH_CONNECTION:-}${SSH_CLIENT:-}${SSH_TTY:-}" ]] && return 0
  if command -v open >/dev/null 2>&1; then
    timeout 2 open "$url" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    timeout 2 xdg-open "$url" >/dev/null 2>&1 || true
  elif command -v wslview >/dev/null 2>&1; then
    timeout 2 wslview "$url" >/dev/null 2>&1 || true
  fi
}

# Print an ANSI QR code if qrencode is on PATH; operator scans with phone.
# Don't auto-install (rude inside curl | sudo bash) - just use it opportunistically.
print_url_qr() {
  local url="$1"
  (( STDOUT_IS_TTY )) || return 0
  command -v qrencode >/dev/null 2>&1 || return 0
  printf '  Or scan with your phone:\n'
  qrencode -t ANSIUTF8 -m 1 -o - "$url" | sed 's/^/    /'
}

require_env() {
  local v
  for v in STACKBERTH_CONSOLE_API_BASE_URL STACKBERTH_HOST_CLUSTER_ID; do
    [[ -n "${!v:-}" ]] || die "missing env $v (curl /i/<host-id> bakes these in - hitting the wrong URL?)"
  done
}

# Compose the console error message: exit code + tail of the local transcript
# so the failing command's own output shows up in the console stepper, not
# just "stage exit N". Bounded under the progress schema's 2048-char cap.
# The log captures stderr too, and this tail is POSTed to the console where an
# operator reads it, so it is scrubbed on the way out. Nothing prints a
# credential today; this is what keeps that true when someone adds a command
# that echoes its own arguments while a credential is live.
redact_secrets() {
  sed -E \
    -e 's/(tskey-[A-Za-z0-9]{4})[A-Za-z0-9-]+/\1<redacted>/g' \
    -e 's/(--auth-key=)[^[:space:]]+/\1<redacted>/g' \
    -e 's/(K3S_TOKEN=)[^[:space:]]+/\1<redacted>/g' \
    -e 's/K10[A-Za-z0-9:.]{20,}/<redacted>/g'
}

stage_failure_message() {
  local name="$1" rc="$2" tail_txt
  sync 2>/dev/null || true
  tail_txt=$(tail -n 20 "$LOG_FILE" 2>/dev/null | tail -c 1600 | redact_secrets)
  printf 'stage %s exit %s\n--- log tail ---\n%s' "$name" "$rc" "$tail_txt"
}

run_stage() {
  local name="$1"; shift
  local started=$SECONDS duration_ms rc=0
  CURRENT_STAGE="$name"
  log "==> $name"
  report_progress "$name" start "" "" || true
  if "$@"; then
    duration_ms=$(( (SECONDS - started) * 1000 ))
    log "<== $name ($((SECONDS - started))s)"
    report_progress "$name" end "" "$duration_ms" || true
  else
    rc=$?
    duration_ms=$(( (SECONDS - started) * 1000 ))
    report_progress "$name" error "$(stage_failure_message "$name" "$rc")" "$duration_ms" || true
    STAGE_ERROR_REPORTED=1
    return "$rc"
  fi
}

# report_progress <stage> <status> <message> <duration_ms>: best-effort
# fire-and-forget POST to the console. No-op until ACCESS_TOKEN is set
# (preflight + device_auth happen before bearer is available). Never blocks
# the install; the API call has its own timeout.
report_progress() {
  local stage="$1" status="$2" message="$3" duration_ms="$4"
  [[ -n "$ACCESS_TOKEN" && -n "$DEVICE_CODE" ]] || return 0
  local body
  body=$(jq -nc \
    --arg dc "$DEVICE_CODE" --arg s "$stage" --arg st "$status" \
    --arg m "$message" --arg d "$duration_ms" \
    '{deviceCode:$dc, stage:$s, status:$st}
     + (if $m == "" then {} else {message:$m} end)
     + (if $d == "" then {} else {durationMs:($d|tonumber)} end)')
  http_post /api/cluster-bootstrap/progress "$body" "$ACCESS_TOKEN" >/dev/null 2>&1 || true
}

# EXIT trap: always point the operator at the full log, and on ANY non-zero exit
# (including `die`, which bypasses run_stage's per-stage error report) fire one
# catch-all error event for the current stage so the console marks the cluster
# failed instead of looking healthy. Skipped if run_stage already reported, or
# before device_auth sets the bearer (report_progress no-ops without it).
on_exit() {
  local rc=$?
  printf '%s full log: %s\n' "$LOG_PREFIX" "$LOG_FILE" >&2
  if (( rc != 0 )) && [[ "$STAGE_ERROR_REPORTED" != 1 && -n "$CURRENT_STAGE" ]]; then
    report_progress "$CURRENT_STAGE" error \
      "$(stage_failure_message "$CURRENT_STAGE" "$rc")" "" || true
  fi
}

# wait_for <description> <max_seconds> <command...>: poll command until it
# exits 0, or die after max_seconds. Sleeps 1s between attempts.
wait_for() {
  local desc="$1" max="$2"; shift 2
  local tries=0
  until "$@" >/dev/null 2>&1; do
    (( tries++ < max )) || die "$desc did not succeed in ${max}s"
    sleep 1
  done
}

# retry <max> <command...>: run command, retrying on non-zero up to <max>
# attempts with linear backoff. Wraps network downloads so one transient
# blip (DNS hiccup, TLS reset) doesn't fail the whole install.
retry() {
  local max="$1"; shift
  local n=1
  until "$@"; do
    (( n < max )) || return 1
    log "  retry ${n}/$((max - 1)) after transient failure"
    sleep $(( n * 2 ))
    (( n++ ))
  done
}

# Map `uname -m` to the Go arch string upstream release assets use. K3s +
# Tailscale installers self-detect arch; cilium-cli does not, so its tarball
# (cilium-linux-amd64 / cilium-linux-arm64) is the only spot that needs this.
detect_goarch() {
  case "$(uname -m)" in
    x86_64 | amd64) printf amd64 ;;
    aarch64 | arm64) printf arm64 ;;
    *) die "unsupported CPU arch $(uname -m); cilium-cli ships amd64/arm64 only" ;;
  esac
}

# Discover this node's current public IPv4 from cloud metadata so K3s can
# advertise it (--node-external-ip), which is what the console reads to keep the
# tenant app-DNS wildcard pointed at live nodes across IP churn. AWS IMDSv2
# first (the instance requires a token: http_tokens=required), then the EC2-
# compatible tokenless path (IMDSv1 + Hetzner Cloud's mirror). Echoes the IP or
# nothing; callers treat empty as "no public IP to advertise". Never fatal.
# Hetzner's EC2-compat metadata path needs live validation before first Hetzner
# run; AWS IMDSv2 is the validated path for the current cluster.
detect_node_public_ip() {
  local ip token
  token=$(curl -fsS --max-time 3 -X PUT \
    -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' \
    http://169.254.169.254/latest/api/token 2>/dev/null || true)
  if [[ -n "$token" ]]; then
    ip=$(curl -fsS --max-time 3 -H "X-aws-ec2-metadata-token: $token" \
      http://169.254.169.254/latest/meta-data/public-ipv4 2>/dev/null || true)
    [[ "$ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]] && { printf '%s' "$ip"; return 0; }
  fi
  ip=$(curl -fsS --max-time 3 \
    http://169.254.169.254/latest/meta-data/public-ipv4 2>/dev/null || true)
  [[ "$ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]] && printf '%s' "$ip"
  return 0
}

# Helm CLI is a build-time tool (like cilium-cli): fetched latest-stable; the
# charts it installs are version-pinned per-stage. Shared by traefik + operator.
ensure_helm() {
  command -v helm >/dev/null && return 0
  retry 3 bash -c \
    'curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | bash'
}

# http_post <path> <body> [bearer]: echoes "<body>\n<http_code>" on stdout.
# Single request per call - critical so we don't double-poll RFC 8628 endpoints.
http_post() {
  local path="$1" body="$2" bearer="${3:-}"
  # Identifiable UA so CF firewall events name this client. Not load-bearing
  # for any current rule, but makes future per-client allowlisting trivial.
  local args=( -sS -o - -w '\n%{http_code}' --max-time "$CURL_MAX_TIME"
               -X POST -H 'content-type: application/json'
               -A 'stackberth-install/1.0 (+https://github.com/anbturki/stackberth)'
               --data "$body" )
  [[ -n "$bearer" ]] && args+=( -H "authorization: Bearer $bearer" )
  curl "${args[@]}" "${STACKBERTH_CONSOLE_API_BASE_URL}${path}"
}

stage_preflight() {
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq curl jq ca-certificates apt-transport-https gnupg
  # Positive health check: a stale `tailscale` binary with a broken
  # `tailscaled` would pass `command -v` and skip the reinstall.
  if ! tailscale version >/dev/null 2>&1 || ! systemctl is-enabled --quiet tailscaled 2>/dev/null; then
    curl -fsSL https://tailscale.com/install.sh | sh
  fi
  preflight_diag
}

# Diagnostics only: reports kernel, RAM, firewall state, and outbound
# reachability. Results stream to stdout AND accumulate in PREFLIGHT_CHECKS
# (JSON array) which is posted to /bind-intent and surfaced on the admin
# approval page. NEVER auto-modifies host firewall - that's a footgun
# (a bad ufw rule locks the operator out of SSH); cloud SG is the gating
# layer.
PREFLIGHT_CHECKS='[]'

# preflight_record <label> <status:ok|warn|fail> [detail]
preflight_record() {
  local label="$1" status="$2" detail="${3:-}"
  local glyph
  case "$status" in
    ok)   glyph='ok' ;;
    warn) glyph='WARN' ;;
    fail) glyph='FAIL' ;;
    *)    glyph="$status" ;;
  esac
  if [[ -n "$detail" ]]; then
    log "  $glyph $label: $detail"
  else
    log "  $glyph $label"
  fi
  PREFLIGHT_CHECKS=$(jq -c \
    --arg l "$label" --arg s "$status" --arg d "$detail" \
    '. + [ {label:$l, status:$s} + (if $d == "" then {} else {detail:$d} end) ]' \
    <<<"$PREFLIGHT_CHECKS")
}

preflight_diag() {
  local kernel ram_mb kmaj kmin
  kernel=$(uname -r)
  ram_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
  preflight_record "kernel" ok "$kernel"
  preflight_record "ram" ok "${ram_mb} MB"

  # Cilium docs require kernel 5.10+ for full eBPF feature parity.
  kmaj=${kernel%%.*}
  kmin=${kernel#*.}; kmin=${kmin%%.*}
  if (( kmaj < 5 || (kmaj == 5 && kmin < 10) )); then
    preflight_record "kernel >= 5.10" warn "got $kernel; eBPF features may degrade"
  fi
  if (( ram_mb < 1800 )); then
    preflight_record "ram >= 2 GB" warn "${ram_mb} MB; K3s+Cilium may OOM under load"
  fi

  # Report-only on host firewall - active firewall is a hint that the
  # operator has a non-default config and should verify intra-cluster
  # ports manually.
  if systemctl is-active --quiet ufw 2>/dev/null; then
    preflight_record "host firewall" warn "ufw is active; verify intra-cluster ports are allowed"
  elif systemctl is-active --quiet firewalld 2>/dev/null; then
    preflight_record "host firewall" warn "firewalld is active; verify intra-cluster ports are allowed"
  else
    preflight_record "host firewall" ok "inactive"
  fi

  # Outbound probes: fatal if blocked because the very next stages depend on
  # these. Covers every external source a bringup stage fetches from - K3s +
  # Cilium images (quay), the K3s installer, Tailscale login + chart, the
  # Cilium CLI (github), and the Traefik chart. 5-second timeout per probe so a
  # hung DNS resolver fails fast.
  local probe
  for probe in \
    https://get.k3s.io \
    https://quay.io \
    https://login.tailscale.com \
    https://github.com \
    "${TRAEFIK_HELM_REPO}/index.yaml" \
    "${TAILSCALE_HELM_REPO}/index.yaml"; do
    if curl -fsS -o /dev/null --max-time 5 "$probe"; then
      preflight_record "outbound ${probe}" ok ""
    else
      preflight_record "outbound ${probe}" fail "blocked by DNS/firewall/egress"
      die "outbound probe failed: $probe (DNS/firewall/egress block?)"
    fi
  done

  # Platform prereq: the console is THE bringup dependency - device-auth,
  # bind-intent, credential fetch, and handback all call it. A dead or wrong
  # base URL otherwise surfaces only in stage_device_auth, minutes into host
  # setup; probe it up front with an actionable message. GET the base host
  # (a 2xx or a redirect both prove reachability + TLS).
  local console="${STACKBERTH_CONSOLE_API_BASE_URL%/}"
  if curl -fsS -o /dev/null --max-time 5 "$console"; then
    preflight_record "platform console reachable" ok "$console"
  else
    preflight_record "platform console reachable" fail "$console unreachable"
    die "platform console unreachable at ${console} - bringup needs it for device-auth, credentials, and handback (check the URL baked in by curl /i/<host-id>, DNS, and egress)"
  fi
}

stage_tailscale_up() {
  [[ -n "$TAILSCALE_AUTH_KEY" && -n "$TAILSCALE_HOSTNAME" ]] \
    || die "stage_tailscale_up called before fetch_credentials"
  local ts_status backend_state self_hostname
  ts_status=$(tailscale status --json 2>/dev/null) || ts_status="{}"
  backend_state=$(jq -er '.BackendState // empty' <<<"$ts_status" 2>/dev/null) || backend_state=""
  self_hostname=$(jq -er '.Self.HostName // empty' <<<"$ts_status" 2>/dev/null) || self_hostname=""
  if [[ "$backend_state" == "Running" && "$self_hostname" != "$TAILSCALE_HOSTNAME" ]]; then
    # A prior life of this box (a snapshotted image, a failed earlier install)
    # can leave tailscaled already authenticated - to a foreign tailnet, or to
    # ours under a stale name. Left alone, the branch below treats "Running"
    # as done and every later stage resolves IPs on that wrong identity (this
    # is how a node ended up dialing an unrelated tailnet's 100.x address).
    # `tailscale logout` is the one CLI-documented way to force a clean
    # re-auth (tailscale.com/kb/1080/cli); relying on --reset plus a fresh
    # --auth-key alone to silently switch identity is not documented.
    log "tailscale already up as '$self_hostname', not this node ('$TAILSCALE_HOSTNAME'); logging out of the stale identity before rejoining"
    tailscale logout || true
    backend_state=""
  fi
  if [[ "$backend_state" == "Running" ]]; then
    log "tailscale already up: $(tailscale ip -4)"
  else
    # No --advertise-tags: the auth-key is pre-tagged server-side with the
    # per-cluster tag (cluster.tailscaleTag). Asking for any additional tag
    # not on the key fails with "requested tags ... not permitted".
    # --reset clears any remembered flags from a prior `tailscale up` run on
    # the same box (e.g. an earlier install.sh attempt with stale flags);
    # without it tailscale refuses to silently drop a remembered flag.
    # --accept-dns=false: never let Tailscale MagicDNS hijack the node resolver.
    # If it does, systemd-resolved points at 100.100.100.100 (tailnet-only),
    # CoreDNS `forward . /etc/resolv.conf` can no longer resolve public zones,
    # and cert-manager's DNS-01 self-check fails to find the SOA -> tenant app
    # wildcard certs never issue. Mirrors TS_ACCEPT_DNS=false on the console's
    # tailscale sidecar (docker-compose.yaml).
    tailscale up --reset \
      --auth-key="$TAILSCALE_AUTH_KEY" \
      --hostname="$TAILSCALE_HOSTNAME" \
      --accept-dns=false \
      --ssh
    wait_for "tailscale come online" 30 \
      bash -c 'tailscale status --json | jq -e ".Self.Online == true" >/dev/null'
    log "tailscale up: $(tailscale ip -4)"
  fi
  # Auth-key already used; drop from memory so a process listing can't
  # snapshot it. Single-use server-side so re-leak would also be useless.
  TAILSCALE_AUTH_KEY=""

  # MagicDNS suffix is per-tailnet (e.g. "tailXXXX.ts.net" or a vanity name).
  # Tailnet name used in the API path is a separate identifier - can't derive
  # one from the other. Reading it from the live daemon avoids that drift.
  local suffix
  suffix=$(tailscale status --json | jq -er '.MagicDNSSuffix') \
    || die "could not read MagicDNSSuffix from tailscale status"
  TAILSCALE_FQDN="${TAILSCALE_HOSTNAME}.${suffix}"
  log "magicdns fqdn: $TAILSCALE_FQDN"
}

stage_k3s_install() {
  [[ -n "$TAILSCALE_FQDN" ]] || die "stage_k3s_install called before tailscale_up populated TAILSCALE_FQDN"
  local node_tailnet_ip
  node_tailnet_ip=$(tailscale ip -4 2>/dev/null | head -1)
  [[ -n "$node_tailnet_ip" ]] || die "no tailnet IPv4 for node-ip; tailscale must be up before k3s"
  # Re-install an older cluster that lacks EITHER SAN; the K3s installer is
  # idempotent (regenerates the unit + restarts). The FQDN SAN covers
  # stage_handback's rewritten kubeconfig; the tailnet-IP SAN covers agents,
  # which the console points at https://<server tailnet IP>:6443 - a cluster
  # bootstrapped before that SAN existed fails every join on x509 verification.
  local fqdn_san="--tls-san=${TAILSCALE_FQDN}"
  local ip_san="--tls-san=${node_tailnet_ip}"
  local needs_install=1
  if systemctl is-active --quiet k3s \
     && grep -qF -- "$fqdn_san" /etc/systemd/system/k3s.service 2>/dev/null \
     && grep -qF -- "$ip_san" /etc/systemd/system/k3s.service 2>/dev/null; then
    needs_install=0
    log "k3s already running with FQDN + tailnet-IP SANs; skip install"
  fi
  if (( needs_install )); then
    # Node datapath addressing. node-external-ip = the box's real public IP (for
    # the console's Node ExternalIP read -> tenant app-DNS wildcard); empty on
    # NAT'd hosts. node-ip + advertise-address = this node's TAILNET IP: the one
    # address every node in the fleet can reach, since primary NIC IPs collide or
    # aren't routable across NAT'd / cross-VPC hosts (and are identical across
    # Lima VMs). Advertising the apiserver on the tailnet IP keeps in-cluster
    # ClusterIP reach working (Cilium kubeProxyReplacement -> kubernetes.default).
    # Seeded before install = no restart; the self-heal timer only rewrites
    # node-external-ip, preserving node-ip/advertise-address.
    local node_public_ip
    node_public_ip=$(detect_node_public_ip)
    mkdir -p /etc/rancher/k3s
    {
      [[ -n "$node_public_ip" ]] && printf 'node-external-ip: %s\n' "$node_public_ip"
      printf 'advertise-address: %s\n' "$node_tailnet_ip"
      printf 'node-ip: %s\n' "$node_tailnet_ip"
    } > /etc/rancher/k3s/config.yaml
    log "node-ip=advertise-address=${node_tailnet_ip} (tailnet)${node_public_ip:+; node-external-ip=$node_public_ip} seeded"
    # Both SANs: bare hostname covers callers with Tailscale search-domain
    # active; FQDN covers callers without it (incl. the stored kubeconfig).
    local k3s_args=(
      server
      --flannel-backend=none
      --disable-network-policy
      --disable-kube-proxy
      --disable=traefik
      # Both ship as console addons. Leaving K3s's bundled copies on is not
      # merely redundant: the upstream metrics-server chart hardcodes its
      # auth-reader RoleBinding into kube-system while binding
      # subjects[].namespace to .Release.Namespace, so installing the addon
      # rewrites K3s's own RoleBinding to point at the addon's namespace. K3s's
      # bundled pod then loses access to the extension-apiserver-authentication
      # ConfigMap and CrashLoopBackOffs forever, while the addon serves metrics
      # fine - a permanently red pod nobody owns.
      # https://github.com/kubernetes-sigs/metrics-server/blob/metrics-server-helm-chart-3.13.1/charts/metrics-server/templates/rolebinding.yaml
      --disable=metrics-server
      "--node-name=${TAILSCALE_HOSTNAME}"
      "--tls-san=${TAILSCALE_HOSTNAME}"
      "$fqdn_san"
      "$ip_san"
      --write-kubeconfig-mode=0600
    )
    curl -sfL https://get.k3s.io | \
      INSTALL_K3S_VERSION="$K3S_VERSION" \
      INSTALL_K3S_EXEC="${k3s_args[*]}" \
      sh -
  fi
  wait_for "kubeconfig appear" 60 test -r /etc/rancher/k3s/k3s.yaml
  export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
  # Explicit readyz probe; `kubectl version` can exit 0 even when the
  # server is unreachable (only the client half responds).
  wait_for "k3s apiserver" 30 kubectl get --raw /readyz --request-timeout=2s
}

stage_cilium_install() {
  if ! command -v cilium >/dev/null; then
    local cli_version cli_arch tarball
    cli_arch=$(detect_goarch)
    cli_version=$(retry 3 curl -fsSL --max-time "$CURL_MAX_TIME" \
      https://raw.githubusercontent.com/cilium/cilium-cli/main/stable.txt | tr -d '[:space:]')
    [[ -n "$cli_version" ]] || die "cilium-cli stable.txt was empty"
    tarball="cilium-linux-${cli_arch}.tar.gz"
    # -C - resumes a partial file across retries so a slow link converges instead
    # of restarting from zero each attempt; the long budget covers the 66MB body.
    retry 3 curl -fsSL --remote-name-all -C - --max-time "$CURL_DOWNLOAD_MAX_TIME" \
      "https://github.com/cilium/cilium-cli/releases/download/${cli_version}/${tarball}" \
      "https://github.com/cilium/cilium-cli/releases/download/${cli_version}/${tarball}.sha256sum"
    sha256sum --check "${tarball}.sha256sum"
    tar -C /usr/local/bin -xzf "$tarball"
    rm -f "$tarball" "${tarball}.sha256sum"
  fi

  # kube-proxy is disabled via the K3s flag in stage_k3s_install, so
  # kubeProxyReplacement is load-bearing for ClusterIP (east-west) routing.
  # It requires k8sServiceHost/Port set explicitly so every node's agent can dial
  # the apiserver before any service exists. The chart default 127.0.0.1 is right
  # on the server (k3s-server listens on :6443) but breaks every worker (k3s-agent
  # has no local :6443). Pin to the SERVER's TAILNET IP: the primary NIC IP
  # collides / isn't routable across NAT'd or cross-VPC hosts (identical across
  # Lima VMs), whereas the tailnet IP is reachable fleet-wide and is now carried
  # in the apiserver cert SAN (--tls-san in stage_k3s_install). Cilium init dials
  # this IP directly, no MagicDNS dependency.
  # https://docs.cilium.io/en/v1.19/network/kubernetes/kubeproxy-free/
  local k3s_apiserver_ip
  k3s_apiserver_ip=$(tailscale ip -4 2>/dev/null | head -1)
  [[ -n "$k3s_apiserver_ip" ]] || die "no tailnet IPv4 for k8sServiceHost; tailscale must be up"
  # Cilium is CNI-only here: its north-south service datapath (NodePort/HostPort/
  # ExternalIP frontends) drops external SYNs on multi-NIC cloud nodes, so public
  # ingress is Traefik hostNetwork (host :80/:443), not Cilium's Envoy. Disables
  # are explicit so re-runs reconcile a cluster that previously had them on.
  cat > /tmp/cilium-values.yaml <<EOF
k8sServiceHost: "${k3s_apiserver_ip}"
k8sServicePort: 6443
ipam:
  operator:
    clusterPoolIPv4PodCIDRList: "${K3S_POD_CIDR}"
kubeProxyReplacement: true
# Multi-NIC nodes (VPC eth/ens + tailscale0): pin the eBPF datapath to the
# primary-NIC family so tailscale0 stays out of the cluster datapath and the
# pod/tunnel MTU derives from the VPC link (9001) instead of tailscale0 (1280).
# Wildcards match every primary-NIC name (eth0/ens5/enp1s0/eno1) on AWS/Hetzner/
# on-prem. https://docs.cilium.io/en/v1.19/network/kubernetes/kubeproxy-free/#devices
devices: "eth+,ens+,enp+,eno+"
l7Proxy: false
ingressController:
  enabled: false
gatewayAPI:
  enabled: false
# hostNetwork Traefik landing on a node other than the target pod's carries
# Cilium's remote-node identity. App NetworkPolicies allow the pod CIDR via
# ipBlock, but Cilium won't match node identities against CIDR rules unless
# node-CIDR matching is on, so cross-node ingress is "Policy denied" (~50% of
# requests, whichever node the wildcard DNS lands on).
# https://docs.cilium.io/en/v1.19/cmdref/cilium-agent/  (--policy-cidr-match-mode)
policyCIDRMatchMode:
  - nodes
EOF

  # WG transparent encryption is a no-op on a single node (no peers); enable
  # in the multi-node prod module, not in smoke.
  local cilium_cmd=install
  KUBECONFIG=/etc/rancher/k3s/k3s.yaml \
    kubectl -n kube-system get ds cilium >/dev/null 2>&1 && cilium_cmd=upgrade
  KUBECONFIG=/etc/rancher/k3s/k3s.yaml cilium "$cilium_cmd" \
    --version "$CILIUM_VERSION" \
    --helm-values /tmp/cilium-values.yaml
  KUBECONFIG=/etc/rancher/k3s/k3s.yaml cilium status --wait
}

# Direct public ingress: a Traefik hostNetwork DaemonSet binds each node's
# :80/:443 host sockets, which get clean kernel passthrough (Cilium's north-south
# service datapath is unreliable on multi-NIC cloud nodes). cert-manager issues
# per-host TLS via the traefik ingress class. The web entrypoint permanently
# redirects http->https so public-ip apps aren't 404'd on bare :80 (their
# synthesized Ingress carries router.tls, so :80 has no router without this).
# allowACMEByPass keeps /.well-known/acme-challenge/ off the redirect, so an
# HTTP-01 challenge on :80 still resolves (we default to DNS-01, but this stays
# correct if a single-node cluster ever falls back to http). Tunnel-mode apps
# are unaffected: cloudflared only dials the :443 origin, never :80.
stage_traefik_install() {
  export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
  ensure_helm
  retry 3 helm repo add traefik "$TRAEFIK_HELM_REPO"
  retry 3 helm repo update traefik

  # hostNetwork: container ports are the host's, so web/websecure bind 80/443
  # directly. ClusterIP service (no LoadBalancer) avoids a klipper/Cilium
  # north-south frontend. DaemonSet so every node serves ingress on its own
  # public IP. Validated against chart 41.0.0.
  helm upgrade --install traefik traefik/traefik \
    --version "$TRAEFIK_CHART_VERSION" \
    --namespace traefik --create-namespace \
    --wait --timeout 5m \
    -f - <<EOF
deployment:
  kind: DaemonSet
  dnsPolicy: ClusterFirstWithHostNet
hostNetwork: true
# hostNetwork can't surge a second pod onto a node already holding host :80,
# so the rollout must take the old pod down first (chart rejects maxSurge>0 here).
updateStrategy:
  type: RollingUpdate
  rollingUpdate:
    maxUnavailable: 1
    maxSurge: 0
service:
  spec:
    type: ClusterIP
ports:
  web:
    port: 80
    exposedPort: 80
    allowACMEByPass: true
    http:
      redirections:
        entryPoint:
          to: websecure
          scheme: https
          permanent: true
  websecure:
    port: 443
    exposedPort: 443
# Bind :80/:443 directly: uid 0 so NET_BIND_SERVICE is effective (the chart's
# non-root default + allowPrivilegeEscalation:false neuters the binary file-cap,
# failing with "bind: permission denied"). Contained root: only NET_BIND_SERVICE,
# readonly rootfs, seccomp default, no privilege escalation.
podSecurityContext:
  runAsNonRoot: false
  runAsUser: 0
  runAsGroup: 0
  seccompProfile:
    type: RuntimeDefault
securityContext:
  runAsNonRoot: false
  runAsUser: 0
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities:
    add:
      - NET_BIND_SERVICE
    drop:
      - ALL
ingressClass:
  enabled: true
  isDefaultClass: true
  name: traefik
resources:
  requests:
    cpu: 100m
    memory: 128Mi
EOF
  kubectl get ingressclass traefik >/dev/null \
    || die "ingressclass traefik missing after traefik install"
  log "traefik installed (hostNetwork DaemonSet on :80/:443, ingressclass=traefik)"
}

# Core, not an addon: the operator's API server proxy is how the console reaches
# this cluster's apiserver (auth mode + tailnet identity, no stored token). Runs
# before handback so the proxy is up when the console stores its reach config.
stage_tailscale_operator() {
  [[ -n "$OPERATOR_HOSTNAME" && -n "$OPERATOR_OAUTH_CLIENT_ID" && -n "$OPERATOR_OAUTH_CLIENT_SECRET" ]] \
    || die "stage_tailscale_operator called before fetch_credentials"
  export KUBECONFIG=/etc/rancher/k3s/k3s.yaml

  ensure_helm
  retry 3 helm repo add tailscale "$TAILSCALE_HELM_REPO"
  retry 3 helm repo update tailscale

  # mode + allowImpersonation MUST be quoted strings: the chart's `eq` compares
  # against "true" and a YAML boolean throws "incompatible types for comparison"
  # (tailscale/tailscale#17158). oauth.* go via stdin (-f -) so the client
  # secret never lands in argv or a temp file. operatorConfig.hostname makes the
  # proxy device's MagicDNS name match what the console derived and reaches.
  # Do NOT add --debug here: it dumps the rendered values (incl. clientSecret)
  # to stdout, which `tee`s into $LOG_FILE and the console progress tail.
  helm upgrade --install tailscale-operator tailscale/tailscale-operator \
    --version "$TAILSCALE_OPERATOR_VERSION" \
    --namespace tailscale --create-namespace \
    --wait --timeout 5m \
    -f - <<EOF
oauth:
  clientId: "${OPERATOR_OAUTH_CLIENT_ID}"
  clientSecret: "${OPERATOR_OAUTH_CLIENT_SECRET}"
apiServerProxyConfig:
  mode: "true"
  allowImpersonation: "true"
operatorConfig:
  hostname: "${OPERATOR_HOSTNAME}"
EOF
  log "tailscale operator installed (proxy hostname=$OPERATOR_HOSTNAME)"
}

# Keep --node-external-ip tracking the box's real public IP across reboots. On
# cloud VMs with ephemeral public IPs (EC2 stop/start), the IP baked at install
# goes stale; a boot-time + periodic oneshot re-detects it and, only on change,
# rewrites the K3s config and restarts K3s so the node re-advertises. The
# console informer sees the new ExternalIP and re-points app DNS. Portable
# alternative to a cloud-specific Elastic/Floating IP; layer an EIP on top for
# zero-window stability when the provider supports it.
stage_node_ip_selfheal() {
  cat > /usr/local/bin/stackberth-node-external-ip <<'SELFHEAL'
#!/usr/bin/env bash
set -euo pipefail
CONFIG=/etc/rancher/k3s/config.yaml
detect() {
  local ip token
  token=$(curl -fsS --max-time 3 -X PUT \
    -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' \
    http://169.254.169.254/latest/api/token 2>/dev/null || true)
  if [[ -n "$token" ]]; then
    ip=$(curl -fsS --max-time 3 -H "X-aws-ec2-metadata-token: $token" \
      http://169.254.169.254/latest/meta-data/public-ipv4 2>/dev/null || true)
    [[ "$ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]] && { printf '%s' "$ip"; return 0; }
  fi
  ip=$(curl -fsS --max-time 3 \
    http://169.254.169.254/latest/meta-data/public-ipv4 2>/dev/null || true)
  [[ "$ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]] && printf '%s' "$ip"
  return 0
}
ip="$(detect)"
[[ -n "$ip" ]] || exit 0
# CONFIG is the sole record of the last-applied value (only ever written
# together with a K3s restart), so equality here means K3s already advertises
# it. No metadata / no change => no restart.
current=""
# Guard the read: a fresh existing cluster has no config.yaml yet, and sed's
# non-zero exit would trip set -o pipefail and kill this before we write it.
[[ -f "$CONFIG" ]] && current="$(sed -n 's/^node-external-ip:[[:space:]]*//p' "$CONFIG" | head -1)"
[[ "$ip" == "$current" ]] && exit 0
tmp="$(mktemp)"
[[ -f "$CONFIG" ]] && grep -v '^node-external-ip:' "$CONFIG" > "$tmp" || true
printf 'node-external-ip: %s\n' "$ip" >> "$tmp"
# Agents don't create /etc/rancher/k3s themselves (only the server does), so
# ensure the dir exists before writing config on a worker.
mkdir -p "$(dirname "$CONFIG")"
install -m 0600 "$tmp" "$CONFIG"
rm -f "$tmp"
if systemctl is-enabled --quiet k3s-agent 2>/dev/null; then
  systemctl restart k3s-agent
else
  systemctl restart k3s
fi
logger -t stackberth-node-external-ip "node-external-ip -> ${ip} (was ${current:-unset})"
SELFHEAL
  chmod 0755 /usr/local/bin/stackberth-node-external-ip

  cat > /etc/systemd/system/stackberth-node-external-ip.service <<'UNIT'
[Unit]
Description=Reconcile K3s node-external-ip to the node's current public IP
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/bin/stackberth-node-external-ip
UNIT

  cat > /etc/systemd/system/stackberth-node-external-ip.timer <<'UNIT'
[Unit]
Description=Periodically reconcile K3s node-external-ip
[Timer]
OnBootSec=30s
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
UNIT

  systemctl daemon-reload
  systemctl enable --now stackberth-node-external-ip.timer
  # Apply once now: a no-op on a fresh install (config already seeded), but on
  # an existing cluster being upgraded it sets node-external-ip + restarts K3s
  # here (before handback) rather than waiting for the first timer tick.
  systemctl start stackberth-node-external-ip.service || true
  log "node-external-ip self-heal timer installed"
}

stage_device_auth() {
  local code_resp http_code body user_code interval verification_uri
  code_resp=$(http_post /api/auth/device/code \
    "$(jq -nc --arg cid "$CLIENT_ID" '{client_id:$cid}')")
  http_code=${code_resp##*$'\n'}
  body=${code_resp%$'\n'*}
  [[ "$http_code" == "200" ]] || die "device/code returned $http_code: $body"
  # jq -er exits non-zero on null/missing so set -e catches a malformed
  # response (literal "null" in $user_code would silently confuse the operator).
  DEVICE_CODE=$(jq -er '.device_code' <<<"$body") || die "device/code response missing device_code"
  user_code=$(jq -er '.user_code' <<<"$body") || die "device/code response missing user_code"
  interval=$(jq -r '.interval // 5' <<<"$body")
  # Better Auth builds verification_uri from BETTER_AUTH_URL (the api's
  # internal listen URL): unreachable from the box. Go straight to the admin
  # confirmation page; the middleware bounces unauthenticated visits to
  # /sign-in and back.
  verification_uri="${STACKBERTH_CONSOLE_API_BASE_URL%/}/admin/device-auth/${user_code}"

  # Bind the user_code to this box's host_cluster so the admin approval is
  # one-click (no cluster picker on the console side).
  local bind_resp bind_code bind_body
  bind_resp=$(http_post /api/cluster-bootstrap/bind-intent \
    "$(jq -nc --arg uc "$user_code" --arg hcid "$STACKBERTH_HOST_CLUSTER_ID" \
      --argjson pf "$PREFLIGHT_CHECKS" \
      '{userCode:$uc, hostClusterId:$hcid, role:"server", preflightSummary:$pf}')")
  bind_code=${bind_resp##*$'\n'}
  bind_body=${bind_resp%$'\n'*}
  [[ "$bind_code" == "200" ]] || die "bind-intent returned $bind_code: $bind_body"

  printf '\n========================================================================\n'
  printf '  USER CODE:  %s\n' "$user_code"
  printf '  APPROVE AT: %s\n' "$(hyperlink "$verification_uri")"
  printf '  One click - the cluster is already bound.\n'
  print_url_qr "$verification_uri"
  printf '========================================================================\n\n'
  maybe_open_local_browser "$verification_uri"

  local token_body resp err
  token_body=$(jq -nc \
    --arg gt "$DEVICE_GRANT" --arg dc "$DEVICE_CODE" --arg cid "$CLIENT_ID" \
    '{grant_type:$gt, device_code:$dc, client_id:$cid}')

  while true; do
    sleep "$interval"
    resp=$(http_post /api/auth/device/token "$token_body")
    http_code=${resp##*$'\n'}
    body=${resp%$'\n'*}
    case "$http_code" in
      200)
        ACCESS_TOKEN=$(jq -er '.access_token' <<<"$body") \
          || die "token response missing access_token"
        log "device-auth approved"
        return 0
        ;;
      400)
        err=$(jq -r '.error // "unknown"' <<<"$body" 2>/dev/null || echo "unparseable")
        case "$err" in
          authorization_pending) ;;
          slow_down) interval=$(( interval + 5 )); log "slow_down -> interval=${interval}s" ;;
          expired_token) die "device code expired before approval; rerun install.sh" ;;
          access_denied) die "operator denied the device code" ;;
          invalid_grant) die "device-token rejected: $(jq -r '.error_description // ""' <<<"$body")" ;;
          *) die "device-token failed: $err ($body)" ;;
        esac
        ;;
      000)
        log "device/token transient (curl timeout/network); retrying"
        ;;
      *)
        die "device/token returned $http_code: $body"
        ;;
    esac
  done
}

stage_fetch_credentials() {
  [[ -n "$ACCESS_TOKEN" && -n "$DEVICE_CODE" ]] || die "stage_fetch_credentials called before device_auth"
  local body resp http_code resp_body
  body=$(jq -nc --arg dc "$DEVICE_CODE" '{deviceCode:$dc}')
  resp=$(http_post /api/cluster-bootstrap/issue "$body" "$ACCESS_TOKEN")
  http_code=${resp##*$'\n'}
  resp_body=${resp%$'\n'*}
  # Body on 200 carries the auth-key + kubeconfig; never log it. Non-200
  # bodies are error JSON, safe to surface.
  [[ "$http_code" == "200" ]] || die "credentials returned http $http_code: $resp_body"
  TAILSCALE_AUTH_KEY=$(jq -er '.tailscaleAuthKey' <<<"$resp_body") \
    || die "credentials response missing tailscaleAuthKey"
  TAILSCALE_HOSTNAME=$(jq -er '.tailscaleHostname' <<<"$resp_body") \
    || die "credentials response missing tailscaleHostname"
  OPERATOR_HOSTNAME=$(jq -er '.operatorHostname' <<<"$resp_body") \
    || die "credentials response missing operatorHostname"
  APISERVER_REACH_MODE=$(jq -er '.apiserverReachMode' <<<"$resp_body") \
    || die "credentials response missing apiserverReachMode"
  # Exactly one credential pair is populated, per mode. Demanding the other
  # would fail a correctly-provisioned cluster, so each is required only in
  # the mode that consumes it.
  if [[ "$APISERVER_REACH_MODE" == "cf-tunnel-access" ]]; then
    CLOUDFLARED_TUNNEL_TOKEN=$(jq -er '.cloudflaredTunnelToken' <<<"$resp_body") \
      || die "credentials response missing cloudflaredTunnelToken for cf-tunnel-access"
  else
    OPERATOR_OAUTH_CLIENT_ID=$(jq -er '.operatorOauthClientId' <<<"$resp_body") \
      || die "credentials response missing operatorOauthClientId"
    OPERATOR_OAUTH_CLIENT_SECRET=$(jq -er '.operatorOauthClientSecret' <<<"$resp_body") \
      || die "credentials response missing operatorOauthClientSecret"
  fi
  log "credentials fetched (hostname=$TAILSCALE_HOSTNAME, apiserver reach=$APISERVER_REACH_MODE)"
}

# cf-tunnel-access only. The console cannot apply this itself: until cloudflared
# dials out there is no route from the console to this apiserver, so the box
# brings up the connector from the token handed back at /issue. Applied
# server-side under the console's own field manager so the console's later
# reconcile of the same objects keeps ownership instead of fighting this apply.
stage_cloudflared_install() {
  [[ -n "$CLOUDFLARED_TUNNEL_TOKEN" ]] \
    || die "stage_cloudflared_install called without a connector token"
  export KUBECONFIG=/etc/rancher/k3s/k3s.yaml

  kubectl apply --server-side --force-conflicts \
    --field-manager=stackberth-console-tunnel -f - <<YAML
apiVersion: v1
kind: Namespace
metadata:
  name: ${CLOUDFLARED_NAMESPACE}
YAML

  # Token via stdin so it never lands in argv or a temp file.
  kubectl create secret generic cloudflared-token \
    -n "$CLOUDFLARED_NAMESPACE" \
    --from-literal=token="$CLOUDFLARED_TUNNEL_TOKEN" \
    --dry-run=client -o yaml \
    | kubectl apply --server-side --force-conflicts \
        --field-manager=stackberth-console-tunnel -f -

  kubectl apply --server-side --force-conflicts \
    --field-manager=stackberth-console-tunnel -f - <<YAML
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cloudflared
  namespace: ${CLOUDFLARED_NAMESPACE}
  labels:
    app.kubernetes.io/name: cloudflared
    app.kubernetes.io/part-of: stackberth-console
    app.kubernetes.io/component: tunnel-connector
spec:
  replicas: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: cloudflared
  template:
    metadata:
      labels:
        app.kubernetes.io/name: cloudflared
        app.kubernetes.io/part-of: stackberth-console
        app.kubernetes.io/component: tunnel-connector
    spec:
      containers:
        - name: cloudflared
          image: ${CLOUDFLARED_IMAGE}
          args: ["tunnel", "--no-autoupdate", "--metrics", "0.0.0.0:2000", "run"]
          env:
            - name: TUNNEL_TOKEN
              valueFrom:
                secretKeyRef:
                  name: cloudflared-token
                  key: token
          livenessProbe:
            httpGet:
              path: /ready
              port: 2000
            initialDelaySeconds: 10
            periodSeconds: 10
          resources:
            requests:
              cpu: 50m
              memory: 64Mi
            limits:
              memory: 256Mi
YAML

  kubectl -n "$CLOUDFLARED_NAMESPACE" rollout status deploy/cloudflared --timeout=180s \
    || die "cloudflared connector did not become ready"
  log "cloudflared connector ready"
}

stage_handback() {
  [[ -n "$ACCESS_TOKEN" && -n "$DEVICE_CODE" && -n "$TAILSCALE_FQDN" ]] \
    || die "stage_handback called before device_auth/fetch_credentials/tailscale_up"

  export KUBECONFIG=/etc/rancher/k3s/k3s.yaml

  # Hand back a bearer-token kubeconfig, not the K3s admin cert kubeconfig.
  # Bun's node-fetch shim silently drops https.Agent client certs (Bun
  # issues #10642, #23985), so the console cannot reliably reach the
  # apiserver with the cert+key kubeconfig. SA tokens are header auth,
  # no TLS handshake creds, Bun-clean.
  kubectl get serviceaccount -n kube-system stackberth-console >/dev/null 2>&1 \
    || kubectl create serviceaccount -n kube-system stackberth-console
  kubectl get clusterrolebinding stackberth-console >/dev/null 2>&1 \
    || kubectl create clusterrolebinding stackberth-console \
         --clusterrole=cluster-admin \
         --serviceaccount=kube-system:stackberth-console

  # K8s 1.24+ stopped auto-issuing SA token Secrets. Manually-created
  # Secrets of type service-account-token still get a long-lived token
  # populated by the token controller.
  kubectl apply -f - <<'EOF' >/dev/null
apiVersion: v1
kind: Secret
metadata:
  name: stackberth-console-token
  namespace: kube-system
  annotations:
    kubernetes.io/service-account.name: stackberth-console
type: kubernetes.io/service-account-token
EOF

  local sa_token=""
  for _ in $(seq 1 30); do
    sa_token=$(kubectl -n kube-system get secret stackberth-console-token \
                 -o jsonpath='{.data.token}' 2>/dev/null | base64 -d || true)
    [[ -n "$sa_token" ]] && break
    sleep 1
  done
  [[ -n "$sa_token" ]] || die "stackberth-console-token never populated by the token controller"

  # K3s apiserver TLS CA. FQDN is in the cert SAN list (stage_k3s_install)
  # so the console can verify the cert when it reaches us via Tailscale.
  local ca_b64
  ca_b64=$(base64 -w0 < /var/lib/rancher/k3s/server/tls/server-ca.crt)
  [[ -n "$ca_b64" ]] || die "k3s server-ca.crt empty at /var/lib/rancher/k3s/server/tls/server-ca.crt"

  local kubeconfig
  kubeconfig=$(cat <<EOF
apiVersion: v1
kind: Config
clusters:
- name: stackberth
  cluster:
    server: https://${TAILSCALE_FQDN}:6443
    certificate-authority-data: ${ca_b64}
users:
- name: stackberth-console
  user:
    token: ${sa_token}
contexts:
- name: stackberth
  context:
    cluster: stackberth
    user: stackberth-console
current-context: stackberth
EOF
)

  # K3s server node-token: agents need it to join via /issue-join later.
  # Console encrypts + persists alongside the kubeconfig.
  local k3s_token
  k3s_token=$(tr -d '[:space:]' < /var/lib/rancher/k3s/server/node-token)
  [[ -n "$k3s_token" ]] || die "k3s node-token is empty at /var/lib/rancher/k3s/server/node-token"

  local body resp http_code resp_body state
  body=$(jq -nc --arg dc "$DEVICE_CODE" --arg kc "$kubeconfig" --arg tk "$k3s_token" \
    '{deviceCode:$dc, kubeconfigYaml:$kc, k3sJoinToken:$tk}')
  resp=$(http_post /api/cluster-bootstrap/handback "$body" "$ACCESS_TOKEN")
  http_code=${resp##*$'\n'}
  resp_body=${resp%$'\n'*}
  # The 200 path's $body + $resp_body contain the kubeconfig; never log.
  # Non-200 responses are error JSON, safe to surface.
  [[ "$http_code" == "200" ]] || die "handback returned http $http_code: $resp_body"
  state=$(jq -er '.bootstrapState' <<<"$resp_body") \
    || die "handback response missing bootstrapState"
  [[ "$state" == "active" ]] || die "handback state=$state (expected active)"
  HOST_CLUSTER_SLUG=$(jq -er '.hostClusterSlug' <<<"$resp_body") \
    || die "handback response missing hostClusterSlug"
  log "handback ok: $HOST_CLUSTER_SLUG -> active"
}

stage_done() {
  printf '\n========================================================================\n'
  printf '  cluster registered: %s\n' "$HOST_CLUSTER_SLUG"
  printf '========================================================================\n'
  report_progress "done" end "cluster registered: $HOST_CLUSTER_SLUG" "" || true
}

main() {
  # Mirror everything to the local transcript from here on. Process
  # substitution keeps stage functions running in this shell, so their global
  # assignments (ACCESS_TOKEN, TAILSCALE_FQDN, ...) survive. The trap points
  # the operator at the full log on any exit path.
  exec > >(tee -a "$LOG_FILE") 2>&1
  trap on_exit EXIT

  require_env
  run_stage preflight         stage_preflight
  run_stage device_auth       stage_device_auth
  run_stage fetch_credentials stage_fetch_credentials
  run_stage tailscale_up      stage_tailscale_up
  run_stage k3s_install       stage_k3s_install
  run_stage cilium_install    stage_cilium_install
  run_stage traefik_install   stage_traefik_install
  # The Tailscale operator exists only to serve the API-server proxy, so it is
  # installed only when that is the reach path. cf-tunnel-access brings up
  # cloudflared instead. tailscale_up ran in both modes either way - the node
  # mesh (worker->server join) rides the tailnet regardless of reach mode.
  if [[ "$APISERVER_REACH_MODE" == "cf-tunnel-access" ]]; then
    run_stage cloudflared_install stage_cloudflared_install
  else
    run_stage tailscale_operator stage_tailscale_operator
  fi
  run_stage node_ip_selfheal  stage_node_ip_selfheal
  run_stage handback          stage_handback
  # Handback succeeded: the console flipped the cluster to 'active'. Clear the
  # stage so a non-zero exit in stage_done (or a dropped SSH session) cannot make
  # the EXIT trap report a spurious 'handback error' against an already-active row.
  CURRENT_STAGE=""
  stage_done
}

main "$@"
