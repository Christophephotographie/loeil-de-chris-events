#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

cli=${V10_SUPABASE_CLI:-supabase}
suite=$(mktemp -d)
project="loeil-v10-recipe-$$"
export V10_DB_CONTAINER="supabase_db_$project"
cleanup() {
  "$cli" stop --project-id "$project" --no-backup --workdir "$suite" >/dev/null 2>&1 || true
  rm -rf "$suite"
}
trap cleanup EXIT
umask 077
cp -R supabase "$suite/"
sed -i "s/^project_id = .*/project_id = \"$project\"/" "$suite/supabase/config.toml"
export V10_INGRESS_KEY
V10_INGRESS_KEY=$(openssl rand -hex 32)
printf 'SPONTANEOUS_INGRESS_KEY=%s\n' "$V10_INGRESS_KEY" > "$suite/supabase/functions/.env"

for attempt in 1 2; do
  if "$cli" start --workdir "$suite" \
      -x realtime,imgproxy,mailpit,postgres-meta,studio,logflare,vector,supavisor > "$suite/start.log" 2>&1; then
    break
  fi
  # Start output may contain local credentials. Print only diagnostic lines.
  grep -Ei 'failed|error|unhealthy|starting|applying|denied|timeout' "$suite/start.log" | tail -25 || true
  if [[ "$attempt" == 2 ]]; then exit 1; fi
  "$cli" stop --project-id "$project" --no-backup --workdir "$suite" >/dev/null 2>&1 || true
  if [[ -z "${SUPABASE_INTERNAL_IMAGE_REGISTRY:-}" ]] &&
      grep -qi 'error from registry: Data limit exceeded' "$suite/start.log"; then
    echo 'Supabase image mirror quota reached. Retrying with the upstream Docker Hub images.'
    export SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io
  fi
done
"$cli" status --workdir "$suite" -o env > "$suite/status.env"
set -a
source "$suite/status.env"
set +a
node tests/v10-supabase-live.mjs
