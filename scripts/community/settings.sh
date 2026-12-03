#!/usr/bin/env bash
# The GitHub settings of a repository that goes public. Read it, then run it yourself. It holds no token: it uses gh's
# own login, and all it runs against GitHub is `gh api`. It needs jq, and admin rights on the repository.
#
#   scripts/community/settings.sh <owner/repo> before    before the first push
#   scripts/community/settings.sh <owner/repo> after     once main and dev exist
#
# The dry run prints each call and what it would send, and runs none:
#
#   GH=echo scripts/community/settings.sh <owner/repo> before
#
# Each half ends by reading back every setting it touched. A call that fails does not stop the rest, and the script then
# ends with a failure. Running it again is safe, with one thing to know: `after` writes both rulesets whole, with an
# empty bypass list, so a bypass you added by hand is taken off.
#
# repos.json, beside this file, has each repository's description, topics, website, CodeQL languages and required checks.

set -uo pipefail

GH="${GH:-gh}"
REPOS="$(dirname "${BASH_SOURCE[0]}")/repos.json"

usage() {
  echo "usage: settings.sh <owner/repo> before|after" >&2
  [[ $# -eq 0 ]] || echo "$1" >&2
  exit 2
}

[[ $# -eq 2 ]] || usage
repo=$1
half=$2
[[ $repo =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]] || usage "not owner/repo: $repo"
[[ $half == before || $half == after ]] || usage "not before or after: $half"
command -v jq >/dev/null || usage "jq is not installed"
name=${repo#*/}
entry=$(jq -ce --arg name "$name" '.[$name] // empty' "$REPOS") || usage "repos.json has no \"$name\""

dry() { [[ $GH == echo ]]; }

# What a changing call answers is not shown: the state at the end says what took. The dry run shows the call itself.
quiet() { if dry; then cat; else cat >/dev/null; fi; }

failed=0
fail() {
  echo "FAILED: $1" >&2
  failed=$((failed + 1))
}

# call <method> <path> [json body]
call() {
  local method=$1 path=$2 body=${3:-}
  echo "-> $method $path"
  if [[ -n $body ]]; then
    "$GH" api -X "$method" "$path" --input - <<<"$body" | quiet || fail "$method $path"
    if dry; then echo "  body: $body"; fi
  else
    "$GH" api -X "$method" "$path" | quiet || fail "$method $path"
  fi
}

# show <title> <path> [jq filter]: reads one setting back. An error is part of the state, so it is shown, not counted.
show() {
  local title=$1 path=$2 filter=${3:-}
  echo "-- $title"
  if [[ -n $filter ]]; then
    "$GH" api "$path" --jq "$filter" 2>&1 || true
  else
    "$GH" api "$path" 2>&1 || true
  fi
}

before() {
  call PUT "repos/$repo/private-vulnerability-reporting"
  # Dependabot's alerts and the dependency graph, then its security updates.
  call PUT "repos/$repo/vulnerability-alerts"
  call PUT "repos/$repo/automated-security-fixes"
  # Push protection is set on by name, never left to a default.
  call PATCH "repos/$repo" "$(jq -c '{
    description,
    homepage: .website,
    has_wiki: false,
    has_projects: false,
    security_and_analysis: {
      secret_scanning: { status: "enabled" },
      secret_scanning_push_protection: { status: "enabled" }
    }
  }' <<<"$entry")"
  call PUT "repos/$repo/topics" "$(jq -c '{ names: .topics }' <<<"$entry")"
  call PUT "repos/$repo/actions/permissions/workflow" \
    '{"default_workflow_permissions":"read","can_approve_pull_request_reviews":false}'
  # Nobody from outside runs a workflow unasked: a fork's pull request brings its own copies of them.
  call PUT "repos/$repo/actions/permissions/fork-pr-contributor-approval" \
    '{"approval_policy":"all_external_contributors"}'

  echo
  echo "== State of $repo"
  show "private vulnerability reporting" "repos/$repo/private-vulnerability-reporting"
  echo "-- Dependabot alerts and the dependency graph"
  # This one answers with no body: success is on, and "Not Found" is off.
  if ! "$GH" api "repos/$repo/vulnerability-alerts" 2>&1; then
    echo "off, or it could not be read"
  elif ! dry; then
    echo "on"
  fi
  show "Dependabot security updates" "repos/$repo/automated-security-fixes"
  show "the repository, with secret scanning and push protection" "repos/$repo" \
    '{security_and_analysis, has_wiki, has_projects, description, homepage}'
  show "topics" "repos/$repo/topics"
  show "the Actions token" "repos/$repo/actions/permissions/workflow"
  show "approval for the workflows of a fork's pull request" \
    "repos/$repo/actions/permissions/fork-pr-contributor-approval"
}

# ruleset <json body>: replaces the repository's ruleset of that name, or makes it.
ruleset() {
  local body=$1 title id=""
  title=$(jq -r .name <<<"$body")
  local list="repos/$repo/rulesets?includes_parents=false&per_page=100"
  local filter=".[] | select(.name == \"$title\") | .id"
  if dry; then
    "$GH" api "$list" --jq "$filter"
    echo "   (the dry run finds none, so it shows the POST; one that is there gets a PUT to rulesets/<id>)"
  elif ! id=$("$GH" api "$list" --paginate --jq "$filter"); then
    # Not knowing whether it is there, it makes none: that could leave two.
    fail "looking for the ruleset \"$title\""
    return
  fi
  if [[ -z $id ]]; then
    call POST "repos/$repo/rulesets" "$body"
  elif [[ $id =~ ^[0-9]+$ ]]; then
    call PUT "repos/$repo/rulesets/$id" "$body"
  else
    fail "more than one ruleset is named \"$title\": delete the extra ones, then run this again"
  fi
}

after() {
  # CodeQL's default setup. There is no CodeQL workflow in the repository: default setup would override one.
  call PATCH "repos/$repo/code-scanning/default-setup" \
    "$(jq -c '{ state: "configured", query_suite: "default", languages }' <<<"$entry")"

  # No approving review is asked for, since one person maintains the repository.
  ruleset "$(jq -c '{
    name: "main and dev",
    target: "branch",
    enforcement: "active",
    bypass_actors: [],
    conditions: { ref_name: { include: ["refs/heads/main", "refs/heads/dev"], exclude: [] } },
    rules: [
      { type: "deletion" },
      { type: "non_fast_forward" },
      { type: "pull_request", parameters: {
          dismiss_stale_reviews_on_push: false,
          require_code_owner_review: false,
          require_last_push_approval: false,
          required_approving_review_count: 0,
          required_review_thread_resolution: false
      } },
      { type: "required_status_checks", parameters: {
          strict_required_status_checks_policy: false,
          required_status_checks: [.checks[] | { context: . }]
      } }
    ]
  }' <<<"$entry")"

  # A release tag cannot be moved or deleted. There is no `creation` rule: with nobody on the bypass list, it would stop
  # your own releases. `sdk-v*` is the tag the SDK's tarball hangs from in MOLDA's repository, whose address a toolkit's
  # lock holds. A rule on the tag says nothing of the files attached to its release.
  ruleset '{"name":"release tags","target":"tag","enforcement":"active","bypass_actors":[],"conditions":{"ref_name":{"include":["refs/tags/v*","refs/tags/sdk-v*"],"exclude":[]}},"rules":[{"type":"deletion"},{"type":"non_fast_forward"},{"type":"update"}]}'

  echo
  echo "== State of $repo"
  show "code scanning's default setup (GitHub applies it after a while: not-configured may just be early)" \
    "repos/$repo/code-scanning/default-setup"
  echo "-- rulesets"
  local list="repos/$repo/rulesets?includes_parents=false&per_page=100"
  local all id title others=""
  if dry; then
    "$GH" api "$list" --jq '.[] | "\(.id)\t\(.name)"'
    return
  fi
  if ! all=$("$GH" api "$list" --paginate --jq '.[] | "\(.id)\t\(.name)"'); then
    echo "they could not be read"
    return
  fi
  while IFS=$'\t' read -r id title; do
    [[ -n $id ]] || continue
    show "ruleset $id: $title" "repos/$repo/rulesets/$id" '{name, target, enforcement, bypass_actors, conditions, rules}'
    [[ $title == "main and dev" || $title == "release tags" ]] || others+="  $id  $title"$'\n'
  done <<<"$all"
  if [[ -n $others ]]; then
    echo
    echo "These rulesets were not made by this script, and it leaves them as they are. One that requires checks the"
    echo "repository no longer runs will block every pull request: delete or change it on GitHub."
    printf '%s' "$others"
  fi
}

dry && echo "Dry run: nothing is sent."
"$half"

if [[ $failed -gt 0 ]]; then
  echo >&2
  if [[ $failed -eq 1 ]]; then echo "1 call failed: see FAILED above" >&2; else echo "$failed calls failed: see FAILED above" >&2; fi
  exit 1
fi
