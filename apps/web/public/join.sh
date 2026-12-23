#!/usr/bin/env bash
# stackberth-join.sh - join a fresh box as an agent (K3s worker) to an existing
# Stackberth cluster. Mirror of install.sh, but for the "+1 node" flow.
#
# Operators do NOT run this URL directly. The console's per-host join route
# (/j/<id>) prepends a preamble that exports STACKBERTH_CONSOLE_API_BASE_URL +
# STACKBERTH_HOST_CLUSTER_ID, then concatenates this script body. Operator runs:
#   curl -fsSL https://example.com/j/<host-id> | sudo bash
#
# After device-auth approval (admin clicks Approve on the console UI), this
# script calls /api/cluster-bootstrap/issue-join which returns a fresh
# Tailscale auth-key, the K3s server URL, and the K3s join token. The box
# runs `k3s agent` against the server's tailnet hostname.
#
# Env contract (set by the /j/<id> preamble):
#   STACKBERTH_CONSOLE_API_BASE_URL   e.g. https://example.com
#   STACKBERTH_HOST_CLUSTER_ID        cuid2 of the host_cluster to join
#   STACKBERTH_AGENT_HOSTNAME         optional override for the tailnet hostname
#                                  (defaults to `hostname -s` lowercased)
#
# Pinned versions:
#   K3s    v1.34.7+k3s1
#
# Idempotent for re-runs: each stage no-ops if its target already exists.

set -euo pipefail
shopt -s inherit_errexit

K3S_VERSION="v1.34.7+k3s1"
DEVICE_GRANT="urn:ietf:params:oauth:grant-type:device_code"
CLIENT_ID="stackberth-init-sh"
LOG_PREFIX="[stackberth-join]"
CURL_MAX_TIME=15
# Anchored, so only a bare IPv4 or bracketed-IPv6 literal plus a port passes
# (bash =~ has no REG_NEWLINE, so $ really is end-of-string).
K3S_URL_PATTERN='^https://([0-9]{1,3}(\.[0-9]{1,3}){3}|\[[0-9a-fA-F:.]+\]):[0-9]{1,5}$'
# Full local transcript. The console only receives per-stage summaries + the
# failure tail; an operator who SSHes in reads everything here. set -x is
# deliberately NOT enabled, so curl --data bodies (auth-key, join token) never
# land in this file.
LOG_FILE="/var/log/stackberth-join.log"

DEVICE_CODE=""
ACCESS_TOKEN=""
HOST_CLUSTER_SLUG=""
# Stage the script is currently in + whether its failure was already reported,
# so the EXIT trap can report a catch-all failure (e.g. from `die`) exactly once.
CURRENT_STAGE=""
STAGE_ERROR_REPORTED=0
TAILSCALE_AUTH_KEY=""
TAILSCALE_HOSTNAME=""
AGENT_HOSTNAME=""
K3S_URL=""
K3S_TOKEN=""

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
    [[ -n "${!v:-}" ]] || die "missing env $v (curl /j/<host-id> bakes these in - hitting the wrong URL?)"
  done
}

resolve_agent_hostname() {
  AGENT_HOSTNAME="${STACKBERTH_AGENT_HOSTNAME:-$(hostname -s)}"
  AGENT_HOSTNAME=$(echo "$AGENT_HOSTNAME" | tr '[:upper:]' '[:lower:]')
  [[ -n "$AGENT_HOSTNAME" ]] \
    || die "hostname is empty; set STACKBERTH_AGENT_HOSTNAME or run 'hostnamectl set-hostname <name>'"
  # Schema requires RFC 1123 DNS label; fail loud here rather than at /issue-join.
  [[ "$AGENT_HOSTNAME" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]] \
    || die "hostname '$AGENT_HOSTNAME' is not a valid RFC 1123 DNS label; set STACKBERTH_AGENT_HOSTNAME"
}

