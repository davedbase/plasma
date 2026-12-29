#!/bin/sh
# The build for Cloudflare's Git builds (Workers Builds), run from site/ by
# `npm run build:cloudflare`. Cloudflare's build image has Node, but not
# what build.mjs compiles the Wasm with: Blood, and LLVM's clang and
# wasm-ld. This installs them under $HOME, pinned and checked against their
# checksums, unless they are on the PATH already, then builds.
#
# In the dashboard: root directory `site`, build command
# `npm run build:cloudflare`, deploy command `npx wrangler deploy`.
set -eu

BLOOD_VERSION=0.0.24
WASI_SDK=30.0
WASI_SDK_SHA256=0507679dff16814b74516cd969a9b16d2ced1347388024bc7966264648c78bfb
tools="$HOME/.cache/plasma-tools"

fetch() { curl -fsSL --proto '=https' --tlsv1.2 --retry 3 -o "$1" "$2"; }

# Blood, from its own installer at the release's tag. The installer checks
# the release's checksums.
export PATH="$HOME/.blood/bin:$PATH"
if ! blood --version 2>/dev/null | grep -q "^blood $BLOOD_VERSION "; then
  mkdir -p "$tools"
  fetch "$tools/install-blood.sh" "https://github.com/anomalyco/blood/raw/v$BLOOD_VERSION/tools/install/install.sh"
  sh "$tools/install-blood.sh" --version "$BLOOD_VERSION"
fi

# clang and wasm-ld, from wasi-sdk: one archive, no root, nothing else to
# install. Blood compiles to LLVM IR, then runs clang and wasm-ld on it.
if ! command -v clang >/dev/null 2>&1 || ! command -v wasm-ld >/dev/null 2>&1; then
  sdk="$tools/wasi-sdk-$WASI_SDK"
  if [ ! -x "$sdk/bin/wasm-ld" ]; then
    mkdir -p "$tools"
    name="wasi-sdk-$WASI_SDK-x86_64-linux"
    fetch "$tools/$name.tar.gz" "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${WASI_SDK%%.*}/$name.tar.gz"
    echo "$WASI_SDK_SHA256  $tools/$name.tar.gz" | sha256sum -c -
    rm -rf "$tools/$name" "$sdk"
    tar xzf "$tools/$name.tar.gz" -C "$tools"
    mv "$tools/$name" "$sdk"
    rm "$tools/$name.tar.gz"
  fi
  export PATH="$sdk/bin:$PATH"
fi

blood --version
node build.mjs
