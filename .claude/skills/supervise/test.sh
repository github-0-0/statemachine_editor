#!/usr/bin/env bash
# Runs the test suites and prints only what failed.
#   test.sh                             every suite, in Chromium
#   test.sh --with-firefox              every suite, in both browsers. Before a merge into main
#   test.sh node saves_test:firefox     only these
#   test.sh --list                      the names of all suites
# The results are saved under .git/supervise, named after the snapshot ID of the files that were tested.
set -uo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$(git rev-parse --show-toplevel)" || exit 1

all_suites() {
    echo node
    # files_test runs in Chromium only. The slowest first, so that none of them is left running alone at the end.
    { printf '%s\n' model_test editing_test board_test; for file in tests/*_test.py; do basename "$file" .py; done; } |
        awk '!seen[$0]++' | while read -r name; do
            [ -f "tests/$name.py" ] || continue
            echo "$name"
            [ "$name" = files_test ] || echo "$name:firefox"
        done
}

suites=$(all_suites)
if [ "${1:-}" = --list ]; then echo "$suites"; exit; fi
kind=all
if [ $# -eq 0 ]; then
    suites=$(grep -v ':firefox$' <<< "$suites")
elif [ "$1" != --with-firefox ]; then
    kind=part
    for name in "$@"; do
        grep -qxF -- "$name" <<< "$suites" || { echo "Unknown suite: $name. See test.sh --list" >&2; exit 2; }
    done
    suites=$(printf '%s\n' "$@" | awk '!seen[$0]++')
fi

[ -d "/c/Program Files/nodejs" ] && PATH="$PATH:/c/Program Files/nodejs"
PYTHON=python3
command -v py > /dev/null && PYTHON=py
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
export PATH PYTHON OUT PYTHONIOENCODING=utf-8

run_suite() {
    local started=$SECONDS code=0
    case $1 in
        node) node --test ;;
        *:firefox) "$PYTHON" "tests/${1%:firefox}.py" firefox ;;
        *) "$PYTHON" "tests/$1.py" ;;
    esac > "$OUT/${1/:/-}.log" 2>&1 || code=$?
    echo "$code $((SECONDS - started))" > "$OUT/${1/:/-}.code"
}
export -f run_suite

touch "$OUT/started"
before=$(bash "$here/snapshot.sh") || { echo "Could not take a snapshot" >&2; exit 1; }
grep -qx node <<< "$suites" && run_suite node
# Three browsers at once: with more, slow pages make checks time out.
grep -vx node <<< "$suites" | xargs -P 3 -I{} bash -c 'run_suite "$1"' _ {}
after=$(bash "$here/snapshot.sh")
# Also finds files that were changed and then changed back, which the snapshots cannot show.
touched=$(git ls-files -z --cached --others --exclude-standard |
    xargs -0 sh -c 'find "$@" -maxdepth 0 -newer "$OUT/started" 2> /dev/null' _)

failed=0
while read -r name; do
    code=missing seconds=?
    [ -f "$OUT/${name/:/-}.code" ] && read -r code seconds < "$OUT/${name/:/-}.code"
    if [ "$code" = 0 ]; then
        echo "PASS $name ${seconds}s"
    else
        failed=1
        echo "FAIL $name ${seconds}s (exit code $code)"
        tail -n 40 "$OUT/${name/:/-}.log" 2> /dev/null | sed 's/^/    /'
    fi
done <<< "$suites" > "$OUT/results"
cat "$OUT/results"

if [ "$before" != "$after" ] || [ -n "$touched" ]; then
    echo "FILES CHANGED DURING THE RUN, so these results are not saved. Run the tests again."
    [ -n "$touched" ] && head -n 10 <<< "$touched" | sed 's/^/    /'
    exit 1
fi
folder=$(git rev-parse --path-format=absolute --git-path supervise)
mkdir -p "$folder"
file="$folder/$after-$kind-$$.txt"
cp "$OUT/results" "$file"
echo "RESULTS $file"
exit $failed
