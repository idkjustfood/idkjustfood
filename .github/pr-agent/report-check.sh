#!/usr/bin/env bash
# Shows one check of the PR agent: prints its report, sets a commit status on the pull
# request's head commit and fails the step unless the check is clean. See docs/pr-agent.md.
#
# Usage: report-check.sh review|security|compliance|blast_radius
# Environment: GH_TOKEN, REPO, HEAD_SHA, RUN_URL, RESULT (agent JSON), SUBAGENTS, CHECK_JOB.
set -euo pipefail

check="$1"
case "${check}" in
  review)
    title='Review'; agent='pr-review'
    ok='.verdict == "ready"'
    text='"Verdict: \(.verdict)"' ;;
  security)
    title='Security'; agent='pr-security'
    ok='.ran == true and .finding_count == 0'
    text='if .ran then "Findings: \(.finding_count)" else "The security review did not run" end' ;;
  compliance)
    title='Compliance'; agent='pr-compliance'
    ok='[.personal_data, .licenses, .secrets] | all(. == "pass")'
    text='"Personal data: \(.personal_data), licenses: \(.licenses), secrets: \(.secrets)"' ;;
  blast_radius)
    title='Blast radius'; agent='pr-blast-radius'
    ok='.level == "low"'
    text='"Level: \(.level), score: \(.score)"' ;;
  *)
    echo "::error::Unknown check '${check}'."
    exit 2 ;;
esac

# A result counts only if the agent job finished and that subagent was really started.
entry=$(jq -c --arg c "${check}" '.checks[$c] | select(type == "object" and (.report | type == "string"))' \
  <<< "${RESULT:-null}" 2>/dev/null || true)
if [ "${CHECK_JOB}" != success ] || [ -z "${entry}" ] || [[ ",${SUBAGENTS:-}," != *",${agent},"* ]]; then
  state=error
  description='The check could not finish'
else
  if jq -e "${ok}" <<< "${entry}" > /dev/null; then state=success; else state=failure; fi
  description=$(jq -r "${text}" <<< "${entry}")
  # The report quotes the pull request: stop the runner from reading workflow commands in it.
  stop="stop-$(openssl rand -hex 16)"
  echo "::stop-commands::${stop}"
  jq -r .report <<< "${entry}"
  echo "::${stop}::"
fi

gh api -X POST "repos/${REPO}/statuses/${HEAD_SHA}" \
  -f state="${state}" -f context="PR agent / ${title}" \
  -f description="${description:0:140}" -f target_url="${RUN_URL}" > /dev/null

echo "${title}: ${description}"
[ "${state}" = success ]
