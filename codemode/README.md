# Code Mode (prototype)

The model writes one TypeScript script that calls tools as typed methods, and this runner executes it on the user's own machine. It is the local counterpart of Cloudflare's Code Mode: intermediate results stay inside the script, and only what the script prints reaches the conversation.

```text
Claude calls run_script (MCP server, mcp-server.mjs)  or  node codemode/runner.mjs run (Bash)
  model-written script (.adlc/codemode/*.ts)
    runs in host.mjs: Node 25+ with --permission, an empty environment and no process signals
    may not read or write files, start processes or workers, or use the network
    every call goes over IPC to
  runner.mjs (trusted): holds the trusted config and credentials, checks approvals and the call budget
    calls the tracker, MCP servers over stdio, or remote MCP servers over Streamable HTTP (mcp-client.mjs)
```

## Turn it on for a project

1. **Write `<project>/.adlc/codemode.json`.** Without this file Code Mode is off. The plugin's `codemode` MCP server then lists no tools, so it costs no context.

   A config can do three things:
   - **Define servers.** Give a command for a local server, or a URL for a remote one.
   - **Import servers by name** from your Claude Code MCP configuration.
   - **Set approval patterns:** `readOnly` and `requireApproval`.

   ```json
   {
     "servers": {
       "demo": { "command": "node", "args": ["server.mjs"], "env": { "TOKEN": "${DEMO_TOKEN}" } },
       "linear": { "type": "http", "url": "https://mcp.linear.app/mcp", "headers": { "Authorization": "Bearer ${LINEAR_API_KEY}" } }
     },
     "import": { "github": "github", "my_db": "my-db" },
     "readOnly": { "demo": ["has_token"] },
     "requireApproval": { "demo": ["get_secret"] }
   }
   ```

   - **Secrets come from your environment.** Write them as `${NAME}` or `${NAME:-default}`, as in Claude Code's `.mcp.json`; a whole value of `"$NAME"` also works. The runner fills them in when it connects. The script never sees them, and nothing prints them.
   - **Where `import` looks**, in Claude Code's order, the first that has the name winning:
     1. local scope: `~/.claude.json`, under `projects["<project path>"].mcpServers`;
     2. project scope: `<project>/.mcp.json`;
     3. user scope: `~/.claude.json`, under `mcpServers`.
   - **Renaming.** A server name that is not a script name, such as `my-db`, is renamed with an object, as shown above.
   - **What cannot be imported:**
     - Connectors added in claude.ai, and servers that plugins declare, live elsewhere.
     - Servers that sign in with OAuth inside Claude Code: see below.
     - The older SSE transport is refused.
   - **Remote addresses** must use https; plain http is accepted only for localhost.

2. **You trust it, in your own terminal:**

   ```bash
   node "<plugin folder>/codemode/runner.mjs" trust --project .
   ```

   - **What it shows:** each server's command or address, where it was imported from, and for every variable and header, *where its value comes from* (your environment, or written in the config). Values are never shown.
   - **What it records:** a hash of the config, of the imported definitions, and of any server file inside the project that a command names. The record is kept in `~/.config/adlc-3d/codemode-trust.json`, in your real home folder from the system's user database, so `HOME` cannot redirect it.
   - **When to trust again:** after any change to any of those files or definitions, including an imported server in `~/.claude.json` or `.mcp.json`.
   - **What may not be set:** `PATH`, `NODE_OPTIONS`, `LD_*`, `DYLD_*` and similar variables.
   - **Who runs it:** Claude never runs `trust`; the Bash guard refuses it.

3. **Restart Claude Code** (or run `/mcp`), so the `codemode` server lists its tools:
   - `codemode_types`: TypeScript declarations for every tool, marking those that need approval.
   - `run_script`: runs a script given as text, and reports calls, memory and timing.
   - `run_script_approved`: runs a script that `run_script` kept, with the calls you approved in chat, for example `github.create_issue`. **Keep this one out of your permission allow rules**, so Claude Code asks you every time.

   Without the MCP server, the same works from Bash:

   ```bash
   node codemode/runner.mjs types
   node codemode/runner.mjs run .adlc/codemode/plan.ts --stats
   ```

Add `.adlc/codemode/` to `.gitignore`.

## What trust protects against, and what it does not

Trust stops a repository you cloned from running its own commands, or reading your secrets, through Code Mode. It does not stop a model that is actively trying to get round it: Claude can already write and run any code through its Bash tool, so that boundary is Claude Code's own permission prompts and sandbox, not this runner. The Bash guard's rule against running `trust` is a speed bump in the same way, not a wall.

## Approvals

**What runs without approval.** A tool's name must read as a read: `get*`, `list*`, `search*`, `read*`, `describe*`, `view*`, `show*`, `find*`, `count*` or `fetch*`. It must also contain no write word, so `get_or_create_user` and `findOneAndUpdate` still need approval. A tool the trusted config lists under `readOnly` also runs freely. `requireApproval` overrides both.

**What happens when a call needs approval.**
1. The call fails inside the script.
2. The runner keeps the script and names what to approve.
3. Once you approve in chat, the same script runs again with that approval: `run_script_approved`, or `--approve demo.create_item` from Bash.

The runner lists the approved changes that already ran, since a second run repeats them.

