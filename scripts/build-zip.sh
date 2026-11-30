#!/usr/bin/env bash
# Build the uploadable plugin ZIP (Perplexity → Plugins → Add custom → Upload plugin or skill).
# plugin.json and mcp.json sit at the ZIP root, next to skills/, as Perplexity expects.
set -euo pipefail
cd "$(dirname "$0")/.."

node scripts/validate.mjs

version=$(node -p 'require("./plugin.json").version')
name=$(node -p 'require("./plugin.json").name')
out="dist/${name}-perplexity-plugin-v${version}.zip"

rm -rf dist && mkdir -p dist
zip -qrX "$out" plugin.json mcp.json skills README.md -x '*.DS_Store'
unzip -l "$out"
echo "Built $out"
