#!/usr/bin/env bash
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
concepts_dir="$repo/docs/concepts"
style_file="$concepts_dir/style.txt"

mode="concept"
out=""
prompt=""
prompt_file=""
aspect=""
use_style=1
save_prompt="auto"
model=""
effort=""
dry_run=0
refs=()
extra_args=()

die() {
  printf 'gen-art.sh: %s\n' "$1" >&2
  exit 1
}

usage() {
  cat <<'EOF'
Usage: scripts/gen-art.sh [options] --out <path> (--prompt <text> | --prompt-file <path>) [-- <agy args...>]

Options:
  --mode <concept|texture>   Generation preset (default: concept)
  --out <path>               Output image path (required)
  --prompt <text>            Subject prompt text
  --prompt-file <path>       Read subject prompt text from a file
  --ref <path>               Reference image path (repeatable)
  --aspect <w:h>             Aspect ratio (default: 16:9 for concept, 1:1 for texture)
  --no-style                 Do not prepend docs/concepts/style.txt
  --save-prompt              Save prompt sidecar .txt next to --out
  --no-save-prompt           Do not save prompt sidecar .txt (default: auto inside docs/concepts/)
  --model <name>             Model passed to agy --model
  --effort <level>           Effort passed to agy --effort (none|low|medium|high|xhigh|max)
  --dry-run                  Print resolved agy command and prompt without running agy
  -h, --help                 Show this help
  --                         Pass remaining arguments directly to agy
EOF
}

need_arg() {
  [ "$2" -ge 2 ] || die "option '$1' requires a value. Run scripts/gen-art.sh --help."
}

while [ $# -gt 0 ]; do
  case "$1" in
    --mode) need_arg "$1" "$#"; mode=$2; shift 2 ;;
    --out) need_arg "$1" "$#"; out=$2; shift 2 ;;
    --prompt) need_arg "$1" "$#"; prompt=$2; shift 2 ;;
    --prompt-file) need_arg "$1" "$#"; prompt_file=$2; shift 2 ;;
    --ref) need_arg "$1" "$#"; refs+=("$2"); shift 2 ;;
    --aspect) need_arg "$1" "$#"; aspect=$2; shift 2 ;;
    --no-style) use_style=0; shift ;;
    --save-prompt) save_prompt="yes"; shift ;;
    --no-save-prompt) save_prompt="no"; shift ;;
    --model) need_arg "$1" "$#"; model=$2; shift 2 ;;
    --effort) need_arg "$1" "$#"; effort=$2; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    -h|--help) usage; exit 0 ;;
    --) shift; extra_args=("$@"); break ;;
    -*) die "unknown option '$1'. Run scripts/gen-art.sh --help." ;;
    *) die "unexpected positional argument '$1'. Pass options or place extra agy flags after --." ;;
  esac
done

case "$mode" in
  concept|texture) ;;
  *) die "invalid --mode '$mode'. Use 'concept' or 'texture'." ;;
esac

if [ -n "$effort" ]; then
  case "$effort" in
    none|low|medium|high|xhigh|max) ;;
    *) die "invalid --effort '$effort'. Use none, low, medium, high, xhigh, or max." ;;
  esac
fi

[ -n "$out" ] || die "missing --out <path>. Pass the output image file path."
case "$out" in
  */) die "--out '$out' is a directory path. Pass a file path ending in an image filename." ;;
esac

if [ -n "$prompt" ] && [ -n "$prompt_file" ]; then
  die "both --prompt and --prompt-file were passed. Pass only one."
fi

prompt_file_abs=""
if [ -n "$prompt_file" ]; then
  [ -f "$prompt_file" ] || die "prompt file '$prompt_file' not found. Pass an existing file."
  prompt_file_abs=$(realpath "$prompt_file")
  prompt=$(cat "$prompt_file_abs")
fi

[ -n "$prompt" ] || die "missing prompt. Pass --prompt <text> or --prompt-file <path>."

if [ -z "$aspect" ]; then
  if [ "$mode" = "texture" ]; then
    aspect="1:1"
  else
    aspect="16:9"
  fi
fi

[[ "$aspect" =~ ^[1-9][0-9]*:[1-9][0-9]*$ ]] || die "invalid --aspect '$aspect'. Use width:height such as 16:9 or 1:1."

style_text=""
if [ "$use_style" -eq 1 ]; then
  [ -f "$style_file" ] || die "style guide '$style_file' not found. Restore it or pass --no-style."
  style_text=$(cat "$style_file")
fi

add_dirs=()
add_external_dir() {
  local dir=$1
  local existing
  if [[ "$dir" == "$repo" || "$dir" == "$repo/"* ]]; then
    return
  fi
  for existing in "${add_dirs[@]}"; do
    [ "$existing" = "$dir" ] && return
  done
  add_dirs+=("$dir")
}

