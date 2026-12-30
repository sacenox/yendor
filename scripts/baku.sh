#!/bin/sh
set -eu
BLOOD="${BLOOD:-$HOME/.blood/toolchains/v0.0.26/blood}"
export BLOOD
here="$(cd "$(dirname "$0")" && pwd)"
if [ -n "${BAKU_BIN:-}" ]; then
  exec "$BAKU_BIN" "$@"
elif [ -x "$here/../../Baku/target/release/ba" ]; then
  exec "$here/../../Baku/target/release/ba" "$@"
elif [ -x "$HOME/s/repos/Baku/target/release/ba" ]; then
  exec "$HOME/s/repos/Baku/target/release/ba" "$@"
else
  exec ba "$@"
fi
