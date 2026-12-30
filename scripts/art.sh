#!/usr/bin/env bash
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
asset=""
brief=""
brief_file=""
contract=""
model="claude-opus-5-5-high"
effort="high"
timeout=""
keep_stage=0

die() {
  printf 'art.sh: %s\n' "$1" >&2
  exit 1
}

usage() {
  printf 'Usage: scripts/art.sh <asset> (--brief <text> | --brief-file <path>) [--contract <path>] [--model <name>] [--effort <level>] [--timeout <duration>] [--keep-stage]\n' >&2
  exit 2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --brief) [ $# -ge 2 ] || usage; brief=$2; shift 2 ;;
    --brief-file) [ $# -ge 2 ] || usage; brief_file=$2; shift 2 ;;
    --contract) [ $# -ge 2 ] || usage; contract=$2; shift 2 ;;
    --model) [ $# -ge 2 ] || usage; model=$2; shift 2 ;;
    --effort) [ $# -ge 2 ] || usage; effort=$2; shift 2 ;;
    --timeout) [ $# -ge 2 ] || usage; timeout=$2; shift 2 ;;
    --keep-stage) keep_stage=1; shift ;;
    -h|--help) usage ;;
    -*) die "unknown option $1. Run scripts/art.sh --help." ;;
    *)
      [ -z "$asset" ] || die "unexpected argument $1. Pass a single asset name."
      asset=$1
      shift
      ;;
  esac
done

[ -n "$asset" ] || usage
[[ "$asset" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || die "invalid asset name '$asset'. Use lowercase letters, digits, hyphens, or underscores."

if [ -n "$brief" ] && [ -n "$brief_file" ]; then
  die "pass either --brief or --brief-file, not both."
fi
if [ -n "$brief_file" ]; then
  [ -f "$brief_file" ] || die "brief file '$brief_file' not found."
  brief=$(cat "$brief_file")
fi
[ -n "$brief" ] || die "missing brief. Pass --brief or --brief-file."

contract_text=""
if [ -n "$contract" ]; then
  [ -f "$contract" ] || die "contract file '$contract' not found."
  contract_text=$(cat "$contract")
fi

if [ -n "$timeout" ] && [[ "$timeout" =~ ^[0-9]+$ ]]; then
  timeout="${timeout}s"
fi

command -v agy >/dev/null 2>&1 || die "agy not found in PATH."

stage=$(mktemp -d "${TMPDIR:-/tmp}/yendor-art-${asset}.XXXXXX")
cleanup() {
  if [ "$keep_stage" -eq 1 ]; then
    printf 'Stage kept at %s\n' "$stage" >&2
  else
    chmod -R u+w "$stage" 2>/dev/null || true
    rm -rf "$stage"
  fi
}
trap cleanup EXIT

mkdir -p "$stage/docs" "$stage/scripts" "$stage/art" "$stage/build" "$stage/web/models"
cp -a "$repo/docs/concepts" "$stage/docs/concepts"
chmod -R a-w "$stage/docs/concepts"

cp -a "$repo/scripts/baku.sh" "$stage/scripts/baku.sh"
chmod 555 "$stage/scripts/baku.sh"
if [ -f "$repo/scripts/tool.sh" ]; then
  cp -a "$repo/scripts/tool.sh" "$stage/scripts/tool.sh"
  chmod 555 "$stage/scripts/tool.sh"
fi
if [ -d "$repo/tools" ]; then
  cp -a "$repo/tools" "$stage/tools"
  chmod -R a-w "$stage/tools"
fi

if [ -d "$repo/art" ]; then
  cp -a "$repo/art/." "$stage/art/"
fi
mkdir -p "$stage/art/$asset"
chmod -R a-w "$stage/art"
chmod -R u+w "$stage/art/$asset"

{
  cat "$repo/scripts/art-prompt.txt"
  printf '\nAssigned asset: %s\n' "$asset"
  printf 'Writable paths: art/%s/, web/models/%s*.glb, build/\n' "$asset" "$asset"
} > "$stage/AGENTS.md"
chmod 444 "$stage/AGENTS.md"

cat <<'EOF' > "$stage/.agy-art-settings.json"
{
  "toolPermission": "always-proceed",
  "allowNonWorkspaceAccess": false,
  "permissions": {
    "deny": [
      "mcp(*)",
      "command(git)",
      "read_url(*)",
      "execute_url(*)",
      "download_url(*)"
    ]
  }
}
EOF
chmod 444 "$stage/.agy-art-settings.json"

full_prompt="Asset: ${asset}"$'\n\n'"Task:"$'\n'"${brief}"
if [ -n "$contract_text" ]; then
  full_prompt="${full_prompt}"$'\n\n'"Technical contract:"$'\n'"${contract_text}"
fi

before_status=$(git -C "$repo" status --porcelain)

cmd=(
  agy -p "$full_prompt"
  --settings "$stage/.agy-art-settings.json"
  --disable-slash-commands
  --no-server
)
[ -n "$model" ] && cmd+=(--model "$model")
[ -n "$effort" ] && cmd+=(--effort "$effort")
[ -n "$timeout" ] && cmd+=(--print-timeout "$timeout")

set +e
(cd "$stage" && "${cmd[@]}")
agy_rc=$?
set -e
if [ "$agy_rc" -ne 0 ]; then
  keep_stage=1
  die "agy exited with status ${agy_rc}. Stage kept at ${stage}."
fi

after_status=$(git -C "$repo" status --porcelain)
if [ "$before_status" != "$after_status" ]; then
  keep_stage=1
  printf 'art.sh: repository changed outside staging while agy ran. Aborting sync.\n' >&2
  git -C "$repo" status --short >&2
  exit 1
fi

if [ -z "$(find "$stage/art/$asset" -mindepth 1 -print -quit)" ]; then
  keep_stage=1
  die "stage art/$asset holds no files. Inspect $stage and rerun."
fi

mkdir -p "$repo/art/$asset" "$repo/web/models" "$repo/build"
rm -rf "$repo/art/$asset"
cp -a "$stage/art/$asset" "$repo/art/$asset"

synced_glbs=()
shopt -s nullglob
for glb in "$stage/web/models/${asset}.glb" "$stage/web/models/${asset}"-*.glb; do
  [ -f "$glb" ] || continue
  dest="$repo/web/models/$(basename "$glb")"
  cp -a "$glb" "$dest"
  chmod 644 "$dest"
  synced_glbs+=("web/models/$(basename "$glb")")
done

synced_builds=()
for out in "$stage/build/"*; do
  [ -e "$out" ] || continue
  cp -a "$out" "$repo/build/"
  synced_builds+=("build/$(basename "$out")")
done
shopt -u nullglob

printf 'Synced art/%s/\n' "$asset"
for f in "${synced_glbs[@]}"; do printf 'Synced %s\n' "$f"; done
for f in "${synced_builds[@]}"; do printf 'Synced %s\n' "$f"; done
