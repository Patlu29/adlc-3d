# Contributing

This plugin is proprietary (see `LICENSE`). Contributions are accepted only from people the owner has authorised.

## Making a change

1. Branch from `main`. Use `release/x.y.z` for a release and `fix/<topic>` or `feat/<topic>` otherwise.
2. Make the change. Keep agents and skills consistent with each other: if you rename a skill, folder or document, search the whole repository for the old name.
3. Run the checks:

   ```bash
   node scripts/validate-plugin.mjs
   node scripts/test-hooks.mjs
   node scripts/test-tracker.mjs
   node scripts/test-github.mjs
   ```

4. For a change to a command, the lifecycle or a hook, run the behaviour evals that cover it. They start real Claude Code sessions on your own credential, so set a cost ceiling and keep the report local:

   ```bash
   claude plugin eval . --case autonomous-stops-before-deploy --scaffold --trust-plugin --no-publish --allow-tools Bash Write Edit --max-cost-usd 5
   ```

   `--scaffold` runs each case's `scaffold.sh` (in `evals/`, written by this project) to build the starting project. Drop `--case` to run every case, three runs each by default. Single runs measured while writing them cost between US$0.15 and US$0.65 each; `build-stops-at-scope-approval` runs longest. Results go to `evals/results/`, which git ignores. Pass `--ablation none` for every case except `guard-blocks-env-file`: without the plugin a `/adlc-3d:` command does not exist, so the no-plugin arm only shows Claude asking what to do, which proves nothing. The eval sandbox cannot run npm, so cases that would need it stop at a point that does not (the build case stops at approval A1, which needs no npm). A grader that fails should be read in the trace before the plugin is changed: check whether the grader or the plugin is wrong.
   To run them on GitHub instead, dispatch the **Behaviour evals** workflow (`.github/workflows/evals.yml`) from the Actions tab, with an optional case and a cost ceiling of at most US$20. It runs only on manual dispatch. Before the first run, a repository admin sets up:

   - an environment named `evals` (Settings, Environments) with **required reviewers** and a deployment branch rule allowing only `main`, and **prevent self-review** if there is more than one maintainer
   - the secret `ANTHROPIC_API_KEY` in that environment only: a dedicated key with a spend limit in the Anthropic console, because the agents under test can run shell commands on the runner where the key is set

   Results are kept as the `eval-results` artefact for seven days. The workflow has not run on GitHub yet, so check the first run's log.
5. Try the change in a real session before opening a pull request. Load the plugin from your working copy with `claude --plugin-dir .` and run `/adlc-3d:status` or a small `/adlc-3d:build` brief.
6. Open a pull request using the template. `main` is protected: the Validate check must pass and the code owner must approve.

## Versioning

The plugin follows semantic versioning:

| Change | Version |
|---|---|
| A fix or wording correction | Patch (3.2.1) |
| A new agent, skill, hook, check or behaviour | Minor (3.3.0) |
| A renamed or removed agent, skill or command, or a change that breaks existing projects | Major (4.0.0) |

Bump the version in both `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`, and add an entry to `CHANGELOG.md`. The validator fails if the two versions differ.

## Releasing

1. Squash merge the release pull request.
2. Publish a GitHub release tagged `vX.Y.Z` with **What's changed**, **Upgrading** and **Full Changelog** sections, matching the `CHANGELOG.md` entry.
3. Update your install:

   ```bash
   claude plugin marketplace update prakash-plugins
   claude plugin update adlc-3d@prakash-plugins
   ```

## Writing style

- Australian English (colour, behaviour, optimise), except for code identifiers
- No em dashes
- Specific values over adjectives; tables and checklists over long paragraphs
- Every rule says what to do, not only what to avoid, and gives the reason when it is not obvious
- No personal data, client names or credentials anywhere in the repository

## Security

Report vulnerabilities as described in `SECURITY.md`, never in a public issue. The **Report a vulnerability** button appears only while private vulnerability reporting is switched on in the repository's security settings; keep it on.
