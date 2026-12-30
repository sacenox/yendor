#!/bin/sh
set -eu
cd "$(dirname "$0")/../game"
blood build yendor --release --opt 3 --lto full --emit cdylib --target wasm32-unknown-unknown -o ../web/yendor.wasm
chmod 644 ../web/yendor.wasm
