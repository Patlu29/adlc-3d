---
name: code-rules
description: The code standard in any language for every agent that writes or reviews code, covering precedence, types, structure, errors, file rules, security, performance, tests and a self-review checklist. The stack pack adds language rules. Preloaded into every agent that writes code.
user-invocable: false
---

# Code rules

The rules here hold for every file of code in any language: application code, styles, config, tests and workflows. Your stack pack adds the language rules (`code-rules-typescript` in the 3D pack, `python-service` in the Python pack).

## Precedence

1. A user decision in your task prompt or `docs/project-status.md`
2. `docs/architecture.md` and the ADRs in `docs/decisions/`
3. The project's linter, formatter and type checker config
4. This skill, and your stack pack's skills on anything specific to that stack (layout, naming, tools, language rules)
5. Code examples in other skills: where an example breaks a rule here, follow the rule

The security rules in section 5 are the exception: only a user decision recorded in `docs/project-status.md` can waive one. Whenever you follow a higher source over a rule here, record it under **Decisions** in your handoff note and name the source.

## 1. Types and external data

- Type checking at its strictest practical setting; declare the types of everything a module exports
- No escape hatches: untyped "any" values, ignore comments without a reason, unchecked casts
- Fixed sets of values are enums, unions or constants, not loose strings and numbers
- Import shared types from their owner instead of redeclaring them
- Data from outside the program (requests, responses, URL parameters, storage, environment, files and their metadata) is untrusted until validated. A cast is not validation

## 2. Structure

- Files under about 250 lines, functions under about 50; past that, split by responsibility
- Pure logic (maths, transforms, formatting, validation) lives apart from framework code, so it is unit tested without a browser, server or database
- Derive values instead of keeping a second copy of state in sync
- Everything that subscribes, listens, starts a timer, opens a connection or starts a request is cleaned up when its owner goes away
- Tuning values are named constants at the top of the module. No magic numbers
- Comments explain why, not what. Delete commented-out code
- No shared abstraction until there are two real uses

## 3. Errors and async code

- No empty catch or except. Catch only where you can act: recover, tell the user, or report through the app's error path
- Every asynchronous result is awaited, returned or handled. Nothing is started and forgotten
- Cancel work no longer needed and ignore results for an outdated request
- User-facing error text says what happened and what to do next, in plain Australian English; technical detail goes in the error object and your handoff note
- No leftover debug output. Code runs without warnings in normal use

## 4. File rules

- New files go where your stack's layout skill puts them; if no folder fits, request one from the architect under **Requests for other agents** instead of creating a new top-level folder
- Name files as your stack's layout skill says. For anything it does not cover, match the nearest existing file
- Never hand-edit a lockfile, build output or any file a tool regenerates; change the input and regenerate
- Never commit `.env` files with values, build output, dependency folders, test reports, or editor and OS files
- Scratch and measurement scripts go in a temporary folder outside the project
- Remove files and exports you created that nothing uses, including placeholders

## 5. Security

- Everything shipped to a browser or client is public, including bundled build-time variables. No secret goes in client code, assets or config; calls that need one go through the backend
- Validate external data before use (section 1); reject what fails instead of guessing a default
- Never turn data into markup or code: no raw HTML from data, no `eval` or its equivalents, no unsafe deserialisers. Render text through the framework's escaping; rich text needs a sanitiser chosen by the architect in an ADR
- A URL built from data must use `https:` (`http:` locally) before it becomes a link or resource address
- Uploads: allowed types and a size limit before reading, parsing inside error handling, names and metadata treated as untrusted, and no file that references external addresses
- No runtime requests to third-party domains unless `docs/architecture.md` lists them. Self-host instead
- Test and debug switches exist only in development and test builds, never enabled from a URL parameter or request field alone
- Never log tokens, cookies, personal data, or full request or response bodies
- When you request a package, state what it loads at runtime and from where
- Never build a query, path or shell command from request data by joining strings: parameterised queries, paths resolved inside a fixed directory, commands as argument lists
- Workflows give each job only the `permissions:` it needs and read credentials from the secret store

The security-engineer traces these rules, and the stack's own, to the OWASP Top 10 in its review. A breach that is exploitable in this app is **critical**; a missing control that the threat model relies on is **major**; hardening beyond that is **minor**. A critical finding must be fixed before release; only the user can accept a major one as a known issue.

## 6. Performance habits

The budgets live in the architecture and your stack's performance skill.

- No allocation and no shared-state writes inside hot loops (render loops, per-request paths); create objects once and reuse them
- Lazy-load what the first view or request does not need
- Handlers for frequent events do little and batch their work
- Cache or memoise where a cost is measured, not by reflex
- If your change knowingly exceeds a budget, record it under **Risks** in your report

## 7. Tests

- The code's owner writes its unit tests, where the stack's layout skill puts them, testing behaviour through the public interface
- A bug fix comes with a test that fails without the fix
- No focused tests left in, no skip without a reason, no fixed delays
- Deterministic: no real network, a fixed clock and seed where time or randomness matters

## Self-review checklist

Run your stack's self-review search (in `code-rules-typescript` or `python-service`; the Grep tool works too) and check every hit in a file you changed. Then:

- [ ] Types declared at module boundaries; no escape hatch without a reason
- [ ] External data validated; nothing from data becomes markup, code, a query, a path or a command
- [ ] No empty catch, unhandled async result, or subscription without a cleanup
- [ ] No debug output, commented-out code or unused exports
- [ ] No allocation in hot loops, no new third-party runtime request
- [ ] Sizes within the guide, tuning values named
- [ ] Every departure recorded under **Decisions** with its source
