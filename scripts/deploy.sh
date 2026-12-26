#!/usr/bin/env bash
# shellcheck disable=SC2029
# Zero-downtime atomic deploy script for imshane.site (Astro static build).
#
# Architecture (aligned with dev-home/obsidian-livesync & docs/production/):
#   - Build & QA ALWAYS run locally (never build on the 2C2G production host).
#   - Remote layout:
#       /home/ubuntu/dev/livesync/site/releases/<YYYYMMDD-HHMMSS>-<shortsha>/
#       /home/ubuntu/dev/livesync/site/current -> releases/<rel>  (atomic mv -T)
#       /home/ubuntu/dev/livesync/release-manifest-<rel>.txt      (outside site/)
#   - Default mode is --dry-run (safe preview). Pass --apply to deploy live.
#
# Usage:
#   scripts/deploy.sh --dry-run [--verify-slug <slug>]...
#   scripts/deploy.sh --apply [--with-smoke] [--verify-slug <slug>]...
#   scripts/deploy.sh --list-releases
#   scripts/deploy.sh --rollback <release-name>

set -euo pipefail

SITE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SSH_HOST="${DEPLOY_SSH_HOST:-t2}"
REMOTE_BASE="${DEPLOY_BASE_DIR:-/home/ubuntu/dev/livesync}"
REMOTE_SITE="${REMOTE_BASE}/site"
SITE_URL="${DEPLOY_SITE_URL:-https://imshane.site}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"

MODE="dry-run"
SKIP_BUILD=0
SKIP_QA=0
WITH_SMOKE=0
SKIP_VERIFY=0
WITH_BAIDU_PUSH=0
ALLOW_DIRTY=0
BAIDU_PUSH_TOKEN="${BAIDU_PUSH_TOKEN:-}"
ROLLBACK_TARGET=""
VERIFY_SLUGS=()

usage() {
  cat <<'EOF'
Usage: scripts/deploy.sh [options]

Modes:
  --dry-run                Build/QA locally and preview deployment plan (default)
  --apply                  Upload dist/ and atomically switch remote current symlink
  --list-releases          List remote releases and current symlink target
  --rollback <release>     Atomically switch remote current back to an existing release

Options:
  --host <ssh-host>        SSH host alias (default: $DEPLOY_SSH_HOST or t2)
  --site-url <url>         Public base URL for verification (default: https://imshane.site)
  --verify-slug <slug>     Extra blog slug to verify HTTP 200 (repeatable)
  --skip-build             Reuse existing dist/ without running pnpm build
  --skip-qa                Skip pnpm qa
  --with-smoke             Also run pnpm smoke before upload
  --skip-verify            Skip public HTTPS probe after switch
  --allow-dirty            Allow --apply from a dirty git worktree (not recommended)
  --with-baidu-push        Submit URLs to Baidu after deploy (insecure HTTP API; explicit opt-in)
  --skip-baidu-push        Deprecated no-op; Baidu submission is already opt-in
  --keep <N>               Number of recent releases to retain (default: 5)
  -h, --help               Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) MODE="dry-run"; shift ;;
    --apply) MODE="apply"; shift ;;
    --list-releases) MODE="list"; shift ;;
    --rollback)
      MODE="rollback"
      ROLLBACK_TARGET="${2:-}"
      [[ -n "$ROLLBACK_TARGET" ]] || { echo "ERROR: --rollback requires a release name" >&2; exit 2; }
      shift 2
      ;;
    --host) SSH_HOST="${2:-}"; shift 2 ;;
    --site-url) SITE_URL="${2:-}"; shift 2 ;;
    --verify-slug) VERIFY_SLUGS+=("${2:-}"); shift 2 ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --skip-qa) SKIP_QA=1; shift ;;
    --with-smoke) WITH_SMOKE=1; shift ;;
    --skip-verify) SKIP_VERIFY=1; shift ;;
    --allow-dirty) ALLOW_DIRTY=1; shift ;;
    --with-baidu-push) WITH_BAIDU_PUSH=1; shift ;;
    --skip-baidu-push) WITH_BAIDU_PUSH=0; shift ;;
    --keep) KEEP_RELEASES="${2:-5}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

SITE_URL="${SITE_URL%/}"

