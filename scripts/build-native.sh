#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p build
blood build yendor_native.main --release --opt 3 --lto full -o build/yendor-native
