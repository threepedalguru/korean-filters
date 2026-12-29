#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
rev=bc997b7d738569d7b92ad39cfd74b2455ce5d83d
engine="wBlock-$rev/Packages/wblock-engine"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

curl -fsSL "https://codeload.github.com/0xCUB3/wBlock/tar.gz/$rev" |
  tar -xz -C "$tmp" "$engine"
cargo build --locked --bin wbe --manifest-path "$tmp/$engine/Cargo.toml" --target-dir "$tmp/target"
mkdir -p node_modules/.bin
install -m 755 "$tmp/target/debug/wbe" node_modules/.bin/wbe
