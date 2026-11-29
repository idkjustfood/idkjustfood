# PR agent

Every pull request is checked by CI and then by Claude, which can squash-merge a low-risk change
without a human. This is tooling for this repository only. A self-hosted install does not need it.

## Flow

```mermaid
flowchart LR
  PR["Pull request"] --> CI["Pipeline: lint, test, build"]
  CI -->|all passed| A["PR agent: review, security, compliance, blast radius"]
  A -->|all clean and low risk| M["Squash merge"]
  A -->|otherwise| H["Label needs-human-review"]
```

What happens to a pull request, from `.github/workflows/ci.yml` and `pr-agent.yml`.

The agents are in `.claude/agents/`. A coordinator starts four of them, and each runs one skill from
`.claude/skills/`.

## When it merges

All of these must hold. Otherwise the pull request gets a comment and the `needs-human-review` label.

- The review against the linked ticket (`Closes #n`) is `ready`.
- The security review has no findings.
- Personal data, licenses and secrets pass.
- The blast radius is `low`, and no critical path from the risk policy changed.
- All four checks ran, and the pull request is open, not a draft, unchanged since the checks, and its
  title names no AI tool.

Pull requests from forks are skipped.

## Where the results show

- **On the pull request:** four commit statuses, `PR agent / Review`, `Security`, `Compliance` and
  `Blast radius`. They are pending while the agent runs.
- **In the workflow run:** the job `Report, comment and merge` has one step per check, with its report.
  A step fails when its check is not clean, so a pull request that needs a human shows a red run.
- **As a comment:** the decision and all four reports.

A run started by `workflow_run` is not listed among the pull request's own checks, which is why the
workflow sets the statuses itself.

## Setup

| Setting | Kind | Meaning |
| --- | --- | --- |
| `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY` | secret | Sign-in for Claude. One is required. |
| `PR_AGENT_MODEL` | variable | Model ID. Default `claude-sonnet-5-5`. |
| `PR_AGENT_MAX_BUDGET_USD` | variable | Spending limit per run. Default `10`. |

The PR agent and its agents are read from the base branch, so a change to them takes effect only
after it is on `main`. The pull request that first adds the workflow shows only the pipeline.

## Policies

`.claude/skills/blast-radius/policies/risk-policy.yml` and
`.claude/skills/compliance/policies/compliance-policy.yml` set what counts as risky. Only a human
changes them. `.github/CODEOWNERS` names the approver, which GitHub enforces only when branch
protection requires a code owner review.