# Compose the console error message: exit code + tail of the local transcript
# so the failing command's own output shows up in the console stepper, not
# just "stage exit N". Bounded under the progress schema's 2048-char cap.
# The log captures stderr too, and this tail is POSTed to the console where an
# operator reads it, so it is scrubbed on the way out. Nothing prints a
# credential today; this is what keeps that true when someone adds a command
# that echoes its own arguments while the auth key or join token is live.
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

# EXIT trap: always point the operator at the full log, and on ANY non-zero exit
# (including `die`, which bypasses run_stage's per-stage error report) fire one
# catch-all error event for the current stage so the console marks the join
# failed instead of leaving the card running forever. Skipped if run_stage
# already reported, or before device_auth sets the bearer (report_progress
# no-ops without it).
on_exit() {
  local rc=$?
  printf '%s full log: %s\n' "$LOG_PREFIX" "$LOG_FILE" >&2
  if (( rc == 0 )); then return 0; fi
  if (( STAGE_ERROR_REPORTED == 1 )); then return 0; fi
  if [[ -z "$CURRENT_STAGE" ]]; then return 0; fi
  report_progress "$CURRENT_STAGE" error \
    "$(stage_failure_message "$CURRENT_STAGE" "$rc")" "" || true
}

# Fire-and-forget POST; no-op until bearer is available (preflight + device_auth
# happen first). Never blocks; own timeout.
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

wait_for() {
  local desc="$1" max="$2"; shift 2
  local tries=0
  until "$@" >/dev/null 2>&1; do
    (( tries++ < max )) || die "$desc did not succeed in ${max}s"
    sleep 1
  done
}

# Echoes "<body>\n<http_code>". Single request per call.
http_post() {
  local path="$1" body="$2" bearer="${3:-}"
  local args=( -sS -o - -w '\n%{http_code}' --max-time "$CURL_MAX_TIME"
               -X POST -H 'content-type: application/json'
               -A 'stackberth-join/1.0 (+https://github.com/anbturki/stackberth)'
               --data "$body" )
  [[ -n "$bearer" ]] && args+=( -H "authorization: Bearer $bearer" )
  curl "${args[@]}" "${STACKBERTH_CONSOLE_API_BASE_URL}${path}"
}

# Discover this node's current public IPv4 from cloud metadata so K3s advertises
# it (--node-external-ip). A worker serves the Traefik hostNetwork DaemonSet on
# its own public IP, so the tenant app-DNS wildcard round-robins to it too - it
# must advertise like the server. AWS IMDSv2 first, then the EC2-compatible
# tokenless path. Echoes the IP or nothing. Never fatal. Mirror of install.sh.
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

# Sole writer of node-external-ip in the K3s config; preserves other keys.
write_node_external_ip_config() {
  local ip="$1" f=/etc/rancher/k3s/config.yaml tmp
  mkdir -p /etc/rancher/k3s
  tmp=$(mktemp)
  [[ -f "$f" ]] && grep -v '^node-external-ip:' "$f" > "$tmp" || true
  printf 'node-external-ip: %s\n' "$ip" >> "$tmp"
  install -m 0600 "$tmp" "$f"
  rm -f "$tmp"
}

stage_preflight() {
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq curl jq ca-certificates apt-transport-https gnupg
  if ! tailscale version >/dev/null 2>&1 || ! systemctl is-enabled --quiet tailscaled 2>/dev/null; then
    curl -fsSL https://tailscale.com/install.sh | sh
  fi
  preflight_diag
}