to_display_path() {
  local abs=$1
  if [[ "$abs" == "$repo/"* ]]; then
    printf '%s' "${abs#"$repo/"}"
  else
    printf '%s' "$abs"
  fi
}

out_abs=$(realpath -m -- "$out")
out_dir=$(dirname "$out_abs")
out_display=$(to_display_path "$out_abs")
add_external_dir "$out_dir"

ref_displays=()
for ref in "${refs[@]}"; do
  [ -f "$ref" ] || die "reference image '$ref' not found. Pass an existing image file."
  ref_abs=$(realpath "$ref")
  add_external_dir "$(dirname "$ref_abs")"
  ref_displays+=("$(to_display_path "$ref_abs")")
done

write_sidecar=0
if [ "$save_prompt" = "yes" ]; then
  write_sidecar=1
elif [ "$save_prompt" = "auto" ] && [[ "$out_abs" == "$concepts_dir/"* ]]; then
  write_sidecar=1
fi

out_base=$(basename "$out_abs")
if [[ "$out_base" == *.* ]]; then
  sidecar_abs="${out_abs%.*}.txt"
else
  sidecar_abs="${out_abs}.txt"
fi
if [ -n "$prompt_file_abs" ] && [ "$sidecar_abs" = "$prompt_file_abs" ]; then
  write_sidecar=0
fi
sidecar_display=$(to_display_path "$sidecar_abs")

full_prompt="Generate a single image and save it directly to \`${out_display}\`."
full_prompt+=$'\n'"Do not modify or create any other files."
full_prompt+=$'\n'"Aspect ratio: ${aspect}."

if [ "$mode" = "texture" ]; then
  full_prompt+=$'\n\n'"Texture requirements:"
  full_prompt+=$'\n'"- Seamless, tileable PBR diffuse/albedo texture that wraps cleanly on both horizontal and vertical edges with no visible seams."
  full_prompt+=$'\n'"- Flat orthographic top-down projection filling the entire frame edge-to-edge."
  full_prompt+=$'\n'"- Even, neutral diffuse lighting with no directional cast shadows, no specular hotspots, no vignette, no borders, no labels, and no watermarks."
  full_prompt+=$'\n'"- Hand-painted stylized miniature surface detail matching Yendor's chunky tactile material craft."
else
  full_prompt+=$'\n\n'"Concept art requirements:"
  full_prompt+=$'\n'"- Produce finished Yendor concept art matching the project visual direction with crisp readability and zero watermarks."
fi

if [ -n "$style_text" ]; then
  full_prompt+=$'\n\n'"Yendor style guide (docs/concepts/style.txt):"
  full_prompt+=$'\n'"${style_text}"
fi

if [ ${#ref_displays[@]} -gt 0 ]; then
  full_prompt+=$'\n\n'"Reference images (match their art style, materials, palette, proportions, and lighting):"
  for ref_display in "${ref_displays[@]}"; do
    full_prompt+=$'\n'"- ${ref_display}"
  done
fi

full_prompt+=$'\n\n'"Prompt:"
full_prompt+=$'\n'"${prompt}"

agy_flags=(
  --dangerously-skip-permissions
  --disable-slash-commands
)
for dir in "${add_dirs[@]}"; do
  agy_flags+=(--add-dir "$dir")
done
[ -n "$model" ] && agy_flags+=(--model "$model")
[ -n "$effort" ] && agy_flags+=(--effort "$effort")
if [ ${#extra_args[@]} -gt 0 ]; then
  agy_flags+=("${extra_args[@]}")
fi

if [ "$dry_run" -eq 1 ]; then
  printf 'workdir: %s\n' "$repo"
  printf 'mode: %s\n' "$mode"
  printf 'aspect: %s\n' "$aspect"
  printf 'out: %s\n' "$out_display"
  if [ "$write_sidecar" -eq 1 ]; then
    printf 'sidecar: %s\n' "$sidecar_display"
  fi
  printf 'command: agy'
  for arg in "${agy_flags[@]}"; do
    printf ' %q' "$arg"
  done
  printf ' -p <prompt>\n'
  printf '\n%s\n' "$full_prompt"
  exit 0
fi

command -v agy >/dev/null 2>&1 || die "agy not found in PATH. Install agy or add it to PATH."

mkdir -p "$out_dir"
(cd "$repo" && agy "${agy_flags[@]}" -p "$full_prompt")

[ -s "$out_abs" ] || die "output file '$out_display' was not created by agy. Inspect agy output above and retry."

if [ "$write_sidecar" -eq 1 ]; then
  printf '%s\n' "$prompt" > "$sidecar_abs"
  printf 'Saved %s and %s\n' "$out_display" "$sidecar_display"
else
  printf 'Saved %s\n' "$out_display"
fi
