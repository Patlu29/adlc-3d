#!/usr/bin/env node
// Golden test for the hooks: on a project with no docs/stack.json, the hooks must behave exactly as
// they did in 4.7.0. `node scripts/golden-hooks.mjs --record` writes the snapshot (done once, from
// 4.7.0); without it, the current hooks are compared with the snapshot.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HOOKS = join(dirname(fileURLToPath(import.meta.url)), "..", "hooks");
const SNAPSHOT = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "hooks-golden.json");
const root = realpathSync(mkdtempSync(join(tmpdir(), "adlc-golden-")));
const project = join(root, "app");
const file = (rel, text = "x") => {
  mkdirSync(dirname(join(project, rel)), { recursive: true });
  writeFileSync(join(project, rel), text);
};
file("docs/project-status.md", "# Project status\n");
file("src/ui/Panel.tsx", "export function Panel() {\n  console.log('x');\n  const a: any = 1;\n  return a;\n}\n");
file("src/scene/Camera.ts", "export const c = 1;\n");
file("server/index.ts", "eval('1');\n");
file("tests/e2e/a.spec.ts", "test.only('a', () => {});\n");

const paths = ["src/scene/Camera.ts", "src/scene/shaders/x.glsl", "src/ui/Panel.tsx", "src/state/store.ts", "server/index.ts", "docs/api.md", "docs/requirements/r.md", "docs/architecture.md", "vite.config.ts", "package.json", "package-lock.json", "node_modules/a/b.js", "dist/index.html", ".env", ".env.local", ".env.example", "assets/source/model.blend", "docs/project-status.md", "docs/lifecycle/x.md", "docs/tracker/board.md", "docs/incidents/INC-1.md", "docs/metrics/runs.jsonl", "docs/security/review.md", "docs/code-review.md", "docs/handoffs/qa-engineer.md", "tests/e2e/a.spec.ts", "src/lib/util.ts", "public/models/a.glb", ".github/workflows/ci.yml"];
const agents = ["", "adlc-3d:scene-developer", "adlc-3d:frontend-developer", "adlc-3d:qa-engineer", "adlc-3d:architect", "adlc-3d:performance-optimiser", "other-plugin:helper"];
const cases = [];
for (const rel of paths)
  for (const agent of agents) {
    const base = { cwd: project, session_id: "golden", ...(agent ? { agent_id: "a1" } : {}), tool_input: { file_path: join(project, rel), content: "AKIA" + "Q".repeat(16) }, ...(agent ? { agent_type: agent } : {}) };
    cases.push(["guard.mjs", { ...base, tool_name: "Write" }]);
    cases.push(["guard.mjs", { ...base, tool_name: "Write", tool_input: { file_path: join(project, rel), content: "plain text" } }]);
    cases.push(["review.mjs", { ...base, tool_name: "Edit", tool_input: { file_path: join(project, rel), old_string: "a", new_string: "b" } }]);
  }
const run = (hook, input) => {
  const r = spawnSync(process.execPath, [join(HOOKS, hook)], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, ADLC_HOOKS: "", ADLC3D_HOOKS: "", ADLC_STATE_DIR: join(root, "state") } });
  return `${r.status}|${r.stdout.split(root).join("<ROOT>").trim()}`;
};
const label = (hook, input) => `${hook} ${input.agent_type || "-"} ${input.tool_input.file_path.split(project + "/")[1]}`;
const results = cases.map(([hook, input]) => `${label(hook, input)} => ${run(hook, input)}`);
// 5.0 renamed the plugin from adlc-3d to adlc. The snapshot keeps 4.7.0's own output, so the name in
// the hooks' messages is set aside when comparing, and every case runs a second time with the new
// agent prefix, which must give the same result as the old one.
const unname = (text) => text.replace(/adlc(?:-3d)? (guard|review|connectors):/g, "<plugin> $1:");
const renamed = cases.map(([hook, input]) => {
  const agent = input.agent_type?.replace(/^adlc-3d:/, "adlc:");
  return `${label(hook, input)} => ${run(hook, agent ? { ...input, agent_type: agent } : input)}`;
});
// 5.0.0-beta.3 moved the developers to the adlc-pack-3d-web plugin: under that name they must
// behave the same too.
const MOVED = ["scene-developer", "frontend-developer", "performance-optimiser", "technical-artist", "backend-developer"];
const packed = cases.map(([hook, input]) => {
  const short = input.agent_type?.split(":")[1];
  const agent = MOVED.includes(short) ? `adlc-pack-3d-web:${short}` : input.agent_type;
  return `${label(hook, input)} => ${run(hook, agent ? { ...input, agent_type: agent } : input)}`;
});
if (process.argv.includes("--record")) {
  writeFileSync(SNAPSHOT, `${JSON.stringify(results, null, 1)}\n`);
  console.log(`Recorded ${results.length} hook results.`);
} else {
  const expected = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
  // The snapshot was recorded on macOS, where the guard lower-cases paths because the file system
  // ignores case; Linux keeps the case. Compare without case so the test means the same on both.
  const same = (r, i) => unname(r).toLowerCase() === unname(String(expected[i])).toLowerCase();
  const diffs = [...results.filter((r, i) => !same(r, i)), ...renamed.filter((r, i) => !same(r, i)).map((r) => `(adlc: prefix) ${r}`), ...packed.filter((r, i) => !same(r, i)).map((r) => `(3D pack prefix) ${r}`)];
  if (diffs.length || results.length !== expected.length) {
    console.error(`${diffs.length} hook result(s) differ from 4.7.0:\n${diffs.slice(0, 10).join("\n")}`);
    process.exit(1);
  }
  console.log(`All ${results.length} hook results match 4.7.0, under the adlc-3d, adlc and adlc-pack-3d-web agent names.`);
}