# Same diagnostics as install.sh; the agent has all the same network +
# kernel requirements as the server. Results stream to stdout AND
# accumulate in PREFLIGHT_CHECKS for the admin approval page. Never
# auto-modifies firewall (cloud SG is the gating layer).
PREFLIGHT_CHECKS='[]'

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

  kmaj=${kernel%%.*}
  kmin=${kernel#*.}; kmin=${kmin%%.*}
  if (( kmaj < 5 || (kmaj == 5 && kmin < 10) )); then
    preflight_record "kernel >= 5.10" warn "got $kernel; eBPF features may degrade"
  fi
  if (( ram_mb < 1800 )); then
    preflight_record "ram >= 2 GB" warn "${ram_mb} MB; K3s+Cilium may OOM under load"
  fi

  if systemctl is-active --quiet ufw 2>/dev/null; then
    preflight_record "host firewall" warn "ufw is active; verify intra-cluster ports are allowed"
  elif systemctl is-active --quiet firewalld 2>/dev/null; then
    preflight_record "host firewall" warn "firewalld is active; verify intra-cluster ports are allowed"
  else
    preflight_record "host firewall" ok "inactive"
  fi

  local probe
  for probe in https://get.k3s.io https://login.tailscale.com; do
    if curl -fsS -o /dev/null --max-time 5 "$probe"; then
      preflight_record "outbound ${probe}" ok ""
    else
      preflight_record "outbound ${probe}" fail "blocked by DNS/firewall/egress"
      die "outbound probe failed: $probe (DNS/firewall/egress block?)"
    fi
  done
}