probe_live() {
  local base_url="$1"
  shift
  local slugs=("$@")
  echo "==> Probing public endpoints at ${base_url}"
  local paths=("/" "/blog/" "/rss.xml" "/sitemap-index.xml" "/robots.txt")
  for slug in "${slugs[@]}"; do
    [[ -n "$slug" ]] && paths+=("/blog/${slug}/")
  done
  for p in "${paths[@]}"; do
    local code
    code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "${base_url}${p}")"
    if [[ "$code" != "200" ]]; then
      echo "ERROR: expected HTTP 200 for ${base_url}${p}, got ${code}" >&2
      return 1
    fi
    echo "  [200] ${base_url}${p}"
  done
  local code404
  code404="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "${base_url}/__deploy-404-probe__")"
  if [[ "$code404" != "404" ]]; then
    echo "ERROR: expected HTTP 404 for missing route, got ${code404}" >&2
    return 1
  fi
  echo "  [404] ${base_url}/__deploy-404-probe__"

  local legacy_from legacy_to redirect_result redirect_code redirect_target
  legacy_from="$(awk -F, 'NR==2 { print $1 }' "${SITE_ROOT}/old-url-map.csv")"
  legacy_to="$(awk -F, 'NR==2 { print $2 }' "${SITE_ROOT}/old-url-map.csv")"
  if [[ -n "$legacy_from" && -n "$legacy_to" ]]; then
    redirect_result="$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 15 "${base_url}${legacy_from}")"
    redirect_code="${redirect_result%% *}"
    redirect_target="${redirect_result#* }"
    if [[ "$redirect_code" != "301" && "$redirect_code" != "308" ]]; then
      echo "ERROR: expected HTTP 301/308 for ${base_url}${legacy_from}, got ${redirect_code}" >&2
      return 1
    fi
    if [[ "$redirect_target" != "$legacy_to" && "$redirect_target" != "${base_url}${legacy_to}" ]]; then
      echo "ERROR: expected redirect target ${base_url}${legacy_to} (or relative ${legacy_to}), got ${redirect_target:-<none>}" >&2
      return 1
    fi
    echo "  [${redirect_code}] ${base_url}${legacy_from} -> ${redirect_target}"
  fi
}

if [[ "$MODE" == "list" ]]; then
  ssh "$SSH_HOST" "set -e; echo 'Current:'; readlink '${REMOTE_SITE}/current' || true; echo 'Releases:'; ls -1t '${REMOTE_SITE}/releases'"
  exit 0
fi

if [[ "$MODE" == "rollback" ]]; then
  if [[ ! "$ROLLBACK_TARGET" =~ ^[A-Za-z0-9._-]+$ ]]; then
    echo "ERROR: invalid release name: ${ROLLBACK_TARGET}" >&2
    exit 2
  fi
  echo "==> Rolling back ${SSH_HOST}:${REMOTE_SITE}/current -> releases/${ROLLBACK_TARGET}"
  ssh "$SSH_HOST" "set -euo pipefail
    test -d '${REMOTE_SITE}/releases/${ROLLBACK_TARGET}'
    test -f '${REMOTE_SITE}/releases/${ROLLBACK_TARGET}/index.html'
    ln -sfn 'releases/${ROLLBACK_TARGET}' '${REMOTE_SITE}/current.new'
    mv -T '${REMOTE_SITE}/current.new' '${REMOTE_SITE}/current'
    readlink '${REMOTE_SITE}/current'"
  if [[ "$SKIP_VERIFY" -eq 0 ]]; then
    probe_live "$SITE_URL" "${VERIFY_SLUGS[@]}"
  fi
  echo "OK: rolled back to ${ROLLBACK_TARGET}"
  exit 0
fi

cd "$SITE_ROOT"

if [[ "$MODE" == "apply" && "$ALLOW_DIRTY" -eq 0 && -n "$(git status --porcelain 2>/dev/null)" ]]; then
  echo "ERROR: refusing to deploy a dirty git worktree. Commit/stash changes first, or pass --allow-dirty." >&2
  exit 2
fi

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  echo "==> Running pnpm build"
  pnpm build
fi

if [[ "$SKIP_QA" -eq 0 ]]; then
  echo "==> Running pnpm qa"
  pnpm qa
fi

if [[ "$WITH_SMOKE" -eq 1 ]]; then
  echo "==> Running pnpm smoke"
  pnpm smoke
fi

for required in index.html 404.html rss.xml robots.txt sitemap-index.xml; do
  if [[ ! -f "${SITE_ROOT}/dist/${required}" ]]; then
    echo "ERROR: missing required build output dist/${required}" >&2
    exit 1
  fi
done

for slug in "${VERIFY_SLUGS[@]}"; do
  if [[ -n "$slug" && ! -f "${SITE_ROOT}/dist/blog/${slug}/index.html" ]]; then
    echo "ERROR: expected dist/blog/${slug}/index.html not found in build output" >&2
    exit 1
  fi
done

