#!/usr/bin/env bash
# The plans' own repository: a new repository in <out> with one commit on `main` that imports the checkout's
# docs/superpowers/, its files at the root. It adds no remote and pushes nothing. Run it from the checkout that has the
# plans, with the newest of them committed:
#
#   bash scripts/audit/plans-repo.sh <out>
#
# It prints the commit's hash and the number of files. <out> must not be there yet, or be an empty folder, and it is
# outside the checkout. The commit's author and committer are whoever git says you are.

set -euo pipefail

die() {
  echo "plans-repo: $1" >&2
  exit 2
}

[[ $# -eq 1 && -n $1 ]] || die "usage: plans-repo.sh <out>"

# A caller's own git variables (a hook has them) would point git at another repository.
unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_NAMESPACE \
  GIT_ALTERNATE_OBJECT_DIRECTORIES

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source=$(git rev-parse --show-toplevel) || die "run it from a checkout"
commit=$(git -C "$source" rev-parse --verify --quiet HEAD) || die "the checkout has no commit"
git -C "$source" rev-parse --verify --quiet "$commit:docs/superpowers" >/dev/null ||
  die "the checkout's commit holds no docs/superpowers"

# What is not committed would be left behind with nothing said. .gitignore names the folder, so a new plan that was never
# added by force shows only among the ignored files.
pending=$(git -C "$source" status --porcelain --untracked-files=all --ignored -- docs/superpowers)
[[ -z $pending ]] || die "these are not committed, so they would be left behind (a new one takes git add -f):
$pending"

# macOS's realpath has no -m, so node says the same there.
out=$(realpath -m -- "$1" 2>/dev/null || node "$here/whole-path.mjs" "$1")
[[ $out/ != "$source"/* ]] || die "$1 is inside the checkout: name a folder outside it"
if [[ -e $out ]]; then
  [[ -d $out && -z $(ls -A -- "$out") ]] || die "$1 is there already and is not an empty folder"
fi

failed() { die "it could not be made, so do not use what is in $out"; }
trap failed ERR

mkdir -p -- "$out"
git -C "$source" archive --format=tar "$commit:docs/superpowers" | tar -x -C "$out"
git init --quiet --initial-branch=main "$out"
git -C "$out" add --all --force
git -C "$out" commit --quiet -m "plans imported from MOLDA $commit"
git -C "$out" rev-parse HEAD
files=$(git -C "$out" ls-files | wc -l)
echo "$((files)) files"
