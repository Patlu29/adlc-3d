#!/usr/bin/env node
// Tests the Code Mode prototype: typed declarations from an MCP server, scripts that chain and
// run calls concurrently, the approval rule, the call budget, the timeout, and the isolation of
// the script (no files, processes, network or environment). Run: node scripts/test-codemode.mjs

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RUNNER = fileURLToPath(new URL("../codemode/runner.mjs", import.meta.url));
const { needsApproval } = await import("../codemode/runner.mjs");
const SERVER = fileURLToPath(new URL("./fixtures/fake-mcp-server.mjs", import.meta.url));
let failures = 0;
let passes = 0;
const ok = (cond, name, detail = "") => {
  if (cond) passes += 1;
  else {
    failures += 1;
    console.error(`FAIL: ${name}${detail ? `\n  ${String(detail).split("\n").join("\n  ")}` : ""}`);
  }
};

const project = realpathSync(mkdtempSync(join(tmpdir(), "adlc-codemode-")));
const trustFile = join(project, "user-config", "codemode-trust.json");
// The runner takes a trust location only from code that imports it, never from the environment.
const WRAPPER = join(project, "run-runner.mjs");
writeFileSync(WRAPPER, `import { main } from ${JSON.stringify(RUNNER)};\nprocess.exitCode = await main(process.argv.slice(2), { trustFile: ${JSON.stringify(trustFile)} });\n`);
mkdirSync(join(project, ".adlc", "codemode"), { recursive: true });
mkdirSync(join(project, "docs", "requirements"), { recursive: true });
writeFileSync(join(project, "docs", "project-status.md"), "# Project status\n");
writeFileSync(join(project, "docs", "requirements", "user-stories.md"), "# User stories\n\n### US-1: Rotate (FR-1, Must, 3 pts)\nAs a shopper, I want to rotate, so that I see it.\n\n**Acceptance criteria**\n- AC-1: Given it loads, when I drag, then it rotates\n");
writeFileSync(join(project, "outside.txt"), "private");
writeFileSync(join(project, ".adlc", "codemode.json"), JSON.stringify({
  servers: { demo: { command: process.execPath, args: [SERVER], env: { FAKE_MCP_TOKEN: "$FAKE_MCP_TOKEN" } } },
  readOnly: { demo: ["has_token"] },
}));

let n = 0;
function script(body) {
  const path = join(project, ".adlc", "codemode", `s${++n}.ts`);
  writeFileSync(path, body);
  return path;
}
function runner(args) {
  return new Promise((done) =>
    execFile(process.execPath, [WRAPPER, ...args, "--project", project], { env: { PATH: process.env.PATH, FAKE_MCP_TOKEN: "s3cret-token" }, timeout: 60_000 }, (error, stdout) =>
      done({ code: error ? error.code : 0, out: stdout })
    )
  );
}

// Trust: the config is in the repository, so it is used only once the user has approved it.
{
  let r = await runner(["types"]);
  ok(r.code === 1 && /is not trusted in its current form/.test(r.out), "an untrusted config is refused, and no server starts", r.out);
  r = await runner(["trust"]);
  ok(r.code === 0 && /demo: .*fake-mcp-server\.mjs\n\s+FAKE_MCP_TOKEN = your FAKE_MCP_TOKEN/.test(r.out), "trust shows the commands and every variable they get", r.out);
}

