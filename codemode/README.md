# Code Mode (prototype)

The model writes one TypeScript script that calls tools as typed methods, and this runner executes it on the user's own machine. It is the local counterpart of Cloudflare's Code Mode: intermediate results stay inside the script, and only what the script prints reaches the conversation.

```text
model-written script (.adlc/codemode/*.ts)
  runs in host.mjs: Node 25+ with --permission, an empty environment and no process signals
  may not read or write files, start processes or workers, or use the network
  every call goes over IPC to
runner.mjs (trusted): holds the trusted config and credentials, checks approvals and the call budget
  calls the tracker, or MCP servers over stdio (mcp-client.mjs), each started on first use in its own process group
```

## Use

1. Configure servers in `<project>/.adlc/codemode.json`. Write secrets as `"$NAME"`; the runner reads them from the user's environment when it starts the server, and the script never sees them.

   ```json
   {
     "servers": { "demo": { "command": "node", "args": ["server.mjs"], "env": { "TOKEN": "$DEMO_TOKEN" } } },
     "readOnly": { "demo": ["has_token"] },
     "requireApproval": { "demo": ["get_secret"] }
   }
   ```

2. **The user trusts it, in their own terminal:** `node codemode/runner.mjs trust`. It shows each command and every variable it gets, and records a hash of the file and of the server files inside the project that it names. The record lives in `~/.config/adlc-3d/codemode-trust.json` in the user's real home folder, found from the system's user database, so `HOME` or `XDG_CONFIG_HOME` cannot point the runner at another record. A config may not set `PATH`, `NODE_OPTIONS`, `LD_*`, `DYLD_*` or similar variables. Any change to the file or to a named server file needs trust again.
3. `node codemode/runner.mjs types` prints TypeScript declarations for every tool, marking those that need approval.
4. Write a script in `.adlc/codemode/` (add `.adlc/codemode/` to `.gitignore`) and run it: `node codemode/runner.mjs run .adlc/codemode/plan.ts --stats`.

## What trust protects against, and what it does not

Trust stops a repository you cloned from running its own commands, or reading your secrets, through Code Mode. It does not stop a model that is actively trying to get round it: Claude can already write and run any code through its Bash tool, so that boundary is Claude Code's own permission prompts and sandbox, not this runner. The Bash guard's rule against running `trust` is a speed bump in the same way, not a wall.

## Approvals

Every tool needs the user's approval unless its name reads as a read (`get*`, `list*`, `search*`, `read*`, `describe*`, `view*`, `show*`, `find*`, `count*`, `fetch*`) and contains no write word (so `get_or_create_user` and `findOneAndUpdate` need approval), or the trusted config lists it under `readOnly`; `requireApproval` overrides both. A refused call fails in the script, the runner keeps the script and names what to approve, and after the user approves in chat the same script runs again with `--approve demo.create_item`. The runner lists the approved changes that already ran, since a second run repeats them.

The tracker binding, `tracker.run({ args: [...] })`, runs read commands freely (`board`, `ready`, `gate status`, `release notes`, and `metrics` or `sprint report` with `--print`). Any other command needs approval as `tracker.<command>`, for example `tracker.push`; `init`, `config`, `approvers` and `secrets` are never available, and `--file` and `--project` are refused.

## Limits

`--timeout` (120 s), `--max-calls` (200), every message counted, messages over 1 MB or of the wrong shape stop the script, a 128 MB heap for the script process (which also bounds how large a message it can build), output cut at 50,000 characters. The script process ends if the runner goes away. The script is deleted after a successful run unless `--keep` is passed; scripts left in the folder are removed after a day. On a timeout or when the runner stops, the script, the servers and the tracker are killed with everything they started.

## Measured (Node 26.7, macOS)

| | Memory |
|---|---|
| Script process | 80 to 97 MB |
| Runner | 54 to 62 MB |
| Each local MCP server | about 54 MB (the fake server; real ones vary) |

The same at 20 and 200 concurrent calls; a 5,000-call burst kept the runner at about 62 MB, with the budget refusing calls after 200. Inside a sandbox that hides processes (Claude Code's on macOS), `--stats` reports the script and servers as unknown.

## Isolation, and what it does not cover

Checked on Node 26: file reads and writes, child processes, workers, `fetch`, sockets, DNS, UDP, `process.binding`, addons, WASI, the inspector and SQLite are blocked; the environment is empty; process signals, including `_debugProcess`, are disabled. It still leaks a little information (`os.userInfo`, and the command line through `process.report`) but has no way out. Node's permission model is weaker isolation than a V8 isolate in Cloudflare Workers; run the runner through Claude Code's Bash tool so Claude Code's sandbox applies as well. Node 22 and 24 let DNS lookups through, so the runner refuses Node older than 25.

## Not done in the prototype

- Claude Code's own MCP connections (Figma, Slack, Atlassian) cannot be reused: Claude Code keeps those sign-ins. Only servers in the trusted config and the tracker are available
- Remote (HTTP) MCP servers, OAuth sign-in, and MCP resources and prompts
- Windows has not been tested (process groups and the permission model differ)
- Not wired into the lifecycle, the agents or the hooks beyond the trust guard
