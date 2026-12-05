#!/usr/bin/env bash
# The public candidate: a new repository in <out> with one commit, `MOLDA 1.0.0`, on `main`, of <ref>'s tree without the
# plans. It writes and edits no file: <ref>'s toolkits.lock.json must already be the empty one, or nothing is made, since
# no release a first public commit could name is there yet. Then the audit runs on it. It always squashes, adds no remote
# and pushes nothing. Run it from the checkout that has <ref>:
#
#   MOLDA_AUDIT_WORDS=<your words file> bash scripts/audit/public-candidate.sh <out> [<ref>]      <ref> defaults to dev
#
# It prints the commit's hash, then the audit's report, and exits as the audit does: 0 no finding, 1 findings, 2 it
# could not do it. <out> is left in place either way. It must not be there yet, or be an empty folder, and it is outside
# the checkout. The commit's author and committer are whoever git says you are.

set -euo pipefail

# The public owner, whose GitHub noreply address is the one address the candidate may hold.
OWNER=luisg0nc

die() {
  echo "public-candidate: $1" >&2
  exit 2
}

[[ $# -ge 1 && $# -le 2 && -n $1 ]] || die "usage: public-candidate.sh <out> [<ref>]"
ref=${2:-dev}

# A caller's own git variables (a hook has them) would point git at another repository.
unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_NAMESPACE \
  GIT_ALTERNATE_OBJECT_DIRECTORIES

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source=$(git rev-parse --show-toplevel) || die "run it from a checkout"
commit=$(git -C "$source" rev-parse --verify --quiet "$ref^{commit}") || die "there is no commit \"$ref\""
# Byte for byte, so that nothing stands in it that a reading of its JSON would pass over.
git -C "$source" cat-file blob "$commit:toolkits.lock.json" 2>/dev/null |
  cmp -s - <(printf '{ "format": 1, "toolkits": {} }\n') ||
  die "the toolkits.lock.json of \"$ref\" is not the empty one, { \"format\": 1, \"toolkits\": {} }: the candidate is cut from a ref that holds it"

# macOS's realpath has no -m, so node says the same there.
out=$(realpath -m -- "$1" 2>/dev/null || node "$here/whole-path.mjs" "$1")
[[ $out/ != "$source"/* ]] || die "$1 is inside the checkout: name a folder outside it"
if [[ -e $out ]]; then
  [[ -d $out && -z $(ls -A -- "$out") ]] || die "$1 is there already and is not an empty folder"
fi

failed() { die "it could not be made, so do not use what is in $out"; }
trap failed ERR

mkdir -p -- "$out"
# From `git archive`, so that nothing ignored or untracked comes along.
git -C "$source" archive --format=tar "$commit" -- . ':(exclude)docs/superpowers' ':(exclude).superpowers' |
  tar -x -C "$out"

git init --quiet --initial-branch=main "$out"
# By force: a file that is tracked although .gitignore names it is part of the tree.
git -C "$out" add --all --force
git -C "$out" commit --quiet -m "MOLDA 1.0.0"
git -C "$out" rev-parse HEAD
trap - ERR

exec node "$here/audit.mjs" "$out" --forbid docs/superpowers/ --forbid .superpowers/ --expect "$OWNER"
