#!/bin/bash
# Run a ticket's verification gate on GitHub's runners instead of this Mac (#240, backend #664).
#
# Usage, from the ticket's worktree after committing:
#   scripts/agents/cloud-gate.sh "<vitest args>" ["<playwright args>" ["<http args>" ["yes"]]]
#   e.g. scripts/agents/cloud-gate.sh "components/money/forwards lib/api/payments" "tests/e2e/money/forwards.spec.ts"
#        scripts/agents/cloud-gate.sh "" "tests/e2e/routes.spec.ts -g settings"     # e2e only
#        scripts/agents/cloud-gate.sh "" "" "tests/e2e/http/masters.spec.ts"         # http e2e on the real backend
#        scripts/agents/cloud-gate.sh "" "" "" yes                                    # CI's smoke job vs the baseline (#426)
#
# The gate (.github/workflows/agent-gate.yml) runs: pnpm typecheck, lint, check:wording, check:strings,
# check:catalogues, api:check, then `pnpm vitest run <vitest args>` and, if given, `pnpm e2e <playwright args>`
# in mock mode (desktop + phone) and `pnpm e2e:http <http args>` against backend `dev` (migrated, demo seed, fake
# providers; the same stack as CI's `smoke` job). Prints the run URL, then PASSED, or FAILED with the failed steps' log tail.
# Exit code = gate result.
#
# How: pushes HEAD plus one empty commit (message "gate: <vitest args>" and "e2e: <playwright args>") to
# gate/<branch>-<sha7>-<time>, watches the run, and deletes that branch afterwards. The ticket branch itself is
# neither changed nor pushed. Uncommitted changes are not tested, so the script refuses to run with any.
set -euo pipefail

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "cloud-gate: commit your changes first (the gate tests the committed HEAD)" >&2
  exit 2
fi

vitest="${1:-}"
e2e="${2:-}"
http="${3:-}"
smoke="${4:-}"   # only the exact value "yes" also runs CI's smoke job (http smoke as owner and viewer, compare with the baseline)
[ "$smoke" = yes ] || smoke=""
message="gate: ${vitest}"
if [ -n "$e2e" ]; then message="${message}"$'\n'"e2e: ${e2e}"; fi
if [ -n "$http" ]; then message="${message}"$'\n'"http: ${http}"; fi
if [ "$smoke" = yes ]; then message="${message}"$'\n'"smoke: ${smoke}"; fi

sha=$(git rev-parse HEAD)
slug=$(git rev-parse --abbrev-ref HEAD | tr '/' '-')
gate="gate/${slug}-${sha:0:7}-$(date +%s)"
commit=$(git commit-tree "HEAD^{tree}" -p HEAD -m "$message")

# GitHub answers every new branch with a "create a pull request" hint on stderr: drop that, keep real errors.
git push -q origin "${commit}:refs/heads/${gate}" 2> >(grep -v '^remote:' >&2)
trap 'git push -q origin --delete "$gate" >/dev/null 2>&1 || true' EXIT

# Polling is deliberately slow: every orchestrator and builder shares one token's 5,000 REST calls an hour, and
# 20-second `gh run watch` loops from ~10 gates drained it on 2026-12-09 (s15b). API errors (rate limit, network)
# are retried, never read as a failed gate.
id=""
for _ in $(seq 1 60); do
  # By branch, not --workflow: gh resolves a workflow name only from the default branch (main).
  id=$(gh run list --branch "$gate" --limit 5 --json databaseId,workflowName \
    --jq '[.[] | select(.workflowName == "agent-gate")][0].databaseId // empty' 2>/dev/null || true)
  [ -n "$id" ] && break
  sleep 30
done
if [ -z "$id" ]; then echo "cloud-gate: no run started for $gate" >&2; exit 3; fi

url="https://github.com/$(gh repo view --json nameWithOwner --jq .nameWithOwner)/actions/runs/${id}"
echo "cloud-gate: running ${url} (vitest: ${vitest:-none}; e2e: ${e2e:-none}; http: ${http:-none}; smoke: ${smoke:-none})"
sleep 120
result=""
while :; do
  # One REST call per minute; "completed <conclusion>" when done, nothing while running or on an API error.
  result=$(gh run view "$id" --json status,conclusion --jq 'select(.status == "completed") | .conclusion' 2>/dev/null || true)
  [ -n "$result" ] && break
  sleep 60
done
if [ "$result" = "success" ]; then
  echo "cloud-gate: PASSED ${url}"
  exit 0
fi
gh run view "$id" --log-failed 2>/dev/null | tail -150 || true
echo "cloud-gate: FAILED ${url}"
exit 1
