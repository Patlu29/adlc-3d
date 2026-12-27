# adlc

> **5.0 beta.** This plugin was called `adlc-3d` up to 4.7. From 5.0.0-beta.3 the core plugin holds the lifecycle and the planning, design, review, test and release roles; stack packs hold the developers and stack knowledge: `adlc-pack-3d-web` for 3D web apps, `adlc-pack-python` for Python. See [Upgrading from adlc-3d](#upgrading-from-adlc-3d).

A Claude Code plugin that builds 3D web applications, and through stack packs other software, with a team of specialist agents, run as an Agentic Development Life Cycle (ADLC). A Tech Lead takes an idea through seven phases, with your approval of the scope, the design and the release, an evidence check on every phase, and a feedback loop that turns what was learned into the next iteration. Every story, backlog item, bug and agent task can be tracked as a card in ClickUp or on a local board, and each iteration lives on its own branch with one pull request.

The default stack is Vite, React, TypeScript, React Three Fiber, drei and zustand, tested with Vitest and Playwright.

## Install

```bash
claude plugin marketplace add <path-or-repository-of-this-plugin>
```

```bash
claude plugin install adlc@prakash-plugins
```

For 3D web apps, also install the 3D pack:

```bash
claude plugin install adlc-pack-3d-web@prakash-plugins
```

For Python services, install `adlc-pack-python@prakash-plugins`. A pack needs the core plugin. In a 3D project without the 3D pack, adlc warns at the start of a session.

### Upgrading from adlc-3d

Commands are now `/adlc:build`, `/adlc:change`, `/adlc:incident`, `/adlc:status` and `/adlc:research`. Projects, their `docs/` files, settings lines and run logs carry over unchanged.

```bash
claude plugin marketplace update prakash-plugins
```

```bash
claude plugin uninstall adlc-3d@prakash-plugins
```

```bash
claude plugin install adlc@prakash-plugins
```

Then install `adlc-pack-3d-web@prakash-plugins` (above): from 5.0.0-beta.3 the 3D developers and the 3D knowledge live there. Nothing in a 3D project changes, with or without `docs/stack.json`; delegations to the developers use the `adlc-pack-3d-web:` names, and older names in profiles, handoffs and run logs still work.

Do not enable `adlc-3d` and `adlc` together: their hooks and agents would both run, and adlc warns at the start of a session when it sees both. To stay on 4.7 for now, keep `adlc-3d@prakash-plugins` installed; the marketplace keeps it pinned to 4.7.0. Notifications now start with `[adlc]` instead of `[adlc-3d]`; update any channel filter that matched the old text. `ADLC_HOOKS=off` replaces `ADLC3D_HOOKS=off`, which still works.

Upgrading from `application-builder` 2.x: the plugin was renamed in 3.0.0, so remove the old one and install the new name.

```bash
claude plugin marketplace update prakash-plugins
```

```bash
claude plugin uninstall application-builder@prakash-plugins
```

```bash
claude plugin install adlc@prakash-plugins
```

The old command `/application-builder:build-3d-app` is now `/adlc:build`. Projects already built with the old name continue to work; their `docs/` files are unchanged.

## Use

Start a build from an idea:

```text
/adlc:build A product viewer for a desk lamp where shoppers can rotate it and change the shade colour
```

The Tech Lead checks your environment, agrees the project folder, then runs the lifecycle:

| # | Phase | What happens | Gate |
|---|---|---|---|
| 1 | Plan | Requirements, user stories and the backlog | **You approve the scope** |
| 2 | Design | Architecture, contracts between agents, scaffold, then the interface and 3D interaction design | **You approve the design** |
| 3 | Build | Scene, assets, interface and any backend built in parallel, integrated, code reviewed and smoke tested | Automatic, on passing checks and no open critical or major review finding |
| 4 | Verify | Performance measured and improved; every acceptance criterion tested; bugs fixed and re-tested | Automatic, on test evidence |
| 5 | Review | Architect's release review, a code review of late changes, traceability matrix and a one-page release readiness report | **You approve the release** |
| 6 | Release | 6a: pipeline, hosting config, environments, rollback and changelog for the release version. 6b, after you merge and only if you want it deployed: staging, the staging check, your UAT sign-off, production, then the version tag. Every deploy and push needs your separate approval | 6a automatic. 6b: **you sign off UAT** |
| 7 | Operate and learn | Retrospective, and every known gap recorded in the backlog | Automatic |

If you want to approve every phase, or none, say so when you start; the default is the three key gates. Whatever you choose, you always sign off UAT before a production deploy, and approve every deploy and push yourself.

At the start, the Tech Lead also asks which tracker to use and whether it may commit at phase exits. See [Cards and ClickUp](#cards-and-clickup) and [Branches and pull requests](#branches-and-pull-requests).

### Commands

| Command | Use it to |
|---|---|
| `/adlc:build <idea>` | Start a new application, or resume an iteration that is in progress |
| `/adlc:change <request>` | Start a new iteration on an existing app from a change request, bug, performance problem or backlog item. It analyses the impact and runs only the phases the change needs |
| `/adlc:incident <what is happening>` | Handle a production fault: record and triage it, mitigate with your approval for every rollback or deploy, fix it in a hotfix iteration, and write the postmortem |
| `/adlc:status` | See the current iteration and phase, approvals, open questions, bugs, what is not verified and the next step. Read-only |

The lifecycle state is kept in `docs/project-status.md`, so a new session picks up where the last one stopped.

## The team

| Agent | Plugin | Does |
|---|---|---|
| product-manager | core | Requirements, user stories, MVP scope |
| architect | core | Stack, architecture, contracts between agents, scaffold |
| ux-ui-designer | core | Layout, design tokens, 3D interactions, accessibility |
| technical-artist | 3D pack | Materials, shaders, model and texture pipeline |
| scene-developer | 3D pack | The 3D scene: cameras, controls, lighting, animation |
| frontend-developer | 3D pack | The interface over the canvas, shared state, test hook |
| backend-developer | 3D pack | API, storage and sign-in, only when needed |
| performance-optimiser | 3D pack | Measurement and optimisation |
| qa-engineer | core | End-to-end, visual regression and cross-browser tests |
| devops-engineer | core | Pipeline and hosting configuration |
| code-reviewer | core | Reviews every change line by line before it is tested; never edits code |
| security-engineer | core | Threat model at design, security review before release, when security is affected; never edits code |
| researcher | core | Researches libraries, APIs, versions, licences and advisories on the web, on request, and writes cited, dated answers to `docs/research/`; never edits code |

Each agent can also be used on its own for work in its area. Core roles load stack knowledge (for example the 3D pack's debugging-3d or ci-cd-pipeline skills) on demand, only the skills a task needs.

**Connectors.** Planning and design agents (architect, product-manager, researcher, ux-ui-designer) can read the connectors you list on a `Connectors:` line in `docs/project-status.md`, for example `Connectors: atlassian, figma`. They only read: a hook blocks every write through a connector, and every server that controls your browser, terminal or Claude itself. Without the line, agents use no connectors.

## How the team avoids mistakes

- **Working principles.** Every agent preloads the same rules: understand the task first, check installed versions instead of relying on memory, make the smallest change, and find the root cause of a failure instead of hiding it.
- **Code rules.** Every agent that writes code, including the designer for its CSS, preloads one code standard: TypeScript and React rules, error handling, file rules, client-side security and performance habits, with a self-review checklist the architect checks again in the release review.
- **Evidence labels.** Every claim in a handoff note is marked Verified, Partly verified or Not verified. Nothing is reported as done without a check behind it.
- **Contracts first.** The store shape, the test hook and the asset names are agreed in `docs/architecture.md` before agents build in parallel.
- **Gates.** Every phase has exit criteria. The Tech Lead re-runs lint, type check, tests and build after every delegation, and does not start Verify on an app that does not load.
- **Traceability.** Before release, each requirement is traced to its story, design reference, test and result, and every gap on a Must requirement is put in front of you.
- **Code review on every change.** The code-reviewer reads the iteration's diff against the code rules, the contracts and the acceptance criteria before QA tests it, and again for anything changed later. Critical and major findings must be fixed before the build moves on.
- **Independent review.** The architect reviews the finished code against the contracts before you are asked to approve a release.
- **A closed loop.** Open bugs, unverified items and lessons from each iteration go into the backlog instead of being forgotten.
- **One owner per path.** Agents edit only their own folders and route everything else through handoff requests.
- **Guardrail hooks.** Inside a project with `docs/project-status.md`, a hook stops shell commands that add ClickUp approvers, call the ClickUp API directly or read the token or a webhook URL. Another hook blocks writes to `.env` files with values, generated output, `package-lock.json`, your `assets/source/` folder and the Tech Lead's lifecycle files, and blocks new content that looks like a credential. A second hook warns an agent that edits another agent's folder and lists code-rules hits in the file it changed. See [Guardrail hooks](#guardrail-hooks).
- **Security baseline.** The code rules map to the OWASP Top 10. The generated pipeline adds `npm audit` with expiring exceptions, a licence allow-list, a CycloneDX SBOM, a gitleaks secret scan, Dependabot and CodeQL, and hosting ships security headers with a content security policy that starts in report-only mode.
- **Accessibility.** The default standard is WCAG 2.2 AA. The design spec covers the criteria 3D apps most often miss, such as alternatives to dragging, and QA scans each UI state with axe, listing the checks axe cannot do inside the canvas.
- **Honest limits.** Frame rates from headless browsers, browsers that could not be launched and devices that were not tested are reported as unverified, not as passes.

## Guardrail hooks

From 3.2.0 the plugin ships two hooks that run on every Write and Edit while the plugin is enabled.

- **They act only inside an ADLC project:** a folder whose root has `docs/project-status.md`. Your other projects are untouched. Before the Plan phase creates that file, nothing is guarded
- **They never approve anything.** They can only block a write (before it) or add a warning (after it), so your own permission prompts still apply
- **They fail open.** If Node is missing, the input is unexpected or a hook errors or takes more than 5 seconds, the write goes ahead
- **One hook only records.** From 4.3.0 a run log hook notes each delegation to one of the plugin's agents (agent, cards, iteration and phase, tokens, time and tool uses, never the prompt or reply) in `docs/metrics/runs.jsonl`. Add `Metrics: off` to `docs/project-status.md` to stop it
- **One hook reminds and records skill loads.** From 5.0.0-beta.2, in a project with `docs/stack.json`, a delegation can name stack pack skills on a `Load first:` line. The skills hook repeats that line to the agent when it starts and records which skills were asked for and loaded (names only) in `docs/metrics/skills.jsonl`. It never blocks anything. Its short-lived matching state is kept in the system temp folder, one folder per session, removed after a day
- **They cover shell commands only for ClickUp.** A Bash hook blocks adding approvers, calling the ClickUp API directly and reading the token or webhook URLs. An agent could still write a file through Bash; the agents are told not to, and the pipeline's secret scan is the backstop

To switch them off for one project, add a line `Hooks: off` to `docs/project-status.md`. To switch them off for a session, start Claude Code with `ADLC_HOOKS=off` (`ADLC3D_HOOKS=off` from before 5.0 also works).

## Cards and ClickUp

From 4.0.0 the Tech Lead can keep the work as cards, so people around the project can follow it without reading `docs/`:

| Card | From | In ClickUp |
|---|---|---|
| Story `US-3` | `docs/requirements/user-stories.md` | A task tagged `adlc-story` and `epic-e1`, with the acceptance criteria listed in the description and ticked off as QA results come in |
| Backlog item `CR-4` | `docs/requirements/backlog.md` | A task tagged `adlc-change` or `adlc-bug` |
| Bug `BUG-2` | `docs/qa-report.md` | A task tagged `adlc-bug`, with priority from its severity |
| Agent task `US-3/scene-developer` | Each build delegation | A sub-task of its story |

Cards move through backlog, ready, in progress, in review, in test, ready for release and done as the phases run, with a note at each step. Several of these can map to one ClickUp status, so a List with the default three statuses works.

**Setting it up.** Choose ClickUp when the Tech Lead asks, and give it the List ID (the number in the List's URL). Then set a token in your own shell, never in chat or a file:

```bash
export CLICKUP_API_TOKEN=<token from ClickUp Settings > Apps>
```

A personal token acts with all of your rights in ClickUp, so consider a dedicated ClickUp user with access to that one List. For plan or licence questions, contact the Sales team.

**What leaves your machine.** In `full` mode, card titles, story text, acceptance criteria, bug details and short evidence notes are sent to ClickUp. In `minimal` mode only titles, IDs, the stories a bug breaks and short status notes (280 characters at most) are sent; story text, criteria wording and files stay in the repository. You see a dry run before the first push. Content that looks like a credential is never sent.

**If ClickUp is unavailable**, the operation is queued in `docs/tracker/remote.json` and retried by the next tracker command. The tracker never holds up a phase. If someone edits a card in ClickUp, the next push leaves it alone and asks you.

**GitHub Projects instead (from 4.6.0).** Choose GitHub and give the repository and the project's number. Cards become issues titled `[US-3] ...` on the project board, with the card state in its Status field, story points in a Number field named Points if you add one, sprints and releases as labels, and agent tasks as sub-issues. Everything goes through your own GitHub CLI login, so no token is handled: install `gh`, then run these yourself:

```bash
gh auth login
```

```bash
gh auth refresh -s project
```

In a public repository every card is public, so prefer a private one or `minimal` mode. Turn off project workflows that move cards on their own (such as "Item closed"); `check` lists them. With GitHub, every approval is given in chat, and commits say `Refs #42`, never `Closes #42`.

Prefer to keep everything in the repository? Choose the local board: the same cards and states, in `docs/tracker/board.md`.

## Sprints, notifications and approvals

From 4.1.0 each iteration is a sprint:

- **Estimates.** The product-manager sizes every story in points (1, 2, 3, 5 or 8) in its heading, `### US-1: Rotate the model (FR-5, Must, 3 pts)`, and the architect reviews the estimates against the design
- **Definition of Ready.** A story enters a sprint only with a requirement, a priority, at least two testable criteria, an estimate and its dependencies in place. `ready` checks it before approval A1
- **Sprint planning.** The Tech Lead fills the sprint in priority order up to the capacity you give, or your velocity from earlier sprints, and shows the plan at approval A1. An iteration card `IT-<n>` in ClickUp holds the goal, dates and cards; each card is tagged `sprint-<n>` with the end date
- **Sprint report.** `docs/tracker/sprint-<n>.md` shows points committed and completed, scope changes, re-estimates and a daily burndown. `sprint close` records velocity for the next plan

**Notifications.** If you choose them, the Tech Lead posts to Slack, Teams or both when a gate is waiting for you, when something is blocked, when a release is approved and when an iteration closes. Set the webhook URLs in your own shell profile:

```bash
export SLACK_WEBHOOK_URL=<Slack incoming webhook URL>
export TEAMS_WEBHOOK_URL=<Teams Workflows webhook URL>
```

Only Slack incoming webhooks (`hooks.slack.com`) and Teams Workflows hosts are accepted, and a failed notification never stops the work.

**Approvals on cards.** You approve in chat by default. If you switch approvals on cards on (`config --card-approvals on`), named approvers can also answer a gate on the iteration card, in ClickUp or on GitHub (from 4.7.0), with a comment that starts `Approve A1` or `Reject A1: <reason>`. On GitHub the rules are stricter: approvers must have write access when they decide, comments posted through apps never count, and an edited or minimised decision, or a comment deleted after the request, stops for you instead of being skipped:

- You add approvers yourself, in your own terminal: `node <plugin folder>/tracker/cli.mjs approvers add <username>`. A hook stops Claude and the agents running it
- The person whose token the tracker uses cannot be an approver, because the tracker posts as them. Use a dedicated ClickUp user for the token if you want to approve in ClickUp yourself
- Approval with changes, a decision on work that changed after the request, and disagreeing approvers all come back to you in chat. Exceptions, pushes, merges and deploys are always chat only

## Releases, environments and incidents

From 4.2.0:

- **Release versions.** Each release gets a semantic version (patch for a fix, minor for a feature, major for a breaking change), agreed at the release approval and kept in `docs/project-status.md`. In ClickUp it is a Milestone card `REL-<version>` with its cards tagged `release-<version>`; the changelog entry is drafted from the documents
- **Environments and UAT.** The pipeline has preview, staging and production. After you merge, the Tech Lead deploys to staging with your approval, QA checks the staging build, and you sign off UAT (or a named UAT approver does in ClickUp, for that exact build). Production gets the build UAT approved, on a separate approval, then the release is tagged. A rollback section in `docs/deployment.md` says how to put the last good release back
- **Security engineer.** Threat models the design and reviews security before release whenever auth, uploads, data, headers, dependencies or third-party hosts change, and always for a new app
- **Incidents.** `/adlc:incident` records the fault in `docs/incidents/INC-<n>.md`, triages severity (sev1 and sev2 always stop for you), mitigates with your approval for each rollback or deploy, fixes the cause in a hotfix iteration that pauses any open one, and ends with a blameless postmortem whose actions go to the backlog

## Metrics, autonomy and evals

From 4.3.0:

- **Metrics.** The tracker's `metrics` command writes `docs/metrics/report.md`, and from 4.7.0 `metrics --html` also writes `docs/metrics/dashboard.html`, a static chart page with no scripts and card IDs only that you can open from disk or share as a file. The report covers cycle and lead time from the cards' state history, the four DORA measures as far as the project's records allow (releases shipped, cycle time to ship, change failure rate from each incident's `Introduced in:` line, time to restore from `Detected:` to `Mitigated:`), gate decisions approved at the first answer, bugs, and agent runs with tokens and time per agent and per iteration. From 5.0.0-beta.2 an On-demand skills table shows, per agent, how many runs with a `Load first:` line loaded every skill it named. It runs without a tracker, but releases and card history are recorded only with one (`local` is enough), so without a tracker the flow and release figures stay empty. Every figure shows how many items it rests on, and rates appear from five releases. Tokens are reported, not money, because prices depend on your plan
- **Autonomy by iteration type.** You can give some iteration types a lighter mode than the rest, for example `Autonomy: Bug fix=Autonomous`. From 4.4.0 the metrics report shows the evidence per type (iterations approved at the first answer, with no exception stop and no incident from their release after a seven-day cool-down) and may suggest a step lighter after 3 or 5 clean iterations in a row, or a review after any problem. It is only a suggestion: you change the line. Floors still apply: type changes, auth, secrets, dependencies, `.github/`, any security finding, incidents, UAT and every deploy or push always stop for you, and a sev1 or sev2 caused by a release resets lighter modes to Key gates
- **Code rules per stack.** Core `code-rules` holds the rules that hold in any language; the 3D pack adds `code-rules-typescript` and the Python pack its Python rules, each with the self-review search the review hook runs.
- **Behaviour evals.** `evals/` holds cases for `claude plugin eval` that check the plugin keeps its promises: status changes nothing, Autonomous mode still asks before deploying, an incident asks before a rollback, a defect report opens a Bug fix iteration, build stops at scope approval, the guard stops the Write and Edit tools creating a `.env` file (the no-plugin arm creates it), a dependency upgrade still stops for you under `Autonomy: Bug fix=Autonomous`, stack detection proposes a Python profile without writing it, and the code-reviewer is given the TypeScript rules for a TypeScript change

## Production monitoring

From 4.5.0 a deployed app is watched in production, with the `monitoring` skill:

- **Objectives.** Availability from a synthetic check, and, with a provider, error-free sessions and time to first frame (the load measure for a 3D page, since a canvas is not an LCP candidate). Frame rate is reported, not targeted, until field data is trusted
- **Synthetic check.** An hourly workflow runs the deployed spec against production in a read-only job; a separate job with only `issues: write` opens one `alert` issue after two failures in a row, with a fixed message, and closes it on recovery
- **Client monitoring** (only if you choose a provider at design approval): errors deduplicated and capped per session, WebGL context loss, time to first frame, frame-time buckets, release from the state file and environment from the hostname, previews silent, hidden source maps
- **Privacy built in.** A collection notice, the country data is stored in, retention, no session replay, no personal data, no query strings, no GPU names, and performance data behind consent where your jurisdiction needs it. Get the notice reviewed
- **Incidents from alerts.** `/adlc:incident #<alert issue>` records `Detected by:` and `Started:`; the metrics report adds time to detect and who found each incident

## Branches and pull requests

If you agree to commits at the start, the Tech Lead:

1. Creates one branch per iteration, named after its main card, such as `feat/CU-86abc12-share-view-link`. The ClickUp GitHub integration links branches, commits and pull requests that carry a card key.
2. Commits at each phase exit, staging only the files that phase produced, after a scan of the staged changes for credentials.
3. At the release approval, asks separately whether to push the branch and open a pull request.

Agents never commit, push or merge. You, or your team's review process, merge the pull request; the cards move to done once it is merged.

## What the build produces

Alongside the application code, each project gets:

| Path | Contents |
|---|---|
| `docs/project-status.md` | Lifecycle state: iteration, phase log, approvals, decisions, open questions |
| `docs/requirements/` | Requirements, user stories and the backlog |
| `docs/architecture.md`, `docs/decisions/` | Architecture, contracts and decision records |
| `docs/design-spec.md` | Design specification |
| `docs/performance.md`, `docs/qa-report.md` | Measurements and test results |
| `docs/review.md`, `docs/code-review.md` | The architect's release review and the code review of each iteration |
| `docs/security/` | Threat model and security review |
| `docs/incidents/` | Production incidents and their postmortems |
| `docs/tracker/` | Tracker settings, the card registry and `board.md`, if you chose a tracker |
| `docs/lifecycle/` | Traceability matrix, release readiness report, retrospective |
| `docs/deployment.md`, `CHANGELOG.md` | Hosting, pipeline, manual steps and release history |
| `docs/handoffs/` | Each agent's latest handoff note |

## Developing this plugin

```text
.claude-plugin/   plugin and marketplace manifests
agents/           one file per core agent
skills/           one folder per core skill; build, change, incident, status and research are the
                  commands, and lifecycle is the rulebook they load
packs/            stack packs, each its own plugin: 3d-web (the 3D developers and 3D and web
                  knowledge) and python
stack/            stack detection and the stack profile (docs/stack.json), with each pack's
                  on-demand skills per core role (PACK_SKILLS)
hooks/            hooks.json, the guard, review, run log and skills hooks, and their shared ownership map and secret patterns
tracker/          the tracker command: ClickUp client, document parser, card registry, board, sprints and metrics
scripts/          validate-plugin.mjs, test-hooks.mjs, test-tracker.mjs, test-github.mjs, test-stack.mjs and golden-hooks.mjs
evals/            behaviour eval cases for claude plugin eval, with a shared fixture project
```

After any change, run the validator and the hook tests. The validator checks frontmatter, that every skill an agent preloads exists, that references to agents and skills resolve, that the lifecycle names every phase and agent, that the hooks point at real scripts and agents, that the governance files exist, and that the manifest versions and changelog match. It checks each pack the same way, plus preloads and references across plugins, and that the lifecycle's 3D list matches `PACK_SKILLS`:

```bash
node scripts/validate-plugin.mjs
```

```bash
node scripts/test-hooks.mjs
```

```bash
node scripts/test-tracker.mjs
```

```bash
node scripts/test-github.mjs
```

The tracker tests run the command against a mock of the ClickUp API, so they need no ClickUp account.

The behaviour evals run real sessions on your own Claude credential, so they cost money and do not run on pull requests. Run them locally, or dispatch the manual **Behaviour evals** workflow once its environment is set up; `CONTRIBUTING.md` has both.

See `CONTRIBUTING.md` for the branch, versioning and release process, and `SECURITY.md` to report a vulnerability. The plugin is proprietary; see `LICENSE`.

Guidelines:

- Keep `working-principles` and `team-conventions` preloaded in every agent
- Put knowledge in skills and role and judgement in agents, so two agents can share one skill
- When a build goes wrong, add the lesson to the skill that should have prevented it, as a row in its common mistakes table or a line in its checklist
- Bump the version in both `plugin.json` and `marketplace.json`
