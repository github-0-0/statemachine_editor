#!/usr/bin/env bash
# Prints an ID for the current working tree, including uncommitted and untracked files.
# Compare two with: git diff <before> <after>
# Uses a temporary index, so the real index, branch and files are not touched.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp "$(git rev-parse --git-path index)" "$tmp/index"
export GIT_INDEX_FILE="$tmp/index"
git add -A 2>/dev/null
git write-tree