**The tracker binding.** `tracker.run({ args: [...] })` runs read commands freely: `board`, `ready`, `gate status` and `release notes`, plus `metrics` and `sprint report` when given `--print`. Any other command needs approval as `tracker.<command>`, for example `tracker.push`. `init`, `config`, `approvers` and `secrets` are never available, and `--file` and `--project` are refused.

## Remote servers

The runner speaks Streamable HTTP (MCP 2025-06-18):
- JSON-RPC goes over POST, answered with either JSON or server-sent events.
- The session id and protocol version headers are kept for the life of the connection.
- The session is closed with DELETE at the end of a run.
- Redirects are refused, so headers cannot be carried to another host.
- Answers are capped at 10 MB, and each request times out after 60 seconds.

If a server refuses the credentials (401 or 403), the error says so without the value.

**Why OAuth sign-ins cannot be reused.** Most hosted MCP servers (Slack, Figma, Atlassian, and others like them) sign in with OAuth. Claude Code keeps those tokens in its own store, out of reach of plugins, and connectors added in claude.ai never reach this machine. So the runner can use a hosted server only through an API key or token sent as a header.

**The next step, designed but not built: Code Mode's own OAuth sign-in.** The MCP authorisation spec allows it:
1. **Find the authorisation server.** An unauthenticated request returns 401 with `WWW-Authenticate` pointing at the server's protected resource metadata (RFC 9728). That metadata names the authorisation server, whose metadata gives the endpoints (RFC 8414).
2. **Register as a client.** Use dynamic client registration (RFC 7591) where the server offers it. Slack, for example, does not: its MCP server needs a pre-registered client id, as its plugin's `oauth.clientId` shows. For those, the user registers an app and puts its id in the trusted config.
3. **Sign in.** An authorisation code flow with PKCE (S256) and the `resource` parameter (RFC 8707). Run it from a new `node codemode/runner.mjs login <server>` command that the user runs in their own terminal. Like `trust`, it is refused for Claude. It opens the browser, with the callback served on 127.0.0.1 on a random port.
4. **Store the token.** Keep the access and refresh tokens in the macOS keychain through `security add-generic-password` (service `adlc-3d-codemode`, account `<server>@<origin>`), read only by the runner. Use the Credential Manager on Windows and libsecret on Linux. Refresh tokens are rotated. Logging out deletes the entry.
5. **Bind trust to the sign-in.** Trust covers the server's address and client id, so a changed address needs trust again before a stored token is ever sent.

It is held back from this pass for two reasons. It needs a browser flow and a keychain the tests cannot exercise. And a token store is a new place for secrets to leak, which deserves its own review.

## Limits

- **Time and calls:** `--timeout` (120 s) and `--max-calls` (200).
- **Messages:** every message is counted, and a message over 1 MB or of the wrong shape stops the script.
- **Script memory:** a 128 MB heap for the script process, which also bounds how large a message it can build.
- **Output:** cut at 50,000 characters.
- **Lifetime:** the script process ends if the runner goes away. On a timeout, or when the runner stops, the script, the servers and the tracker are killed along with everything they started.
- **Cleanup:** the script is deleted after a successful run unless `--keep` is passed. Scripts left in the folder are removed after a day.

## Measured (Node 26.7, macOS)

| | Memory |
|---|---|
| `codemode` MCP server, idle (Code Mode on or off) | about 55 MB per Claude Code session while the plugin is on; turn it off in `/mcp` if you never use Code Mode |
| Script process | 80 to 97 MB, only while a script runs |
| Runner | 54 to 62 MB on the command line; inside the MCP server it adds about 2 MB |
| Each local MCP server | about 54 MB (the fake server; real ones vary) |
| Each remote MCP server | nothing on this machine beyond the open connection |

The memory was the same at 20 and at 200 concurrent calls. A 5,000-call burst kept the runner at about 62 MB, with the budget refusing calls after 200. Inside a sandbox that hides processes (Claude Code's on macOS), `--stats` reports the script and the servers as unknown.

## Isolation, and what it does not cover

**Checked on Node 26.** The script cannot use any of these: file reads and writes, child processes, workers, `fetch`, sockets, DNS, UDP, `process.binding`, addons, WASI, the inspector or SQLite. Its environment is empty, and process signals, including `_debugProcess`, are disabled.

**What still leaks.** A little information gets out (`os.userInfo`, and the command line through `process.report`), but the script has no way out.

**How strong it is.** Node's permission model is weaker isolation than a V8 isolate in Cloudflare Workers. Node 22 and 24 let DNS lookups through, so the runner refuses Node older than 25.

**Where it runs:**
- **From Bash:** run the runner through Claude Code's Bash tool, so Claude Code's sandbox applies as well.
- **As the `codemode` MCP server:** it runs outside that sandbox, as every MCP server does. Only the script's own isolation and the trust gate apply.

## Not done in the prototype

- Not yet run against real third-party servers here. The tests use a fake stdio server and a fake Streamable HTTP server; the first real run is for the user, once they have trusted a config.
- **OAuth sign-in:** the design is above.
- **MCP resources and prompts, and server-to-client requests:** sampling and elicitation are ignored, since a script cannot answer them.
- **Tool list changes:** the `codemode` server reads whether Code Mode is on when Claude Code lists its tools, so turning it on needs a restart or `/mcp`.
- **Windows** has not been tested: process groups and the permission model differ there.
- **Wiring:** not connected to the lifecycle, the agents or the hooks beyond the trust guard.
