#!/usr/bin/env node
// Checks the plugin for the mistakes that break it silently: bad frontmatter,
// agents that preload a skill that does not exist, references to missing
// agents or skills, and version numbers that have drifted apart.
// Run from the repository root: node scripts/validate-plugin.mjs

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { CONNECTOR_AGENTS } from "../hooks/lib.mjs";
import { PACK_SKILLS } from "../stack/detect.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const fail = (file, message) => errors.push(`${file}: ${message}`);

const REQUIRED_AGENT_SKILLS = ["working-principles", "team-conventions"];
const MAX_DESCRIPTION = 1024;

function readJson(path) {
  try {
    return JSON.parse(readFileSync(join(root, path), "utf8"));
  } catch (error) {
    fail(path, `cannot be parsed as JSON (${error.message})`);
    return null;
  }
}

// Minimal frontmatter reader: "key: value" pairs and "  - item" lists.
function readFrontmatter(path) {
  const text = readFileSync(join(root, path), "utf8");
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    fail(path, "missing frontmatter block");
    return null;
  }
  const data = {};
  let listKey = null;
  for (const line of match[1].split("\n")) {
    const item = line.match(/^\s*-\s+(.*)$/);
    if (item && listKey) {
      data[listKey].push(item[1].trim());
      continue;
    }
    const pair = line.match(/^([A-Za-z-]+):\s*(.*)$/);
    if (!pair) {
      if (line.trim()) fail(path, `frontmatter line not understood: "${line}"`);
      continue;
    }
    const [, key, value] = pair;
    if (value === "") {
      data[key] = [];
      listKey = key;
    } else {
      data[key] = value.replace(/^"(.*)"$/, "$1");
      listKey = null;
    }
  }
  return { data, body: match[2] };
}

// Manifests
const plugin = readJson(".claude-plugin/plugin.json");
const marketplace = readJson(".claude-plugin/marketplace.json");
if (plugin && marketplace) {
  const entry = (marketplace.plugins ?? []).find((p) => p.name === plugin.name);
  if (!entry) {
    fail(".claude-plugin/marketplace.json", `no entry named "${plugin.name}"`);
  } else if (entry.version !== plugin.version) {
    fail(
      ".claude-plugin/marketplace.json",
      `version ${entry.version} does not match plugin.json ${plugin.version}`
    );
  }
  if (!/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(plugin.version ?? "")) {
    fail(".claude-plugin/plugin.json", "version is not in the form 1.2.3");
  }
}
readJson(".mcp.json");

