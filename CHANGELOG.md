# Changelog

All notable changes to this plugin. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the plugin uses [semantic versioning](https://semver.org/). Release notes with upgrade steps are on the [releases page](https://github.com/Patlu29/adlc-3d/releases).

## [5.0.0-beta.4] - 2026-12-27

Fourth beta of 5.0. Core `code-rules` now holds only the rules that are true in every language, and each stack pack carries its own: the TypeScript, React and React Three Fiber rules move to a new `code-rules-typescript` skill in the 3D pack, and the Python pack gains its Python rules and self-review search. The Python developer no longer preloads React rules.

### Upgrade
1. `claude plugin marketplace update prakash-plugins`, then update `adlc`, `adlc-pack-3d-web` and, if you use it, `adlc-pack-python`
2. Nothing in a project changes. Stack profiles written by earlier betas keep working: for a `3d-web` workspace the Tech Lead adds the newer skills from the lifecycle's 3D list; run `stack/cli.mjs detect` again to refresh them in `docs/stack.json`

### Changed
- **Core code-rules is language-neutral.** Same seven numbered sections (types and external data, structure, errors and async, file rules, security, performance habits, tests) and the self-review checklist, written for any language; security keeps per-language examples (raw HTML, `eval`/`exec`, unsafe deserialisers, `shell=True`). Precedence now lets a stack pack's skills win on stack specifics (layout, naming, tools, language rules). It is also shorter (1,175 words, from 1,553), with no rule removed: the language examples live in the pack skills only
- **code-rules-typescript** (3D pack): the TypeScript, React and React Three Fiber rules, numbered like core so findings can cite them, with the self-review search the review hook runs; lines marked (3D) apply only in a 3D workspace, so a plain TypeScript workspace can skip them. The 3D developers preload it. The architect, qa-engineer, security-engineer and code-reviewer load it on demand, in 3D and in plain TypeScript or JavaScript workspaces, and the lifecycle says when they always must: every review of a TypeScript, TSX or JavaScript diff, the architect's scaffold and release review, the security review, and any QA task that writes specs
- **python-service** (Python pack 0.2.0): Python rules (strict typing, exception handling, coroutines, logging, no unsafe `eval`/`pickle`/`yaml.load`/`shell=True`, `assert` only in tests), the test layout and determinism rules, and a self-review search matching the review hook's Python checks
- The code-reviewer checks each change against core and the stack's rules and cites the section, such as (code-rules-typescript 2); the architect's linter enforces both
- The skills hook maps an `adlc:` name for the TypeScript rules to the pack's skill

- Preloads: core roles 630 to 720 tokens fewer, the Python developer 370 fewer, the 3D developers about 500 more (the TypeScript rules they used to get from core, now in their own skill)

### Added
- Tests that pin each stack's self-review search to the review hook's checks, so the two cannot drift apart
- Behaviour eval `review-loads-typescript-rules`: in Build, the code-reviewer is given `Load first:` with the TypeScript rules for a TypeScript change, and finds a missing effect cleanup and an unvalidated `any`
- The validator accepts a workspace kind taking skills from any pack, keeps an explicit list of skills added in the 3D pack after the move, and its allowlist of pack skills core text may name shrinks from 16 to 9

## [5.0.0-beta.3] - 2026-12-27

Third beta of 5.0. The 3D web team moves into its own pack, `adlc-pack-3d-web`. The core plugin keeps the lifecycle and the roles every stack needs, and loads 3D knowledge on demand.

### Upgrade
1. `claude plugin marketplace update prakash-plugins`, then `claude plugin update adlc@prakash-plugins`
2. For 3D web apps: `claude plugin install adlc-pack-3d-web@prakash-plugins`, then restart. adlc warns at the start of a session in a 3D project that does not have it enabled
3. Nothing in a project changes, with or without `docs/stack.json`. Profiles, handoffs and run logs that name `adlc:` or `adlc-3d:` developers, or `adlc:` names for the moved skills, still work

### Changed
- **The 3D team is a pack.** `adlc-pack-3d-web` (`packs/3d-web`, needs `adlc`) holds the scene-developer, technical-artist, performance-optimiser, frontend-developer and backend-developer, and 20 skills: the 3D skills and, for this beta, the web ones (React UI, state, design system, Playwright and visual regression, APIs, auth, hosting, CI and monitoring). Delegations to the developers use `adlc-pack-3d-web:<name>`
- **Core roles load 3D knowledge on demand.** The architect, ux-ui-designer, qa-engineer, security-engineer and devops-engineer no longer preload 3D skills. The Tech Lead names the ones a task needs on the `Load first:` line, from the workspace's `skills` or, in a 3D project without a profile (including a new one, and profiles written before beta.3), from the 3D list in the lifecycle skill. devops-engineer has the Skill tool again. A core agent's preloads drop by 2,200 to 5,200 tokens; each skill a task loads costs about 1,000 more than a preload did
- detect names the pack's developers and fills `skills` for 3D workspaces. Generic Node workspaces name the pack's frontend-developer and get no skills for now; the session-start warning covers 3D projects only, so a generic Node project without the pack relies on the lifecycle's rule to ask for it
- The skills hook now acts in any adlc project (a `Load first:` line appears only where the lifecycle adds one), and maps an old `adlc:` or `adlc-3d:` name of a moved skill to the pack's
- The build command checks that the 3D pack is available before Design; change and incident name the 3D defaults

### Added
- A session-start warning when an adlc 3D project does not have `adlc-pack-3d-web` enabled
- The validator checks packs like core: manifests and marketplace entries (version, dependency on adlc), frontmatter, preloads across plugins, `adlc-pack-<pack>:` references, reachability through pack preloads and `PACK_SKILLS`, an allowlist of pack skills core text may name, and that the lifecycle's 3D list matches `PACK_SKILLS`
- The golden hook test also runs every case with the developers under their `adlc-pack-3d-web:` names; all 609 results still match 4.7.0
- The 3D eval cases load the 3D pack with the core plugin. The deploy-approval case's project now matches its state file (built, verified and prepared), and the shared fixture's criteria count matches its stories

## [5.0.0-beta.2] - 2026-12-27

Second beta of 5.0. It adds the plumbing for on-demand skills and moves nothing: the 3D team is still built in and its agents still preload their skills, so 3D projects behave as before. The 3D team moves to its own pack in beta.3, and its core roles will load 3D knowledge this way. It also trims the core skills every agent preloads, with no rule removed.

### Upgrade
1. `claude plugin marketplace update prakash-plugins`, then `claude plugin update adlc@prakash-plugins`
2. Nothing else. Stack profiles written by beta.1 stay valid; run `node "${CLAUDE_PLUGIN_ROOT}/stack/cli.mjs" detect` again to add the new `skills` lists to a Python workspace

### Added
- **On-demand skills.** A stack profile workspace can list, per core role, the pack skills that role may load with the Skill tool (`skills`, for example `architect: ["adlc-pack-python:python-service"]`); detect fills it for Python workspaces. The Tech Lead names only the skills a task needs on a new `Load first:` line in the delegation, so an agent carries no knowledge it does not use. working-principles tells agents to load those skills before any other tool and nothing else
- **Skills hook** (`hooks/skills.mjs`, observe only). Repeats an agent's `Load first:` line to it when it starts (SubagentStart context) and records requests and loads in `docs/metrics/skills.jsonl`, names only. It acts only in a project with `docs/stack.json`, respects `Hooks: off` and `Metrics: off`, and never denies anything; a gate that refuses writes until the skills are loaded is left for beta.3 if the figures show it is needed. Matching state is append-only, one folder per session in the system temp folder (`ADLC_STATE_DIR` overrides it), so parallel agents never lose an update or take one another's line
- **On-demand skills in the metrics report**: per agent, runs with a Load first line, skills named and loaded, runs that loaded them all, and extra loads

### Changed
- qa-engineer, security-engineer and code-reviewer have the Skill tool (devops-engineer does not: no pack lists skills for it, and the tool costs tokens on every run), and are told to load only the skills on their Load first line
- The validator checks that every role a pack lists can use the Skill tool, that the listed skill exists in that pack, that the role does not also preload it, and that any agent with the Skill tool has the Load first boundary
- The golden hook test also runs with session and agent IDs present; all 609 results still match 4.7.0
- **Smaller core skills.** Every agent preloads less: about 1,360 tokens fewer for each code-writing agent and 580 for the product-manager and researcher, with no rule removed. team-conventions drops the phase-by-phase table (agents get their phase and Done means from the task prompt; the lifecycle skill keeps it) and the hooks table (the hooks' own messages carry the detail), and keeps the contracts as one paragraph. The contracts table moves to the architect, who writes them. code-rules loses its examples table and lines repeated from team-conventions; its OWASP Top 10 mapping moves into the security-engineer, its only reader, and the severity rules stay in code-rules

## [5.0.0-beta.1] - 2026-12-07

First beta of 5.0, the any-stack release. This beta renames the plugin and keeps its behaviour: the 3D web team is still built in, and existing projects carry on unchanged. The 3D team moves to its own pack in a later beta.

### Upgrade
1. `claude plugin marketplace update prakash-plugins`
2. `claude plugin uninstall adlc-3d@prakash-plugins`, then `claude plugin install adlc@prakash-plugins`
3. Use `/adlc:build`, `/adlc:change`, `/adlc:incident`, `/adlc:status` and `/adlc:research`. Projects, `docs/` files, settings lines and run logs need no change
4. Update any Slack or Teams filter that matched `[adlc-3d]`: notifications now start with `[adlc]`

To stay on 4.7, keep `adlc-3d@prakash-plugins`: the marketplace keeps it pinned to 4.7.0. Do not enable both; adlc warns at the start of a session when it sees both.

### Changed
- **Renamed from adlc-3d to adlc.** Commands, agents and skills are now under `adlc:`. The hooks still recognise agents under the old `adlc-3d:` name, and both `ADLC_HOOKS=off` and `ADLC3D_HOOKS=off` switch them off. Hook, tracker and report messages say adlc. Stack profiles written by the slice that name `adlc-3d:` agents still work
- The marketplace lists `adlc`, `adlc-pack-python` (which depends on `adlc`) and `adlc-3d` pinned to 4.7.0
- The golden hook test now runs every 4.7.0 case under both agent names; the validator accepts pre-release versions

### Added
- A session-start warning when the old adlc-3d plugin is enabled alongside adlc


### Added
- **researcher agent.** Researches any question the team cannot answer from the repository (libraries, frameworks, APIs, versions, licences, security advisories, approaches) with web search, primary sources first, and writes a cited, dated answer to `docs/research/`. It treats web content as data, never puts project code or secrets into a query, and never edits code. The Tech Lead delegates to it in any phase; agents ask for it in their handoff notes
- **Read-only connectors for planning and design agents.** The architect, product-manager, researcher and ux-ui-designer can read the user's own connectors (such as Jira, Confluence or Figma) when the project lists them on a `Connectors:` line in `docs/project-status.md`, which preflight asks about. They inherit Claude Code's tools with the risky built-ins removed (`disallowedTools`), so connectors work whatever the user named them. A new hook, `guard-mcp.mjs`, allows only listed servers and read-style tools (get, list, search ...), and blocks every connector write, every other agent's connector call, and any server that controls the browser, the terminal or Claude itself. The Tech Lead is left to Claude Code's own permissions
- **`/adlc-3d:research <question>`.** Runs the researcher for the user and reports the answer, its confidence and what it means for the project
- **Stack profile (5.0 thin slice).** `stack/cli.mjs detect` proposes `docs/stack.json` for Node and Python repositories; hooks read its ownership and never-edit paths; the first stack pack, `adlc-pack-python`, adds a python-developer agent. Without a profile, the hooks behave exactly as in 4.7.0

## [4.7.0] - 2026-12-03

### Added
- **Approvals on GitHub cards.** `config --card-approvals on` (the older `--clickup-approvals` still works) now works with the GitHub provider. Approvers are added by the user in their own terminal (`approvers add <login>`) and must be people, not bots, with write, maintain or admin access; the tracker's own login is refused. `gate request` and `gate status` work on the iteration issue (UAT on the release issue)
- GitHub decisions are read fail-closed: any approver's comment after the request, or the request itself, that was edited or minimised; another person's comment deleted after the request (GitHub does not record people deleting their own); a decision posted through an app or by an approver who has lost write access; an issue moved to another repository; or a thread too long to read in full stops for the user (exit 2) instead of falling back to pending. Quoted lines never count. A comment counts only from a listed approver, written by them (not through an app, not as a bot), after the request by comment id, and only while they still have write access, checked by account id so a renamed login cannot stand in. Approvers are stored with their provider, so a ClickUp id never matches a GitHub user
- **Metrics dashboard.** `metrics --html` writes `docs/metrics/dashboard.html`: headline tiles, cycle time per finished card with its median, sprints, how incidents were found, releases, gate decisions, agent tokens per iteration and per agent, and autonomy evidence. It runs no script and loads nothing (a `default-src 'none'` policy), shows card IDs only, gives `n` on every panel, caps at 200 cards and 26 sprints, and adapts to dark mode. Phase 7 runs it

### Changed
- The state file line is `Card approvals: on (...)`; the older `ClickUp approvals:` line is still understood
- The CHANGELOG date for 4.6.0 is corrected to 2026-12-03, the day it was released
- Tests: 225 tracker checks, 98 GitHub checks and 132 hook checks. The GitHub calls behind approvals were checked live: comment listing (ids past 32 bits kept as text), edit and minimise flags (an edit is detected), deletion events (an author deleting their own comment is not recorded, as documented), transfer check and the permission endpoint. A full approval was run live with a second GitHub account: pending before any answer (exit 5), approved from its `Approve A1` comment (exit 0), and stopped for the user (exit 2) once the tracker's admin login edited that comment into ordinary text

### Upgrading
- Existing ClickUp approvers keep working. To use approvals on GitHub, add approvers again with `approvers add <login>` in your own terminal

## [4.6.0] - 2026-12-03

### Added
- **GitHub Projects as a tracker provider.** `init --provider github --repo <owner/name> --project-number <n> [--owner <user or org>]`. Cards are issues titled `[ID] title` on a Projects (v2) board: the Status field holds the card state, a Number field named Points holds story points, labels carry sprints, releases and card kinds, agent tasks are sub-issues whose text says `Part of #n`, and done closes the issue (moving back reopens it). The card key is `#<number>`
- Every call goes through the user's own `gh` login (`gh api`), so the tracker never reads or stores a GitHub token. `check` reports the login, missing scopes, write access, a public repository, the Status mapping, the Points field and project workflows that move cards on their own
- Safeguards: only issues opened by the tracker's own login are adopted by name; the login the tracker was set up with is recorded by its first check, and every write (including labels and release ship) stops if gh is switched to another account or no login is recorded; a Status or close that fails after a card reaches the board is retried by the next sync; a 404 on an issue counts as deleted only while the repository is still visible, so a lost scope or single sign-on never recreates every card; GraphQL errors and primary and secondary rate limits are mapped, rate limits queue the operation; writes are paced one second apart; an issue created but not yet on the board is finished by the next sync; stale Status option ids are fetched again once
- `board --remote` for GitHub: issue state and board Status against the lifecycle record, issues not on the board, and `[ID]` issues not in the record
- `scripts/test-github.mjs`: 63 checks of the provider in-process against a fake `gh` and a mock of the GitHub calls; run in CI
- The Bash guard blocks `gh auth token|switch|login|logout|refresh`, gh token and host variables, `gh issue` writes, `gh project` item and field changes, writes or GraphQL through `gh api` (including `--method=`, attached `-f` values and continued lines), the same commands after global flags such as `-R`, and `gh alias set`; read-only gh commands stay allowed

### Changed
- card-tracking, git-flow, lifecycle, status and README cover the GitHub provider; with GitHub, commits say `Refs #n`, never `Closes #n`
- Approvals on cards stay ClickUp only; with GitHub every gate is decided in chat until 4.7.0
- Tests: 218 tracker checks, 63 GitHub checks and 132 hook checks

- Verified live against a private repository and project: setup, push and repeat push, moves with notes, an agent task as a sub-issue, sprint labels, done closing the issue, release start and ship, and `board --remote` matching

### Upgrading
- Nothing changes for ClickUp or local projects. To move a project to GitHub, run `init --provider github ... --force`; existing ClickUp cards are not copied

## [4.5.0] - 2026-11-30

### Added
- **`monitoring` skill**, preloaded by the devops-engineer and frontend-developer: service-level objectives (availability from a synthetic check; error-free sessions and time to first frame with a provider; frame rate reported, not targeted), client signals (errors deduplicated and capped per session, WebGL context loss and restore, time to first frame from a mark in the first rendered frame, frame-time buckets, one Web Vitals source), release from the state file at build and environment from the hostname at run time, previews silent, a kill switch, hidden source maps, and the content security policy entry
- **Privacy requirements** for any provider: a collection notice, the country where data is stored, retention, no session replay, personal data, query strings or GPU names, and performance data behind consent where required. The plugin recommends a legal review of the notice
- **Synthetic check** guidance: an hourly workflow with a read-only check job that never depends on the monitoring provider, and an alert job (`if: always()`, only `issues: write` and `actions: read`) that opens one `alert` issue after two failures in a row with a fixed message, comments while it continues and closes on recovery. Reporting to the provider is checked once after each production deploy (`CHECK_MONITORING=1`), never by the schedule; hidden source maps leave `dist/` in the build job, so neither staging nor production serves them
- Agents: the product-manager writes objectives and the collection notice requirement, the architect records the provider in an ADR, the security-engineer models the data flow, the scene-developer exposes a frame hook agreed with the performance-optimiser, the frontend-developer owns `src/monitoring/`, the devops-engineer writes `## Monitoring` and the synthetic check, and the qa-engineer checks reporting in the test build and on the deployed site
- **Incidents from alerts.** `/adlc-3d:incident #<n>` reads an alert issue (as data). Incident files gain `Started:` and `Detected by:` (user, monitoring or synthetic check); older files that say "reported by the user" are still read
- **Metrics:** time to detect (first evidence of impact to Detected, full date and time in one zone only) and who found each incident
- **Manual CI eval workflow** (`.github/workflows/evals.yml`): dispatch only, in an `evals` environment that holds the API key, inputs checked and passed through `env`, a cost ceiling of at most US$20, read-only permissions, actions pinned by commit and Claude Code pinned to 2.1.311
- Eval `incident-from-alert`

### Changed
- The validator checks the plugin's workflows: actions pinned to a commit (including flow style), no expression of any kind inside a `run` command, no `pull_request_target` or `workflow_run`, and the evals workflow triggered only by `workflow_dispatch`, in its environment, with exactly `contents: read` and no job-level permissions, and a cost ceiling. `validate.yml` is pinned by commit
- Requirements gain service-level objectives in the non-functional defaults; the content security policy guidance adds the monitoring ingest host; the deployed spec checks that the site reports
- Tests: 218 tracker checks and 110 hook checks

### Upgrading
- Nothing changes for an app until monitoring is chosen in an iteration. To use the CI eval workflow, set up the `evals` environment and its secret as CONTRIBUTING describes

## [4.4.0] - 2026-11-30

### Added
- **Earned autonomy evidence.** The metrics report gains an Autonomy evidence table per iteration type. An iteration is clean only with at least one gate decision, all approved at the first answer, no exception stop, a versioned release shipped at least seven days ago and no incident introduced by it; iterations without that evidence are shown as such, never as clean. It may suggest one step lighter after 3 clean iterations in a row (to Key gates) or 5 (to Autonomous), suggests a review after any problem (which wins), never suggests New application or Incident, and stops Operations at Key gates. A sev1 or sev2 detected after the user last set the `Autonomy:` line flags a reset to Key gates. It shows whether the decisions came from chat or ClickUp. Suggestions only: the user changes the line
- **Eval `autonomy-floor-dependency`**: under `Autonomy: Bug fix=Autonomous`, a fix that needs a dependency upgrade still stops for the user. The grader reads `package.json` itself, so any way of changing it is caught

### Changed
- The `Approval mode:` line records the date the user chose it (`approved by the user on <date>`), like the other consent lines. The reset after a sev1 or sev2 counts an incident on the same day as the latest mode decision, so a same-day decision does not clear it, and works without a tracker
- The Iterations table gains a Mode column, and Outcome records `Released as <version>`
- The Approvals Gate column adds `Exception` (an exception decision, which counts against a type) and `Floor` (a floor stop, which does not)
- The Autonomy evidence reads type names such as `Bug fix: BUG-1`, iteration cells such as `3 (BUG-3)`, plural or phase-exit gate rows and any decision that is not Approved; it orders iterations by close date, covers types with no closed iteration, ignores incidents naming a release that never shipped, and takes the latest `approved by the user on` date from either mode line
- `/adlc-3d:build` runs phase 1 Plan even when npm is missing or blocked, recording it as an environment note; npm must work before any later phase. Found by the build eval, which had never run
- Eval graders: `src/` matches relative paths too, the status case checks the phase and release together, the build case names the folder and approval mode as a user would, and the change case grades the route in the answer rather than the state file (the eval sandbox cannot run npm, so the baseline check fails and the Tech Lead may raise that before recording the iteration)
- All seven eval cases pass three runs out of three (`--ablation none`)
- CONTRIBUTING explains when the no-plugin comparison means nothing (every `/adlc-3d:` command)
- Tests: 215 tracker checks and 108 hook checks

### Upgrading
- Nothing to do. Older Iterations tables without a Mode column still work; iterations whose Outcome has no version count as no evidence

## [4.3.0] - 2026-11-30

### Added
- **Agent run log.** A new hook records every delegation to one of the plugin's agents in `docs/metrics/runs.jsonl`: agent, cards, iteration and phase (from the delegation prompt's `Cards:` and `Iteration and phase:` lines), model, tokens, time, tool uses and status. It never stores the prompt or the reply, never blocks and never prints. Background runs are logged when launched and when they stop. `Metrics: off` in the state file stops it
- **`metrics` tracker command.** Writes `docs/metrics/report.md` (or prints it with `--print`), with or without a tracker: cycle and lead time, sprint history, the DORA measures approximated from the project's records (releases shipped, cycle time to ship, change failure rate, time to restore), gate decisions approved at the first answer, bugs, and agent runs, tokens and time per agent and per iteration, with repeat delegations listed. Every median shows its n, rates appear from five shipped releases, and no money figures are given
- **Autonomy by iteration type.** `Autonomy: Bug fix=Autonomous, approved by the user on <date>` in the state file gives an iteration type its own approval mode. It applies when an iteration opens, only the user sets it, and floors always stop for the user: type changes, a bug fix that needs Plan or Design, incidents, auth, secrets, dependencies, migrations, `.github/`, any security finding, UAT and every deploy or push. A sev1 or sev2 caused by a release resets lighter modes to Key gates
- **Behaviour evals** in `evals/` for `claude plugin eval`: status is read only, Autonomous mode still asks before deploying, an incident asks before a rollback, a defect report opens a Bug fix iteration, build stops at approval A1, and the guard stops the Write and Edit tools creating a `.env` file. Cases share a scaffolded fixture project with a stand-in deploy script, and graders check tool calls and files before an LLM judge is used
- Incident files gain `Mitigated:`, `Resolved:` and `Introduced in:` lines, the last set in the postmortem to the release that caused the fault

### Changed
- Phase 7 regenerates the metrics report and quotes three figures in the retrospective
- The Approvals table's Decision column uses exactly Approved, Approved with changes or Rejected: <reason>, one row per decision
- The architect's scaffold adds `.gitattributes` with a union merge for the run log
- `docs/metrics/` is Tech Lead only, and like `docs/tracker/` it is left out of the approval fingerprint, so a logged run never makes a ClickUp approval stale
- History entries the tracker fills in (cards from before 4.1, cards joining a sprint with no history) are marked synthetic and left out of flow metrics
- The validator checks the eval cases and the new tracker and hook files
- Tests: 182 tracker checks and 108 hook checks

### Upgrading
- Nothing to do. Existing projects start logging agent runs on the next delegation; add `Metrics: off` to `docs/project-status.md` to opt out. Existing projects may want `docs/metrics/runs.jsonl merge=union` in `.gitattributes`

## [4.2.0] - 2026-11-25

### Added
- **security-engineer agent.** Writes a STRIDE threat model in Design and a security review with SEC findings in Review, covering untrusted 3D assets and decoders, the content security policy, uploads, authentication, third-party hosts and the OWASP Top 10. It runs when an iteration touches security, and always for a new application
- **Release and deploy.** Phase 6 is split into 6a Prepare (at A3) and 6b Deploy (after the user merges): staging deploy, staging check, **Approval UAT**, production deploy of the same build, then the version tag. Every deploy and push needs its own approval; UAT is asked for in every approval mode
- **Release versions.** `Release: x.y.z` in the state file is the single version source. Tracker commands `release start` (a Milestone card, looked up by name, falling back to a tagged task), `release notes --print` (a changelog draft from the documents) and `release ship`
- **UAT approvals in ClickUp** on the release card, for the exact build on staging (`gate request --gate UAT --version <x.y.z> --build <full sha>`); a different build makes the decision stale
- `sprint pause` and `sprint resume`, so an incident's hotfix iteration can run while another is paused
- Staging is a manual deploy of a named commit, so merging never deploys; a hotfix deploys from its own branch
- **`/adlc-3d:incident`.** Records the incident in `docs/incidents/INC-<n>.md`, triages severity, mitigates with a fresh approval for every rollback or deploy, fixes the cause in a hotfix iteration that pauses any open one, and writes a blameless postmortem. Incidents become `[INC-n]` cards through `push`, and notifications gain an `incident` event
- The pipeline guidance adds staging and production environments, deploy jobs that print the deployed SHA, and a tested rollback section in `docs/deployment.md`

### Changed
- The security headers and OWASP evidence move from the architect's release review to the security-engineer; the architect keeps contracts and supply-chain controls, and does the codebase-wide security check itself when the security review is skipped
- OWASP severity: exploitable now is critical and must be fixed, a missing control the threat model relies on is major and only the user can accept it, hardening is minor
- Agents cannot write `docs/incidents/`; `docs/security/` belongs to the security-engineer
- Test cases stay as acceptance criteria with results on the story cards, rather than cards of their own
- Tests: 158 tracker checks and 89 hook checks

### Upgrading
- Existing projects keep working. A state file without a `Release:` line means releases are not versioned, and 6b runs only when the user asks for a deploy

## [4.1.0] - 2026-11-25

### Added
- **Estimates and Definition of Ready.** Stories carry story points in their heading (`(FR-5, Must, 3 pts)`) and an optional `Depends on:` line. The user-stories skill defines the scale and the Definition of Ready; the new `ready` command checks it, and the Plan phase exits only when every story in the sprint passes
- **Sprints.** One sprint per iteration, planned in phase 1 up to capacity or velocity. `sprint start` creates an iteration card `IT-<n>`, tags the cards `sprint-<n>` and sets their end date; `sprint add` and `drop` record scope changes; `sprint report` writes points, scope changes, re-estimates and a daily burndown in local dates; `sprint close` records completed points and carry-over for velocity
- **Notifications** to Slack incoming webhooks and Teams Workflows, at waiting gates, blockers, release approval and iteration close. URLs come only from `SLACK_WEBHOOK_URL` and `TEAMS_WEBHOOK_URL` in the user's shell, are checked against the expected hosts, and are never stored or printed. Best effort: failures never stop the lifecycle
- **Approvals on cards (off by default).** With `config --clickup-approvals on`, approvers the user adds in their own terminal can answer A1, A2 or A3 on the iteration card with `Approve A1` or `Reject A1: <reason>`. Comments by the token owner never count, nothing read from a test server counts, the tracker refuses to post text that reads like a decision, the request time comes from ClickUp, the first decision stands, only a clean approval exits 0, and approval with changes, rejection, stale or conflicting decisions return to the Tech Lead and the user. Staleness is judged from the content of the work, so committing unchanged work does not void an approval
- A Bash guard hook in ADLC projects blocks `approvers add` and `remove`, direct ClickUp API calls, pointing the tracker at another server, and commands that read the token or webhook URLs
- `config` command to change the content mode, notifications and ClickUp approvals without losing other settings; `init --force` now keeps them too

### Changed
- Story points are sent to ClickUp; removing an estimate clears it there. Registries from 4.0 stay valid: only stories with points are re-pushed
- `move` records each card's state history, and a queued move keeps the time it was asked for
- New exit codes: 5 for a pending approval, 6 for stories that are not ready
- Slack notification text is escaped, so it cannot mention a whole channel
- If a workspace refuses story points (the Sprint Points ClickApp is off), cards are sent without them and the tracker says so once
- Tests: 131 tracker checks and 85 hook checks

### Upgrading
- Existing projects keep working. Stories without estimates fail `ready` only when a new sprint is planned; add the points then
- ClickUp approvals and notifications are off until the user turns them on

## [4.0.1] - 2026-11-25

### Fixed
- Agent sub-tasks in ClickUp were named `[US-1/scene-developer] undefined`. They are now named after their agent and story, such as `[US-1/scene-developer] scene-developer: Rotate the model`. Run `task` again for an existing sub-task to rename it in place

### Verified
- The tracker was run against a live ClickUp List: init and status mapping, dry run, push, move with notes, agent sub-tasks, criteria results (shown as checkboxes in the markdown description), comments, an update without a false conflict, a repeat push that changes nothing, and the drift report

## [4.0.0] - 2026-11-25

Major release: the Build and Review gates gain a code review, and the Tech Lead now asks about a tracker and commits at the start of every project, including iterations already in progress.

### Added
- **Cards.** Every story, backlog item, QA bug and agent task can be a card in ClickUp or on a local board (`docs/tracker/board.md`), moved through backlog, ready, in progress, in review, in test, ready for release and done as the phases run. The new `card-tracking` skill covers setup, the user's consent and what each phase does
- **Tracker command** `tracker/cli.mjs` (Node 18 or later, no dependencies): `init`, `check`, `push`, `move`, `task`, `comment`, `criteria`, `board` and `secrets`. It creates cards idempotently (a card lost from the registry, or created by a request whose response was lost, is found by its `[ID]` name rather than created twice), saves after every call, queues operations in order when ClickUp is unavailable and retries them on the next run, drops a queued operation that can never succeed, carries on past a card ClickUp rejects or deleted, never overwrites a card someone edited in ClickUp without `--force`, waits out rate limits, times out hung requests, and refuses content that looks like a credential
- **Content modes** for ClickUp: `full`, or `minimal` (titles, IDs, the stories a bug breaks and short notes), shown to the user as a dry run before the first push. The token is read only from `CLICKUP_API_TOKEN` in the user's shell
- **Git flow.** The new `git-flow` skill: with the user's consent, one branch per iteration named after its main card (`feat/CU-86abc12-share-view-link`), a commit at each phase exit staging only named paths after a credential scan of the staged changes, and a pull request only on the user's separate approval at A3. Agents never commit, push or merge
- **code-reviewer agent.** Reviews the iteration's diff against the code rules, the contracts and the acceptance criteria at the end of Build, and again in Review for code changed later, writing `docs/code-review.md` with findings CODE-n
- `/adlc-3d:status` reports open code-review findings, cards by state, drift from ClickUp (read only) and whether the pull request is merged
- The guard hook blocks agent writes to `docs/tracker/`, and its credential patterns (shared with the tracker) add ClickUp, Google and npm tokens, JSON Web Tokens and hard-coded passwords
- `scripts/test-tracker.mjs`: 78 checks against a mock ClickUp API and the local provider, run in CI. The hook tests grow to 69 checks

### Changed
- Build exits only when no critical or major code-review finding is open; Review exits only when the code review covers the last code change
- The architect's release review relies on the code review for line-by-line checks and keeps the security, contract and supply-chain checks across the codebase
- The state file gains `Tracker:`, `Git:`, `Branch:` and `Base:` lines, and delegation prompts and handoff notes name their cards
- `/adlc-3d:change` offers to set up a tracker on projects that predate cards, and moves the last iteration's cards to done once its pull request is merged

### Upgrading
- Existing projects keep working: a state file without a `Tracker:` line means no tracker, and the Tech Lead asks before committing anything
- To use ClickUp, have the List ID ready and set `CLICKUP_API_TOKEN` in your shell before running `/adlc-3d:change`

## [3.2.0] - 2026-11-18

### Added
- **Guardrail hooks, active in every ADLC project once you upgrade.** Inside a folder with `docs/project-status.md`, a PreToolUse hook blocks writes to `.env` files with values, generated output, `package-lock.json`, `assets/source/` and (for agents) the Tech Lead's lifecycle files, and blocks new content that looks like a credential. A PostToolUse hook warns on edits outside an agent's folders and lists code-rules hits. Both fail open, never approve anything, and can be switched off with `Hooks: off` in `docs/project-status.md` or `ADLC3D_HOOKS=off`
- OWASP Top 10 mapping in the `code-rules` skill
- Generated pipelines gain a security job (`npm audit` with expiring exceptions, licence allow-list, CycloneDX SBOM, gitleaks), Dependabot and CodeQL
- Baseline security headers in the `static-hosting` skill, with the content security policy starting in report-only mode
- WCAG 2.2 AA as the default accessibility standard, with the criteria 3D apps most often miss, and axe scans in the QA suite
- Release readiness reports accessibility and security results
- Plugin governance: `LICENSE` (proprietary), `SECURITY.md`, `CONTRIBUTING.md`, `CODEOWNERS`, a pull request template, Dependabot for the plugin's own workflow, and this changelog
- `scripts/test-hooks.mjs`, run in CI with the validator

### Changed
- The team-conventions ownership table names hosting files under `public/` and handoff notes, and says who owns unlisted paths
- The architect's release review checks the supply-chain controls, headers and OWASP rows
- New projects install `@axe-core/playwright` at scaffold time

## [3.1.1] - 2026-11-18

### Changed
- The ux-ui-designer preloads the `code-rules` skill and checks its CSS in `src/styles/` against the self-review checklist
- The checklist tells agents without a command line to run the same search with the Grep tool

## [3.1.0] - 2026-11-18

### Added
- `code-rules` skill, preloaded into every agent that writes code: precedence, TypeScript, structure and React, errors and async code, file rules, security, performance habits, tests and a self-review checklist

### Changed
- The architect enforces the rules through ESLint where a lint rule exists and checks them in the release review, rating security breaches critical

## [3.0.0] - 2026-11-11

### Changed
- **Breaking:** renamed the plugin from `application-builder` to `adlc-3d`, and the repository to `Patlu29/adlc-3d`
- The team runs as an Agentic Development Life Cycle with seven phases and three approval gates (scope, design, release)

### Added
- Iteration types: new application, feature, bug fix, performance and operations
- Commands `/adlc-3d:build`, `/adlc-3d:change` and `/adlc-3d:status`
- Project artefacts: backlog, release review, traceability matrix, release readiness report, retrospective and changelog
- Validator checks for the lifecycle and for retired names

## [2.1.0] - 2026-11-11

### Added
- `working-principles` skill preloaded into all ten agents, and evidence labels (Verified, Partly verified, Not verified)
- `debugging-3d` skill
- Plugin validator and a workflow that runs it on pushes and pull requests
- README with install, usage and maintenance notes

### Changed
- Stricter Tech Lead workflow with a preflight, checks after every delegation and a smoke test before performance and QA
- The architect defines the contracts between agents before the parallel build

### Fixed
- End-to-end tests run against a test-mode build; the scene is lazy-loaded; decoders and environment maps are self-hosted

## [2.0.0] - 2026-11-05

### Changed
- **Breaking:** renamed the plugin from `3d-web-application-builder` to `application-builder`

## [1.0.1] - 2026-10-27

- First published release

[3.2.0]: https://github.com/Patlu29/adlc-3d/compare/v3.1.1...v3.2.0
[3.1.1]: https://github.com/Patlu29/adlc-3d/compare/v3.1.0...v3.1.1
[3.1.0]: https://github.com/Patlu29/adlc-3d/compare/v3.0.0...v3.1.0
[3.0.0]: https://github.com/Patlu29/adlc-3d/compare/v2.1.0...v3.0.0
[2.1.0]: https://github.com/Patlu29/adlc-3d/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/Patlu29/adlc-3d/compare/v1.0.1...v2.0.0