SHORT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo 'nogit')"
DIRTY_SUFFIX=""
if [[ -n "$(git status --porcelain 2>/dev/null)" ]]; then
  DIRTY_SUFFIX="-dirty"
fi
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
RELEASE_ID="${TIMESTAMP}-${SHORT_SHA}${DIRTY_SUFFIX}"
FILE_COUNT="$(find "${SITE_ROOT}/dist" -type f | wc -l | tr -d ' ')"
DIST_SIZE="$(du -sh "${SITE_ROOT}/dist" | awk '{print $1}')"

echo "==> Release candidate: ${RELEASE_ID} (${FILE_COUNT} files, ${DIST_SIZE})"
echo "    Remote target : ${SSH_HOST}:${REMOTE_SITE}/releases/${RELEASE_ID}/"
echo "    Symlink       : ${REMOTE_SITE}/current -> releases/${RELEASE_ID}"
echo "    Manifest      : ${REMOTE_BASE}/release-manifest-${RELEASE_ID}.txt"
echo "    Retain        : ${KEEP_RELEASES} latest releases"

if [[ "$MODE" == "dry-run" ]]; then
  if [[ "$SKIP_BUILD" -eq 1 || "$SKIP_QA" -eq 1 ]]; then
    echo "DRY-RUN COMPLETE: no remote changes made (build/QA partially skipped by flags)."
  else
    echo "DRY-RUN COMPLETE: local build & QA passed; no remote changes made."
  fi
  echo "Run with --apply to upload and atomically switch production."
  exit 0
fi

echo "==> Creating remote release directory"
ssh "$SSH_HOST" "mkdir -p '${REMOTE_SITE}/releases/${RELEASE_ID}'"

echo "==> Uploading dist/ via rsync"
rsync -az --delete "${SITE_ROOT}/dist/" "${SSH_HOST}:${REMOTE_SITE}/releases/${RELEASE_ID}/"

echo "==> Uploading generated Caddy artifacts outside public site/ root"
rsync -az "${SITE_ROOT}/deploy/legacy-redirects.caddy" "${SSH_HOST}:${REMOTE_BASE}/legacy-redirects.caddy"
rsync -az "${SITE_ROOT}/deploy/imshane.caddy.example" "${SSH_HOST}:${REMOTE_BASE}/imshane.caddy.example"

echo "==> Generating release manifest outside public site/ root & atomically switching current"
ssh "$SSH_HOST" "set -euo pipefail
  cd '${REMOTE_SITE}/releases/${RELEASE_ID}'
  test -f index.html
  find . -type f -print0 | sort -z | xargs -0 sha256sum > '${REMOTE_BASE}/release-manifest-${RELEASE_ID}.txt'
  ln -sfn 'releases/${RELEASE_ID}' '${REMOTE_SITE}/current.new'
  mv -T '${REMOTE_SITE}/current.new' '${REMOTE_SITE}/current'
  CURRENT_TARGET=\$(readlink '${REMOTE_SITE}/current')
  echo \"Switched current -> \${CURRENT_TARGET}\"
  cd '${REMOTE_SITE}/releases'
  ls -1t | tail -n +$((KEEP_RELEASES + 1)) | while IFS= read -r old; do
    [[ -n \"\$old\" && \"releases/\$old\" != \"\$CURRENT_TARGET\" ]] || continue
    rm -rf -- \"\$old\"
    echo \"Pruned old release: \$old\"
  done"

if [[ "$SKIP_VERIFY" -eq 0 ]]; then
  probe_live "$SITE_URL" "${VERIFY_SLUGS[@]}"
  echo "==> Running full production smoke"
  node "${SITE_ROOT}/scripts/prod-smoke.mjs" "$SITE_URL"
fi

if [[ "$WITH_BAIDU_PUSH" -eq 1 && -n "$BAIDU_PUSH_TOKEN" && -f "${SITE_ROOT}/dist/urls.txt" ]]; then
  echo "==> Submitting dist/urls.txt to Baidu Search Resource API (best-effort)"
  echo "WARN: Baidu API only works here over plaintext HTTP and takes the token in the URL; use only if you accept that exposure." >&2
  BAIDU_API="http://data.zz.baidu.com/urls?site=${SITE_URL}&token=${BAIDU_PUSH_TOKEN}"
  if curl -sS --max-time 15 -H 'Content-Type:text/plain' --data-binary @"${SITE_ROOT}/dist/urls.txt" "$BAIDU_API"; then
    echo ""
  else
    echo "WARN: Baidu URL push failed (non-fatal; production deploy already succeeded)" >&2
  fi
fi

echo "DEPLOYED: ${RELEASE_ID}"