// Skills
const skillNames = readdirSync(join(root, "skills"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const skills = new Map();
for (const name of skillNames) {
  const path = `skills/${name}/SKILL.md`;
  if (!existsSync(join(root, path))) {
    fail(path, "missing");
    continue;
  }
  const parsed = readFrontmatter(path);
  if (!parsed) continue;
  skills.set(name, { path, ...parsed });
  const { data } = parsed;
  if (data.name !== name) fail(path, `name "${data.name}" does not match folder "${name}"`);
  if (!data.description) fail(path, "missing description");
  else if (data.description.length > MAX_DESCRIPTION)
    fail(path, `description is ${data.description.length} characters (limit ${MAX_DESCRIPTION})`);
  else if (!/\b(Use|Preloaded)\b/.test(data.description))
    fail(path, 'description should say when to use the skill ("Use when ...")');
}

// Agents
const agentFiles = readdirSync(join(root, "agents")).filter((file) => file.endsWith(".md"));
const agentNames = new Set();
const agents = [];
for (const file of agentFiles) {
  const path = `agents/${file}`;
  const parsed = readFrontmatter(path);
  if (!parsed) continue;
  agents.push({ path, ...parsed });
  const { data, body } = parsed;
  const expected = file.replace(/\.md$/, "");
  agentNames.add(expected);
  if (data.name !== expected) fail(path, `name "${data.name}" does not match file name`);
  for (const key of ["description", "model"]) {
    if (!data[key]) fail(path, `missing ${key}`);
  }
  // Connector agents inherit tools (so they can see the user's connectors, whatever their names) with
  // the risky built-ins removed; hooks/guard-mcp.mjs keeps them to listed connectors, read only.
  // Every other agent has a fixed tool list without MCP tools.
  if (CONNECTOR_AGENTS.includes(expected)) {
    if (data.tools) fail(path, "a connector agent must not have a tools list (it would hide the connectors); use disallowedTools");
    const removed = String(data.disallowedTools || "").split(/,\s*/);
    for (const tool of ["Agent", "Task", "NotebookEdit"]) if (!removed.includes(tool)) fail(path, `disallowedTools must include ${tool}`);
  } else {
    if (!data.tools) fail(path, "missing tools");
    else if (/mcp__/.test(String(data.tools))) fail(path, "only the connector agents may use MCP tools");
  }
  const preloaded = Array.isArray(data.skills) ? data.skills : [];
  for (const skill of preloaded) {
    if (!skills.has(skill)) fail(path, `preloads skill "${skill}", which does not exist`);
  }
  for (const skill of REQUIRED_AGENT_SKILLS) {
    if (!preloaded.includes(skill)) fail(path, `must preload "${skill}"`);
  }
  for (const heading of ["## How you think", "## Before you start", "## Boundaries", "## Before you report"]) {
    if (!body.includes(heading)) fail(path, `missing section "${heading}"`);
  }
}

// On-demand skills: each core role a pack lists must be able to use the Skill tool, the skill must
// exist in that pack, and the role must not preload it as well (it would be paid for twice).
// An agent given the Skill tool in a fixed list is told to load only its Load first skills.
for (const [pack, roles] of Object.entries(PACK_SKILLS)) {
  for (const [role, names] of Object.entries(roles)) {
    const agent = agents.find((a) => a.data.name === role);
    if (!agent) {
      fail("stack/detect.mjs", `PACK_SKILLS.${pack} names the role ${role}, which is not an agent`);
      continue;
    }
    const tools = String(agent.data.tools || "").split(/,\s*/);
    const removed = String(agent.data.disallowedTools || "").split(/,\s*/);
    if (agent.data.tools ? !tools.includes("Skill") : removed.includes("Skill")) fail(agent.path, `needs the Skill tool to load ${pack} pack skills on demand`);
    for (const name of names) {
      const [plugin, skill] = name.split(":");
      if (plugin !== `adlc-pack-${pack}` || !existsSync(join(root, "packs", pack, "skills", skill, "SKILL.md"))) fail("stack/detect.mjs", `PACK_SKILLS.${pack} lists ${name}, which is not a skill of that pack`);
      if ((agent.data.skills || []).some((s) => s === name || s === skill)) fail(agent.path, `preloads ${name}, which it also loads on demand`);
    }
  }
}
for (const { path, data, body } of agents) {
  if (String(data.tools || "").split(/,\s*/).includes("Skill") && !/Load first/.test(body.slice(body.indexOf("## Boundaries"))))
    fail(path, "has the Skill tool, so its Boundaries must say to load only the skills on the Load first line");
}

// Cross-references in every skill and agent body
const documents = [...skills.values(), ...agents];
for (const { path, body } of documents) {
  for (const [, name] of body.matchAll(/\bthe ([a-z0-9]+(?:-[a-z0-9]+)+) skill\b/g)) {
    if (!skills.has(name)) fail(path, `refers to the "${name}" skill, which does not exist`);
  }
  if (plugin) {
    for (const [, name] of body.matchAll(new RegExp(`${plugin.name}:([a-z0-9-]+)`, "g"))) {
      if (!agentNames.has(name) && !skills.has(name))
        fail(path, `refers to "${plugin.name}:${name}", which is not an agent or skill`);
    }
  }
}

// Every skill should be reachable: preloaded by an agent or invocable by the user
const preloadedAnywhere = new Set(agents.flatMap(({ data }) => data.skills ?? []));
// A skill named as "<plugin>:<skill>" in a command skill is loaded on demand by that command.
const loadedByCommand = new Set();
if (plugin) {
  for (const [, { data, body }] of skills) {
    if (data["user-invocable"] === "false") continue;
    for (const [, name] of body.matchAll(new RegExp(`${plugin.name}:([a-z0-9-]+)`, "g")))
      loadedByCommand.add(name);
  }
}
for (const [name, { path, data }] of skills) {
  if (data["user-invocable"] !== "false") continue;
  if (data["disable-model-invocation"] === "true")
    fail(path, "is hidden from the user and from the model, so nothing can load it");
  if (!preloadedAnywhere.has(name) && !loadedByCommand.has(name))
    fail(path, "is not preloaded by any agent, loaded by any command skill or user-invocable, so nothing can reach it");
}

// The lifecycle: every command that runs it must load the rulebook, and every
// agent named in the rulebook must exist.
const LIFECYCLE = "lifecycle";
const lifecycle = skills.get(LIFECYCLE);
if (!lifecycle) {
  fail(`skills/${LIFECYCLE}/SKILL.md`, "missing; the lifecycle commands depend on it");
} else {
  for (const command of ["build", "change", "incident"]) {
    const skill = skills.get(command);
    if (!skill) fail(`skills/${command}/SKILL.md`, "missing");
    else if (!skill.body.includes(`${plugin?.name}:${LIFECYCLE}`))
      fail(skill.path, `must tell the Tech Lead to load "${plugin?.name}:${LIFECYCLE}"`);
  }
  for (const phase of ["Plan", "Design", "Build", "Verify", "Review", "Release", "Operate and learn"]) {
    if (!new RegExp(`\\|\\s*\\d\\s*\\|\\s*${phase}\\s*\\|`).test(lifecycle.body))
      fail(lifecycle.path, `phase table has no row for "${phase}"`);
  }
  for (const agent of agentNames) {
    if (!lifecycle.body.includes(agent)) fail(lifecycle.path, `no phase names the agent "${agent}"`);
  }
}

// Names this plugin used before. A leftover would point users at a command that no longer exists.
const RETIRED_NAMES = ["application" + "-builder", "3d-web-" + "application" + "-builder", "build" + "-3d-app"];
// README.md and CHANGELOG.md are exempt: their history has to name the old plugin.
const textFiles = [".claude-plugin/plugin.json", ".claude-plugin/marketplace.json"];
for (const file of textFiles) {
  if (!existsSync(join(root, file))) continue;
  const text = readFileSync(join(root, file), "utf8");
  for (const retired of RETIRED_NAMES)
    if (text.includes(retired)) fail(file, `still uses the retired name "${retired}"`);
}
for (const { path, body } of documents) {
  for (const retired of RETIRED_NAMES)
    if (body.includes(retired)) fail(path, `still uses the retired name "${retired}"`);
}

// Hooks: every command must point at a script that exists, and the ownership map in the hooks
// may only name real agents.
const hooksConfig = existsSync(join(root, "hooks/hooks.json")) ? readJson("hooks/hooks.json") : null;
if (!hooksConfig) fail("hooks/hooks.json", "missing");
else {
  for (const [event, groups] of Object.entries(hooksConfig.hooks ?? {})) {
    for (const group of groups) {
      for (const hook of group.hooks ?? []) {
        const script = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/.exec(hook.command ?? "");
        if (!script) fail("hooks/hooks.json", `${event} command does not run a script from \${CLAUDE_PLUGIN_ROOT}`);
        else if (!existsSync(join(root, script[1]))) fail("hooks/hooks.json", `${event} runs ${script[1]}, which does not exist`);
        if (!hook.timeout || hook.timeout > 10) fail("hooks/hooks.json", `${event} hook needs a timeout of 10 seconds or less`);
      }
    }
  }
}
if (existsSync(join(root, "hooks/lib.mjs"))) {
  const { AGENTS, OWNERSHIP } = await import(new URL("../hooks/lib.mjs", import.meta.url));
  for (const name of agentNames)
    if (!AGENTS.includes(name)) fail("hooks/lib.mjs", `AGENTS is missing "${name}"`);
  for (const name of AGENTS)
    if (!agentNames.has(name)) fail("hooks/lib.mjs", `AGENTS names "${name}", which is not an agent`);
  for (const [prefix, owners] of OWNERSHIP) {
    for (const owner of owners)
      if (!agentNames.has(owner)) fail("hooks/lib.mjs", `OWNERSHIP gives "${prefix}" to "${owner}", which is not an agent`);
    const conventions = skills.get("team-conventions");
    if (conventions && !conventions.body.includes(`\`${prefix}`))
      fail("hooks/lib.mjs", `OWNERSHIP lists "${prefix}", which the team-conventions ownership table does not mention`);
  }
}

// The tracker command that the card-tracking and git-flow skills run.
for (const file of ["tracker/cli.mjs", "tracker/cards.mjs", "tracker/clickup.mjs", "tracker/store.mjs", "tracker/notify.mjs", "tracker/sprints.mjs", "tracker/metrics.mjs", "tracker/github.mjs", "hooks/runs.mjs", "scripts/test-github.mjs"])
  if (!existsSync(join(root, file))) fail(file, "missing; the card-tracking skill runs it");
for (const { path, body } of skills.values()) {
  for (const [, file] of body.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s`]+)/g))
    if (!existsSync(join(root, file))) fail(path, `runs \${CLAUDE_PLUGIN_ROOT}/${file}, which does not exist`);
}

// Behaviour eval cases for `claude plugin eval`. A light check of the fields the runner needs,
// without a YAML parser: schema, a name matching the folder, a prompt, graders and the scaffold file.
const evalsDir = join(root, "evals");
if (existsSync(evalsDir)) {
  let cases = 0;
  for (const name of readdirSync(evalsDir)) {
    const caseFile = join(evalsDir, name, "case.yaml");
    if (!existsSync(caseFile)) continue;
    cases += 1;
    const text = readFileSync(caseFile, "utf8");
    const rel = `evals/${name}/case.yaml`;
    if (!/^schema_version:\s*"1\.1"\s*$/m.test(text)) fail(rel, 'needs schema_version: "1.1"');
    if (!new RegExp(`^name:\\s*${name}\\s*$`, "m").test(text)) fail(rel, `name must be ${name}, the folder name`);
    if (!/^\s+prompt:\s*\S/m.test(text)) fail(rel, "has no execution prompt");
    if (!/^graders:\s*$/m.test(text) || !/^\s+-\s+name:/m.test(text)) fail(rel, "has no graders");
    const scaffold = /^\s+scaffold_script:\s*(\S+)/m.exec(text);
    if (scaffold && !existsSync(join(evalsDir, name, scaffold[1]))) fail(rel, `scaffold_script ${scaffold[1]} does not exist`);
    for (const m of text.matchAll(/\/adlc(?:-3d)?:([\w-]+)/g)) if (!skills.has(m[1])) fail(rel, `prompt uses /adlc:${m[1]}, which is not a skill`);
  }
  if (!cases) fail("evals/", "has no case.yaml");
}

// The plugin's own workflows: actions pinned by commit, no expression of any kind inside a shell
// command (values reach commands only through env entries), no pull_request_target or workflow_run,
// and the evals workflow manual only, behind its environment, read only, with a cost ceiling.
const workflowsDir = join(root, ".github", "workflows");
const indentOf = (line) => line.length - line.trimStart().length;
const meaningful = (line) => line.trim() && !line.trim().startsWith("#");
// The lines indented under a top-level key, such as "on:" or "permissions:".
function topBlock(lines, key) {
  const start = lines.findIndex((l) => new RegExp(`^${key}:\\s*(#.*)?$`).test(l));
  if (start < 0) return null;
  const block = [];
  for (const l of lines.slice(start + 1)) {
    if (meaningful(l) && indentOf(l) === 0) break;
    block.push(l);
  }
  return block.filter(meaningful);
}
if (existsSync(workflowsDir)) {
  for (const name of readdirSync(workflowsDir).filter((f) => /\.ya?ml$/.test(f))) {
    const rel = `.github/workflows/${name}`;
    const text = readFileSync(join(workflowsDir, name), "utf8");
    const lines = text.split(/\r?\n/);
    if (/pull_request_target|workflow_run/.test(text)) fail(rel, "uses pull_request_target or workflow_run, which run with secrets on untrusted code");
    for (const m of text.matchAll(/\buses:\s*["']?([^\s#,}"']+)/g))
      if (!m[1].startsWith("./") && !/@[0-9a-f]{40}$/.test(m[1])) fail(rel, `${m[1]} is not pinned to a full commit SHA`);
    let runKey = -1;
    lines.forEach((line, i) => {
      if (runKey >= 0 && meaningful(line) && indentOf(line) <= runKey) runKey = -1;
      if (runKey >= 0 && line.includes("${{")) fail(rel, `line ${i + 1} has an expression inside a run command; pass the value through env instead`);
      const run = /^(\s*(?:-\s+)?)run:\s*(.*)$/.exec(line) || /[{,]\s*run:\s*(.*)$/.exec(line);
      if (!run) return;
      const rest = run.length === 3 ? run[2] : run[1];
      if (rest.includes("${{")) fail(rel, `line ${i + 1} has an expression inside a run command; pass the value through env instead`);
      // Block scalars and plain or quoted values continued on deeper-indented lines are all part of the command.
      if (run.length === 3) runKey = run[1].length;
    });
    if (name === "evals.yml") {
      const on = topBlock(lines, "on") || [];
      const keyIndent = Math.min(...on.map(indentOf));
      const triggers = on.filter((l) => indentOf(l) === keyIndent).map((l) => l.trim().replace(/:.*$/, ""));
      if (!triggers.length || triggers.some((t) => t !== "workflow_dispatch")) fail(rel, "must run only on workflow_dispatch");
      const permissions = topBlock(lines, "permissions");
      if (!permissions || permissions.length !== 1 || !/^\s+contents:\s*read\s*$/.test(permissions[0])) fail(rel, "must have top-level permissions of exactly contents: read");
      if (lines.some((l) => /^\s+permissions:/.test(l))) fail(rel, "must not set permissions on a job");
      if (!/^\s+environment:\s*(evals|\{\s*name:\s*evals\s*\})\s*$/m.test(text) && !/^\s+environment:\s*\n\s+name:\s*evals\s*$/m.test(text))
        fail(rel, "must run in the evals environment, which holds the API key");
      if (!lines.some((l) => meaningful(l) && l.replace(/\s#.*$/, "").includes("--max-cost-usd"))) fail(rel, "must pass --max-cost-usd");
    }
  }
}

// Governance files a corporate review expects.
for (const file of ["LICENSE", "SECURITY.md", "CONTRIBUTING.md", "CHANGELOG.md", ".github/CODEOWNERS"])
  if (!existsSync(join(root, file))) fail(file, "missing");
if (plugin && existsSync(join(root, "CHANGELOG.md"))) {
  const changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
  if (!changelog.includes(`## [${plugin.version}]`))
    fail("CHANGELOG.md", `has no entry for version ${plugin.version}`);
}

if (errors.length > 0) {
  console.error(`Plugin validation failed with ${errors.length} problem(s):\n`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(
  `Plugin is valid: ${agents.length} agents, ${skills.size} skills, version ${plugin?.version}.`
);
