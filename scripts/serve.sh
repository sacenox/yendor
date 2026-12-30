#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
exec caddy file-server --root web --listen "127.0.0.1:${1:-4189}"