stage_device_auth() {
  local code_resp http_code body user_code interval verification_uri
  code_resp=$(http_post /api/auth/device/code \
    "$(jq -nc --arg cid "$CLIENT_ID" '{client_id:$cid}')")
  http_code=${code_resp##*$'\n'}
  body=${code_resp%$'\n'*}
  [[ "$http_code" == "200" ]] || die "device/code returned $http_code: $body"
  DEVICE_CODE=$(jq -er '.device_code' <<<"$body") || die "device/code response missing device_code"
  user_code=$(jq -er '.user_code' <<<"$body") || die "device/code response missing user_code"
  interval=$(jq -r '.interval // 5' <<<"$body")
  verification_uri="${STACKBERTH_CONSOLE_API_BASE_URL%/}/admin/device-auth/${user_code}"

  # Bind the user_code to this cluster as ROLE=AGENT so the admin approve
  # page shows "Approve agent join" instead of "Approve cluster bootstrap".
  local bind_resp bind_code bind_body
  bind_resp=$(http_post /api/cluster-bootstrap/bind-intent \
    "$(jq -nc --arg uc "$user_code" --arg hcid "$STACKBERTH_HOST_CLUSTER_ID" \
      --argjson pf "$PREFLIGHT_CHECKS" \
      '{userCode:$uc, hostClusterId:$hcid, role:"agent", preflightSummary:$pf}')")
  bind_code=${bind_resp##*$'\n'}
  bind_body=${bind_resp%$'\n'*}
  [[ "$bind_code" == "200" ]] || die "bind-intent returned $bind_code: $bind_body"

  printf '\n========================================================================\n'
  printf '  USER CODE:  %s\n' "$user_code"
  printf '  APPROVE AT: %s\n' "$(hyperlink "$verification_uri")"
  printf '  Joining as AGENT under hostname: %s\n' "$AGENT_HOSTNAME"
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
          expired_token) die "device code expired before approval; rerun join.sh" ;;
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

stage_fetch_join_credentials() {
  [[ -n "$ACCESS_TOKEN" && -n "$DEVICE_CODE" && -n "$AGENT_HOSTNAME" ]] \
    || die "stage_fetch_join_credentials called before device_auth/hostname-resolve"
  local body resp http_code resp_body
  body=$(jq -nc --arg dc "$DEVICE_CODE" --arg hn "$AGENT_HOSTNAME" \
    '{deviceCode:$dc, hostname:$hn}')
  resp=$(http_post /api/cluster-bootstrap/issue-join "$body" "$ACCESS_TOKEN")
  http_code=${resp##*$'\n'}
  resp_body=${resp%$'\n'*}
  # 200 body carries auth-key + K3s token; never log. Non-200 is error JSON, safe.
  [[ "$http_code" == "200" ]] || die "issue-join returned http $http_code: $resp_body"
  TAILSCALE_AUTH_KEY=$(jq -er '.tailscaleAuthKey' <<<"$resp_body") \
    || die "issue-join response missing tailscaleAuthKey"
  TAILSCALE_HOSTNAME=$(jq -er '.tailscaleHostname' <<<"$resp_body") \
    || die "issue-join response missing tailscaleHostname"
  K3S_URL=$(jq -er '.k3sUrl' <<<"$resp_body") \
    || die "issue-join response missing k3sUrl"
  # The console derives this from a Node's self-reported status.addresses, and
  # every line of a systemd EnvironmentFile becomes an env var of a root
  # service - an embedded quote + newline would inject e.g. LD_PRELOAD into
  # k3s-agent. Anchored match (bash =~ has no REG_NEWLINE, so `$` is
  # end-of-string) so only a bare IPv4 / bracketed-IPv6 literal + port passes.
  [[ "$K3S_URL" =~ $K3S_URL_PATTERN ]] \
    || die "issue-join returned an unusable k3sUrl; expected https://<ip>:<port>"
  K3S_TOKEN=$(jq -er '.k3sJoinToken' <<<"$resp_body") \
    || die "issue-join response missing k3sJoinToken"
  HOST_CLUSTER_SLUG=$(jq -er '.hostClusterSlug' <<<"$resp_body") \
    || die "issue-join response missing hostClusterSlug"
  log "join credentials fetched (server=$TAILSCALE_HOSTNAME)"
}

stage_tailscale_up() {
  [[ -n "$TAILSCALE_AUTH_KEY" && -n "$AGENT_HOSTNAME" ]] \
    || die "stage_tailscale_up called before fetch_join_credentials"
  local ts_status backend_state self_hostname
  ts_status=$(tailscale status --json 2>/dev/null) || ts_status="{}"
  backend_state=$(jq -er '.BackendState // empty' <<<"$ts_status" 2>/dev/null) || backend_state=""
  self_hostname=$(jq -er '.Self.HostName // empty' <<<"$ts_status" 2>/dev/null) || self_hostname=""
  if [[ "$backend_state" == "Running" && "$self_hostname" != "$AGENT_HOSTNAME" ]]; then
    # See install.sh stage_tailscale_up for the full rationale: a foreign or
    # stale tailnet login must never be treated as "already joined".
    log "tailscale already up as '$self_hostname', not this node ('$AGENT_HOSTNAME'); logging out of the stale identity before rejoining"
    tailscale logout || true
    backend_state=""
  fi
  if [[ "$backend_state" == "Running" ]]; then
    log "tailscale already up: $(tailscale ip -4)"
  else
    # No --advertise-tags: auth-key is pre-tagged server-side with the cluster
    # tag. --reset clears any remembered flags from a prior run.
    # --accept-dns=false: keep the node resolver public-capable so CoreDNS +
    # cert-manager DNS-01 keep working (see install.sh for the full rationale).
    tailscale up --reset \
      --auth-key="$TAILSCALE_AUTH_KEY" \
      --hostname="$AGENT_HOSTNAME" \
      --accept-dns=false \
      --ssh
    wait_for "tailscale come online" 30 \
      bash -c 'tailscale status --json | jq -e ".Self.Online == true" >/dev/null'
    log "tailscale up: $(tailscale ip -4)"
  fi
  TAILSCALE_AUTH_KEY=""
}

# The console re-derives the server address on every /issue-join, so a box
# installed against a stale one has to converge on re-run instead of silently
# keeping the old value. Rewriting the env file in place is the cheap repair:
# it skips re-downloading the k3s release, and it recovers a unit stuck in
# `activating` because the address it was installed against never answers.
# k3s stores K3S_URL shell-quoted in a 0600 EnvironmentFile that also holds
# K3S_TOKEN: https://get.k3s.io (create_env_file / FILE_K3S_ENV).
reconcile_agent_server_url() {
  local env_file=/etc/systemd/system/k3s-agent.service.env
  if [[ ! -f "$env_file" ]]; then
    return 0
  fi
  local current tmp rc=0
  # tail: systemd's effective value is the LAST assignment in the file. \r: a
  # CRLF file would otherwise never compare equal and restart the agent on
  # every single run.
  current=$(sed -n 's/^K3S_URL=//p' "$env_file" | tail -1)
  current=${current%$'\r'}
  current=${current//\"/}
  current=${current//\'/}
  if [[ "$current" == "$K3S_URL" ]]; then
    return 0
  fi
  # The copy carries K3S_TOKEN, so it stays inside the target's own directory
  # (never /tmp). Every failure below `return`s rather than `die`s, because an
  # exit does not run a RETURN trap and this trap is what deletes the copy.
  tmp=$(mktemp "${env_file}.XXXXXX") || return 1
  # A RETURN trap is armed for the whole call chain, not just this function, so
  # it would fire again when the CALLER returns - by then `tmp` is a dead local
  # and `set -u` kills the script mid-stage. Disarming inside the handler is
  # what closes that; ${tmp:-} keeps it fatal-free either way.
  trap 'trap - RETURN; rm -f "${tmp:-}"' RETURN
  grep -v '^K3S_URL=' "$env_file" > "$tmp" || rc=$?
  # grep exit 1 = the file held nothing but K3S_URL lines (benign). Anything
  # higher is a read/write error, and installing the truncated copy would drop
  # K3S_TOKEN and leave the agent unable to authenticate, unrecoverably.
  if (( rc > 1 )); then
    log "cannot read $env_file (grep exit $rc)"
    return 1
  fi
  printf "K3S_URL='%s'\n" "$K3S_URL" >> "$tmp" || return 1
  if [[ ! -s "$tmp" ]]; then
    log "staged $env_file came out empty"
    return 1
  fi
  install -m 0600 "$tmp" "$env_file" || return 1
  log "k3s-agent server ${current:-unset} -> ${K3S_URL}"
  agent_config_changed=1
}

# node-ip is this worker's tailnet IP, read by k3s-agent from config.yaml at
# start - unlike K3S_URL it is never rewritten once the agent is already
# active. stage_tailscale_up's foreign-login guard can rotate this box's
# tailnet identity (and IP) on a re-run; without this, an already-active
# agent keeps advertising the stale node-ip to the server forever.
reconcile_agent_node_ip() {
  local config=/etc/rancher/k3s/config.yaml
  local desired current tmp
  desired=$(tailscale ip -4 2>/dev/null | head -1)
  [[ -n "$desired" ]] || die "no tailnet IPv4 for node-ip; tailscale must be up before k3s-agent"
  current=""
  [[ -f "$config" ]] && current=$(sed -n 's/^node-ip:[[:space:]]*//p' "$config" | tail -1)
  if [[ "$current" == "$desired" ]]; then
    return 0
  fi
  mkdir -p "$(dirname "$config")"
  tmp=$(mktemp "${config}.XXXXXX") || return 1
  trap 'trap - RETURN; rm -f "${tmp:-}"' RETURN
  if [[ -f "$config" ]]; then
    grep -v '^node-ip:' "$config" > "$tmp" || true
  fi
  printf 'node-ip: %s\n' "$desired" >> "$tmp"
  if [[ ! -s "$tmp" ]]; then
    log "staged $config came out empty"
    return 1
  fi
  install -m 0600 "$tmp" "$config" || return 1
  log "k3s-agent node-ip ${current:-unset} -> ${desired}"
  agent_config_changed=1
}

stage_k3s_install() {
  local agent_config_changed=""
  # Outside the is-active branch on purpose: `systemctl is-active` counts only
  # active/reloading/refreshing, and an agent pointed at an unreachable server
  # sits in `activating` forever - the exact state this repairs. Its own
  # env-file guard decides whether there is anything to reconcile.
  reconcile_agent_server_url \
    || die "could not point k3s-agent at ${K3S_URL}; the existing agent env file was left untouched"
  if systemctl is-active --quiet k3s-agent; then
    log "k3s-agent already running; checking for node-ip drift"
    reconcile_agent_node_ip \
      || die "could not converge k3s-agent node-ip; the existing config.yaml was left untouched"
  else
    # node-ip = this worker's TAILNET IP: the fleet-wide routable address (primary
    # NIC IPs collide across NAT'd hosts + are identical across Lima VMs), so the
    # server + peers reach this node's Cilium tunnel endpoint over the tailnet.
    # node-external-ip = the box's real public IP for the app-DNS wildcard (empty
    # on NAT'd hosts). Seeded before install = no restart; the self-heal timer
    # rewrites only node-external-ip, preserving node-ip.
    local node_public_ip node_tailnet_ip
    node_public_ip=$(detect_node_public_ip)
    node_tailnet_ip=$(tailscale ip -4 2>/dev/null | head -1)
    [[ -n "$node_tailnet_ip" ]] || die "no tailnet IPv4 for node-ip; tailscale must be up before k3s-agent"
    mkdir -p /etc/rancher/k3s
    {
      [[ -n "$node_public_ip" ]] && printf 'node-external-ip: %s\n' "$node_public_ip"
      printf 'node-ip: %s\n' "$node_tailnet_ip"
    } > /etc/rancher/k3s/config.yaml
    log "node-ip=${node_tailnet_ip} (tailnet)${node_public_ip:+; node-external-ip=$node_public_ip} seeded"
    # K3s installer picks server vs agent from K3S_URL: if set, agent.
    curl -sfL https://get.k3s.io | \
      INSTALL_K3S_VERSION="$K3S_VERSION" \
      K3S_URL="$K3S_URL" \
      K3S_TOKEN="$K3S_TOKEN" \
      INSTALL_K3S_EXEC="agent --node-name=${AGENT_HOSTNAME}" \
      sh -
  fi
  K3S_TOKEN=""
  if [[ -n "$agent_config_changed" ]]; then
    log "k3s-agent config changed; restarting"
    # --no-block: the unit is Type=notify with TimeoutStartSec=0 (INFINITY) and
    # k3s-agent only signals READY=1 once it has reached the server, so a
    # blocking restart against an unreachable server never returns. The
    # wait_for below is the bounded settle-check instead.
    systemctl restart --no-block k3s-agent
  fi
  wait_for "k3s-agent come up" 60 systemctl is-active --quiet k3s-agent
}

# Identical to install.sh's stage: a boot-time + periodic oneshot re-detects the
# node's public IP and, only on change, rewrites the K3s config + restarts the
# agent so it re-advertises. Keeps worker nodes' app-DNS entries live across IP
# churn without operator action.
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
  systemctl start stackberth-node-external-ip.service || true
  log "node-external-ip self-heal timer installed"
}

stage_done() {
  printf '\n========================================================================\n'
  printf '  joined cluster: %s as %s\n' "$HOST_CLUSTER_SLUG" "$AGENT_HOSTNAME"
  printf '========================================================================\n'
  report_progress "done" end "joined cluster: $HOST_CLUSTER_SLUG as $AGENT_HOSTNAME" "" || true
}

main() {
  # Mirror everything to the local transcript from here on. Process
  # substitution keeps stage functions running in this shell, so their global
  # assignments (ACCESS_TOKEN, K3S_URL, ...) survive. The trap points the
  # operator at the full log on any exit path.
  exec > >(tee -a "$LOG_FILE") 2>&1
  trap on_exit EXIT

  require_env
  resolve_agent_hostname
  run_stage preflight              stage_preflight
  run_stage device_auth            stage_device_auth
  run_stage fetch_credentials      stage_fetch_join_credentials
  run_stage tailscale_up           stage_tailscale_up
  run_stage k3s_install            stage_k3s_install
  run_stage node_ip_selfheal       stage_node_ip_selfheal
  # Every stage is done: clear it so a non-zero exit in stage_done (or a dropped
  # SSH session) cannot make the EXIT trap report a spurious stage error against
  # a node that already joined.
  CURRENT_STAGE=""
  stage_done
}

main "$@"