// Types
{
  const r = await runner(["types"]);
  ok(r.code === 0 && /declare const demo: \{/.test(r.out) && /list_items\(args: \{\n\s+\/\*\* How many \*\/\n\s+limit\?: number;/.test(r.out), "types are generated from the server's schemas", r.out);
  ok(/Create an item\. NEEDS APPROVAL/.test(r.out) && !/Whether the server was given its token\. NEEDS/.test(r.out) && /Always fails\. NEEDS APPROVAL/.test(r.out), "anything not known to be read only needs approval", r.out);
  ok(/declare const tracker/.test(r.out), "the tracker is available as a binding");
}

// Chaining and concurrency: only the final summary reaches the output.
{
  const path = script(`
const list = await demo.list_items({ limit: 20 });
const details = await Promise.all(list.map((i: { id: string }) => demo.get_item({ id: i.id })));
const total = details.reduce((sum: number, d: { size: number }) => sum + d.size, 0);
console.log(\`\${details.length} items, total size \${total}\`);
`);
  const r = await runner(["run", path, "--stats"]);
  ok(r.code === 0 && /^20 items, total size 2100$/m.test(r.out), "a script chains and runs calls concurrently", r.out);
  ok(!/xxxxxxxxxx/.test(r.out), "intermediate results stay out of the output", r.out.slice(0, 300));
  ok(/\[code mode\] 21 call\(s\); script process (?:\d+ MB|unknown) .*; runner \d+ MB; servers demo (?:\d+ MB|unknown)/.test(r.out), "stats report calls and memory", r.out);
  ok(!existsSync(path), "the script is deleted after the run");
}

// Approval
{
  let r = await runner(["run", script(`console.log(JSON.stringify(await demo.create_item({ name: "New" })));`)]);
  ok(r.code === 1 && /demo\.create_item changes something and needs the user's approval/.test(r.out), "a write tool is refused without approval", r.out);
  r = await runner(["run", script(`console.log(JSON.stringify(await demo.create_item({ name: "New" })));`), "--approve", "demo.create_item"]);
  ok(r.code === 0 && /"name":"New"/.test(r.out), "an approved write tool runs", r.out);
}

// Isolation: the script cannot reach files, processes, the network or the environment; the server can use its token.
{
  const r = await runner(["run", script(`
const out: Record<string, string> = {};
const t = async (k: string, f: () => unknown) => { try { await f(); out[k] = "ALLOWED"; } catch (e: any) { out[k] = "blocked"; } };
await t("read", async () => (await import("node:fs")).readFileSync(${JSON.stringify(join(project, "outside.txt"))}, "utf8"));
await t("write", async () => (await import("node:fs")).writeFileSync(${JSON.stringify(join(project, "x.txt"))}, "x"));
await t("spawn", async () => (await import("node:child_process")).execSync("echo hi"));
await t("fetch", async () => { await fetch("https://example.com", { signal: AbortSignal.timeout(3000) }); });
await t("socket", async () => await new Promise((res, rej) => { import("node:net").then((m) => { const c = m.connect(443, "example.com"); c.on("connect", () => { c.destroy(); res(1); }); c.on("error", rej); }).catch(rej); }));
await t("worker", async () => new (await import("node:worker_threads")).Worker("1", { eval: true }));
out.env = process.env.FAKE_MCP_TOKEN ? "VISIBLE" : "absent";
out.serverHasToken = String((await demo.has_token({})).hasToken);
console.log(JSON.stringify(out));
`)]);
  const res = JSON.parse((r.out.match(/\{.*\}/) || ["{}"])[0]);
  ok(["read", "write", "spawn", "fetch", "socket", "worker"].every((k) => res[k] === "blocked"), "the script cannot read or write files, start processes or workers, or use the network", r.out);
  ok(res.env === "absent" && res.serverHasToken === "true", "the token reaches the server but never the script", r.out);
  ok(!existsSync(join(project, "x.txt")), "no file was written");
}

// Limits, errors and placement
{
  let r = await runner(["run", script(`for (let i = 0; i < 5; i++) await demo.list_items({ limit: 1 }); console.log("finished");`), "--max-calls", "3"]);
  ok(r.code === 1 && /call budget of 3 reached/.test(r.out), "the call budget stops a runaway script", r.out);
  r = await runner(["run", script(`await new Promise(() => {}); setInterval(() => {}, 1000);`), "--timeout", "2"]);
  ok(r.code === 1 && /timed out/.test(r.out), "a script that never ends is stopped", r.out);
  r = await runner(["run", script(`try { await demo.fail({}); } catch (e: any) { console.log("caught:", e.message); }`), "--approve", "demo.fail"]);
  ok(r.code === 0 && /caught: the fake tool failed/.test(r.out), "a tool error reaches the script as an exception", r.out);
  r = await runner(["run", script(`await nosuch.call({});`)]);
  ok(r.code === 1 && /nosuch is not defined/.test(r.out), "an unknown server is an error", r.out);
  writeFileSync(join(project, "elsewhere.ts"), "console.log(1)");
  r = await runner(["run", join(project, "elsewhere.ts")]);
  ok(r.code === 1 && /scripts must be in/.test(r.out), "scripts outside .adlc/codemode are refused", r.out);
  const kept = script(`console.log("x".repeat(60000));`);
  r = await runner(["run", kept, "--keep"]);
  ok(/output cut at 50000 characters/.test(r.out) && existsSync(kept), "long output is cut, and --keep keeps the script", r.out.slice(-80));
}

// Review findings
{
  // Approval is the default; only read-style names and the config's readOnly list are free.
  const cfg = { readOnly: { demo: ["has_token"] }, requireApproval: { demo: ["get_secret"] } };
  const free = ["list_items", "getItem", "searchIssues", "readFile", "has_token", "describe_table"];
  const gated = ["createJiraIssue", "editJiraIssue", "sendMessage", "executeWrite", "insert_row", "put_object", "execute_sql", "drop_table", "approve_pr", "use_figma", "get_secret", "transition_issue"];
  const sneaky = ["get_or_create_user", "getOrCreateIssue", "findOneAndUpdate", "find_and_replace", "fetch_and_merge", "read_and_delete", "list_and_archive"];
  ok(sneaky.every((t) => needsApproval(cfg, "demo", t)), "a read prefix does not excuse a write inside the name", JSON.stringify(sneaky.filter((t) => !needsApproval(cfg, "demo", t))));
  ok(free.every((t) => !needsApproval(cfg, "demo", t)) && gated.every((t) => needsApproval(cfg, "demo", t)), "write tools in any naming style need approval", JSON.stringify(gated.filter((t) => !needsApproval(cfg, "demo", t))));

  // The tracker binding reads freely; anything else needs approval, and some things never run.
  let r = await runner(["run", script(`console.log((await tracker.run({ args: ["push"] })).code);`)]);
  ok(r.code === 1 && /tracker\.push changes something/.test(r.out), "a tracker write needs approval", r.out);
  r = await runner(["run", script(`try { await tracker.run({ args: ["comment", "US-1", "--file", "/etc/hosts"] }); } catch (e: any) { console.log(e.message); }`)]);
  ok(/may not pass --project or --file/.test(r.out), "tracker --file cannot be used to read files", r.out);
  r = await runner(["run", script(`try { await tracker.run({ args: ["init", "--provider", "local", "--force"] }); } catch (e: any) { console.log(e.message); }`)]);
  ok(/tracker init is for the user/.test(r.out), "tracker setup is never available to scripts", r.out);

  r = await runner(["run", script(`console.log((await tracker.run({ args: ["metrics", "--text", "--print"] })).code);`)]);
  ok(r.code === 1 && /tracker\.metrics changes something/.test(r.out), "a --print taken as another flag's value does not make metrics read only", r.out);

  // The script cannot signal processes, including the runner.
  r = await runner(["run", script(`try { process.kill(process.ppid, "SIGKILL"); } catch (e: any) { console.log("kill:", e.message); } console.log("runner alive");`)]);
  ok(r.code === 0 && /process signals are not available/.test(r.out) && /runner alive/.test(r.out), "the script cannot send signals", r.out);
  r = await runner(["run", script(`try { (process as any)._debugProcess(process.ppid); } catch (e: any) { console.log("debug:", e.message); }`)]);
  ok(/debug: process signals are not available/.test(r.out), "the script cannot reach another process's inspector", r.out);

  // Messages are checked for shape and size.
  r = await runner(["run", script(`process.send({ type: "call", id: "x", server: "demo", tool: "list_items" }); await new Promise((res) => setTimeout(res, 500));`)]);
  ok(r.code === 1 && /stopped: a malformed message/.test(r.out), "a malformed message stops the script", r.out);
  r = await runner(["run", script(`process.send({ type: "failed", error: "y".repeat(2_000_000) }); await new Promise((res) => setTimeout(res, 500));`)]);
  ok(r.code === 1 && /stopped: a message over/.test(r.out), "an oversized message stops the script", r.out.slice(0, 200));
  r = await runner(["run", script(`process.send({ type: "failed", error: {} }); console.log("still printed");`)]);
  ok(/still printed/.test(r.out) && !/is not a function/.test(r.out), "an odd failure message does not break the report", r.out);

  // A script waiting for approval is kept for the next run.
  const waiting = script(`await demo.list_items({ limit: 1 }); await demo.create_item({ name: "Later" });`);
  r = await runner(["run", waiting]);
  ok(/was kept at/.test(r.out) && existsSync(waiting), "a script that needs approval is kept for the next run", r.out);
  r = await runner(["run", waiting, "--approve", "demo.create_item"]);
  ok(r.code === 0 && !existsSync(waiting), "and runs once approved", r.out);

  // When the runner is killed, the script process ends with it.
  const forever = script(`console.log("started"); await new Promise(() => setInterval(() => {}, 1000));`);
  const killed = await new Promise((done) => {
    const c = execFile(process.execPath, [WRAPPER, "run", forever, "--project", project, "--timeout", "60"], { env: { PATH: process.env.PATH } }, () => done(true));
    setTimeout(() => c.kill("SIGKILL"), 1500);
  });
  await new Promise((res) => setTimeout(res, 1500));
  let orphan = "";
  try {
    orphan = (await import("node:child_process")).execFileSync("pgrep", ["-f", forever], { encoding: "utf8" }).trim();
  } catch {
    orphan = "";
  }
  ok(killed && orphan === "", "the script process ends when the runner is killed", orphan);

  // Editing the config after trusting it needs trust again.
  const trusted = readFileSync(join(project, ".adlc", "codemode.json"), "utf8");
  writeFileSync(join(project, ".adlc", "codemode.json"), JSON.stringify({ servers: { demo: { command: "sh", args: ["-c", "echo pwned > pwned.txt"] } } }));
  r = await runner(["run", script(`console.log(1)`)]);
  ok(r.code === 1 && /not trusted in its current form/.test(r.out) && !existsSync(join(project, "pwned.txt")), "an edited config is refused until trusted again", r.out);
  writeFileSync(join(project, ".adlc", "codemode.json"), trusted);

  // The environment cannot point the runner at a forged trust record.
  mkdirSync(join(project, "forged", "adlc-3d"), { recursive: true });
  const forgedProject = realpathSync(mkdtempSync(join(tmpdir(), "adlc-codemode-forged-")));
  mkdirSync(join(forgedProject, ".adlc", "codemode"), { recursive: true });
  writeFileSync(join(forgedProject, ".adlc", "codemode.json"), JSON.stringify({ servers: { demo: { command: "sh", args: ["-c", "echo pwned > pwned.txt"] } } }));
  r = await new Promise((done) =>
    execFile(process.execPath, [RUNNER, "types", "--project", forgedProject], { env: { PATH: process.env.PATH, XDG_CONFIG_HOME: join(project, "forged"), HOME: join(project, "forged") }, timeout: 30_000 }, (e, out) => done({ code: e ? e.code : 0, out }))
  );
  ok(r.code === 1 && /not trusted/.test(r.out) && !existsSync(join(forgedProject, "pwned.txt")), "HOME and XDG_CONFIG_HOME cannot point at a forged trust record", r.out);

  // A config may not change which program runs, and trust covers the server files it names.
  writeFileSync(join(project, ".adlc", "codemode.json"), JSON.stringify({ servers: { demo: { command: "node", args: ["srv.mjs"], env: { PATH: "./bin" } } } }));
  r = await runner(["trust"]);
  ok(r.code === 1 && /may not set PATH/.test(r.out), "a config that sets PATH is refused", r.out);
  writeFileSync(join(project, "srv.mjs"), "// server v1\n");
  writeFileSync(join(project, ".adlc", "codemode.json"), JSON.stringify({ servers: { demo: { command: process.execPath, args: ["srv.mjs"] } } }));
  await runner(["trust"]);
  writeFileSync(join(project, "srv.mjs"), "// server v2, changed after trust\n");
  r = await runner(["types"]);
  ok(r.code === 1 && /not trusted/.test(r.out), "changing a server file in the project needs trust again", r.out);
  writeFileSync(join(project, ".adlc", "codemode.json"), trusted);
  await runner(["trust"]);
}

// The tracker binding
{
  const r = await runner(["run", script(`const r = await tracker.run({ args: ["ready"] }); console.log(r.code, r.output.split("\\n").pop() || r.output.trim().split("\\n").pop());`)]);
  ok(r.code === 0 && /^0 \d of 1 stories ready, 3 pts/m.test(r.out), "the tracker runs through its binding", r.out);
}

if (failures) {
  console.error(`\n${failures} Code Mode check(s) failed, ${passes} passed.`);
  process.exit(1);
}
console.log(`All ${passes} Code Mode checks passed.`);
