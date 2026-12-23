#!/usr/bin/env bash
# Writes .env with generated secrets. Never overwrites an existing file.
#
#   scripts/setup.sh                              local trial on http://localhost:3600
#   scripts/setup.sh --domain cloud.example.com   public install behind HTTPS
set -euo pipefail

cd "$(dirname "$0")/.."

domain="localhost"
origin="http://localhost:3600"
console_mail="true"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)
      [[ -n "${2:-}" ]] || { echo "--domain needs a value" >&2; exit 1; }
      domain="$2"
      origin="https://$2"
      console_mail="false"
      shift 2
      ;;
    *)
      echo "unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ ! "$domain" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]]; then
  echo "not a valid lowercase hostname: $domain" >&2
  exit 1
fi

if [[ -e .env ]]; then
  echo ".env already exists; leaving it untouched" >&2
  exit 1
fi

command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 1; }

umask 077
sed \
  -e "s|^PLATFORM_ROOT_DOMAIN=.*|PLATFORM_ROOT_DOMAIN=${domain}|" \
  -e "s|^STACKBERTH_PUBLIC_ORIGIN=.*|STACKBERTH_PUBLIC_ORIGIN=${origin}|" \
  -e "s|^ALLOW_CONSOLE_MAIL=.*|ALLOW_CONSOLE_MAIL=${console_mail}|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" \
  -e "s|^BETTER_AUTH_SECRET=.*|BETTER_AUTH_SECRET=$(openssl rand -base64 32)|" \
  -e "s|^STACKBERTH_CREDENTIALS_ENC_KEY=.*|STACKBERTH_CREDENTIALS_ENC_KEY=$(openssl rand -base64 32)|" \
  -e "s|^SECRETS_KEK_BASE64=.*|SECRETS_KEK_BASE64=$(openssl rand -base64 32)|" \
  .env.example > .env

echo "Wrote .env for ${origin}"
if [[ "$console_mail" == "false" ]]; then
  echo "Set MAIL_PROVIDER and its credentials in .env before starting: sign-in codes go out by email."
fi
echo "Back up STACKBERTH_CREDENTIALS_ENC_KEY and SECRETS_KEK_BASE64: stored secrets cannot be read without them."
