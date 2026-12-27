// Stack detection (thin slice: Node and Python). Reads a repository and proposes a stack profile,
// docs/stack.json, which the Tech Lead shows to the user before writing it. Read only.
//
// Profile, version 1:
// {
//   "version": 1,
//   "workspaces": [{ "name", "root", "pack", "languages", "frameworks", "packageManager",
//                    "commands": { "<name>": ["argv", ...] | null }, "qa", "agents": { "developer": "..." },
//                    "skills": { "<core role>": ["<plugin>:<skill>", ...] } }],
//   "ownership": [{ "glob": "services/api/**", "owners": ["python-developer"] }],
//   "blockedPaths": ["node_modules/", ".venv/", "uv.lock", ...]
// }
// Commands are argument lists run without a shell, from the workspace root, so they work the same
// on Windows and in monorepos. A missing command is null and its check is recorded as Not verified.
// "skills" (optional, 5.0) lists, per core role, the stack pack skills that role may load on demand
// with the Skill tool. The Tech Lead names on a delegation's "Load first:" line only those the task
// needs, so an agent never carries knowledge it does not use.

import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

export const PROFILE_VERSION = 1;
// Per pack, the skills each core role may load on demand. For 3d-web these are the skills the same
// roles preloaded in 4.x, now in the adlc-pack-3d-web plugin.
const WEB3D = (...names) => names.map((n) => `adlc-pack-3d-web:${n}`);
// A plain TypeScript or JavaScript workspace (no 3D) gets the TypeScript rules from the same pack.
export const PACK_SKILLS = {
  "3d-web": {
    architect: WEB3D("3d-tech-stack", "project-structure", "state-management", "code-rules-typescript"),
    "ux-ui-designer": WEB3D("design-system", "3d-interaction-patterns"),
    "qa-engineer": WEB3D("playwright-testing", "visual-regression", "debugging-3d", "code-rules-typescript"),
    "security-engineer": WEB3D("auth-patterns", "static-hosting", "code-rules-typescript"),
    "devops-engineer": WEB3D("ci-cd-pipeline", "static-hosting", "monitoring"),
    "code-reviewer": WEB3D("code-rules-typescript"),
  },
  generic: Object.fromEntries(["architect", "qa-engineer", "security-engineer", "code-reviewer"].map((role) => [role, WEB3D("code-rules-typescript")])),
  python: Object.fromEntries(["architect", "qa-engineer", "security-engineer", "code-reviewer"].map((role) => [role, ["adlc-pack-python:python-service"]])),
};
const SKILL_NAME = /^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/;
export const COMMANDS = ["install", "lint", "format", "formatCheck", "typecheck", "test", "e2e", "build", "run", "audit"];
const SKIP = new Set(["node_modules", ".venv", "venv", ".git", "dist", "build", "target", "__pycache__", ".next", ".turbo", "coverage", ".adlc", ".claude"]);
const MAX_DEPTH = 3;

const posix = (p) => p.split(sep).join("/");
const read = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

// Folders holding a manifest, up to three levels down, skipping generated and dependency folders.
function manifestDirs(root) {
  const found = [];
  const walk = (dir, depth) => {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    if (names.includes("package.json") || names.includes("pyproject.toml") || names.includes("requirements.txt")) found.push(dir);
    if (depth >= MAX_DEPTH) return;
    for (const name of names) {
      if (SKIP.has(name) || name.startsWith(".")) continue;
      const path = join(dir, name);
      try {
        // lstat: a symbolic link is not followed, so the walk never leaves the project.
        if (lstatSync(path).isDirectory()) walk(path, depth + 1);
      } catch {
        // Unreadable: skip.
      }
    }
  };
  walk(root, 0);
  return found;
}

// ---------- Node ----------

function nodeWorkspace(root, dir) {
  let pkg;
  try {
    pkg = JSON.parse(read(join(dir, "package.json")));
  } catch {
    return null;
  }
  if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) return null;
  // A root package that only declares workspaces is not itself a workspace.
  if (pkg.workspaces && !pkg.dependencies && !pkg.devDependencies) return null;
  const has = (f) => existsSync(join(dir, f)) || existsSync(join(root, f));
  const pm = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lockb") || has("bun.lock") ? "bun" : "npm";
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const scripts = pkg.scripts || {};
  const script = (...names) => {
    const name = names.find((n) => scripts[n]);
    return name ? [pm, "run", name] : null;
  };
  const frameworks = ["react", "next", "vite", "@react-three/fiber", "three", "express", "fastify", "@nestjs/core", "vue", "svelte"].filter((d) => deps[d]);
  const is3d = Boolean(deps["@react-three/fiber"] || deps.three);
  return {
    root: posix(relative(root, dir)) || ".",
    pack: is3d ? "3d-web" : "generic",
    languages: [deps.typescript ? "typescript" : "javascript"],
    frameworks,
    packageManager: pm,
    commands: {
      install: pm === "npm" ? ["npm", "ci"] : [pm, "install"],
      lint: script("lint"),
      format: script("format"),
      formatCheck: script("format:check", "format-check"),
      typecheck: script("typecheck", "type-check", "tsc"),
      test: script("test", "test:unit"),
      e2e: script("test:e2e", "e2e"),
      build: script("build"),
      run: script("dev", "start"),
      audit: pm === "npm" ? ["npm", "audit", "--audit-level=high"] : pm === "pnpm" ? ["pnpm", "audit", "--audit-level", "high"] : null,
    },
    qa: deps["@playwright/test"] || frameworks.some((f) => ["react", "next", "vue", "svelte", "@react-three/fiber"].includes(f)) ? "browser" : deps.express || deps.fastify || deps["@nestjs/core"] ? "api" : "unit",
    agents: is3d ? { developer: "adlc-pack-3d-web:frontend-developer", scene: "adlc-pack-3d-web:scene-developer" } : { developer: "adlc-pack-3d-web:frontend-developer" },
    skills: structuredClone(PACK_SKILLS[is3d ? "3d-web" : "generic"] || {}),
    blocked: ["node_modules/", "dist/", "coverage/", ...(is3d ? ["dist-test/", "playwright-report/", "test-results/"] : []), ...(pm === "npm" ? ["package-lock.json"] : pm === "pnpm" ? ["pnpm-lock.yaml"] : pm === "yarn" ? ["yarn.lock"] : [])],
  };
}

// ---------- Python ----------

// Package names from pyproject.toml dependency lists and requirements.txt, lower-cased. A light read,
// not a full TOML parser: it reads only the dependency arrays ([project] dependencies, optional
// dependencies, [dependency-groups], [tool.uv] dev-dependencies) and the Poetry dependency tables, so
// a quoted description or version is never taken for a package.
const normal = (name) => name.toLowerCase().replace(/_/g, "-");
const REQUIREMENT = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/;

// The text of the array that follows "key = [" in a section, honouring quotes (extras use brackets).
function arraysIn(text, keyPattern) {
  const out = [];
  const re = new RegExp(`^\\s*${keyPattern}\\s*=\\s*\\[`, "gm");
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let i = m.index + m[0].length;
    let quote = null;
    const start = i;
    for (; i < text.length; i += 1) {
      const c = text[i];
      if (quote) {
        if (c === "\\") i += 1;
        else if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === "#") while (i < text.length && text[i] !== "\n") i += 1;
      else if (c === "]") break;
    }
    out.push(text.slice(start, i));
  }
  return out;
}

function sections(pyproject) {
  const out = [];
  let current = { name: "", text: "" };
  for (const line of String(pyproject).split(/\r?\n/)) {
    const header = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(line);
    if (header) {
      out.push(current);
      current = { name: header[1].replace(/["']/g, ""), text: "" };
    } else current.text += `${line}\n`;
  }
  out.push(current);
  return out;
}

export function pythonDeps(pyproject, requirements) {
  const names = new Set();
  const addStrings = (arrayText) => {
    for (const m of arrayText.matchAll(/(["'])((?:(?!\1).)*)\1/g)) {
      const r = REQUIREMENT.exec(m[2]);
      if (r) names.add(normal(r[1]));
    }
  };
  for (const { name, text } of sections(pyproject)) {
    if (name === "project") arraysIn(text, "dependencies").forEach(addStrings);
    else if (name === "project.optional-dependencies" || name === "dependency-groups") arraysIn(text, "[A-Za-z0-9._-]+").forEach(addStrings);
    else if (name === "tool.uv") arraysIn(text, "dev-dependencies").forEach(addStrings);
    else if (/^tool\.poetry\.(?:(?:dev-)?dependencies|group\.[^.]+\.dependencies)$/.test(name)) {
      for (const line of text.split("\n")) {
        const m = /^\s*["']?([A-Za-z0-9][A-Za-z0-9._-]*)["']?\s*=/.exec(line);
        if (m && m[1].toLowerCase() !== "python") names.add(normal(m[1]));
      }
    }
  }
  for (const line of String(requirements).split(/\r?\n/)) {
    if (/^\s*-/.test(line)) continue;
    const m = REQUIREMENT.exec(line.replace(/#.*/, ""));
    if (m) names.add(normal(m[1]));
  }
  return names;
}

function pythonWorkspace(root, dir) {
  const pyproject = read(join(dir, "pyproject.toml"));
  const requirements = read(join(dir, "requirements.txt"));
  if (!pyproject && !requirements) return null;
  const deps = pythonDeps(pyproject, requirements);
  const has = (f) => existsSync(join(dir, f)) || existsSync(join(root, f));
  const pm = has("uv.lock") || /\[tool\.uv/.test(pyproject) ? "uv" : has("poetry.lock") || /\[tool\.poetry/.test(pyproject) ? "poetry" : "pip";
  // pip has no runner: tools run as modules (pip-audit is the pip_audit module), scripts with python.
  const run = (...argv) =>
    pm === "uv" ? ["uv", "run", ...argv] : pm === "poetry" ? ["poetry", "run", ...argv] : argv[0] === "python" ? argv : ["python", "-m", argv[0].replace(/-/g, "_"), ...argv.slice(1)];
  const uses = (name, section) => deps.has(name) || new RegExp(`\\[tool\\.${section || name}`).test(pyproject);
  const frameworks = ["fastapi", "django", "flask", "pydantic", "sqlalchemy"].filter((f) => deps.has(f));
  const hasTests = uses("pytest") || existsSync(join(dir, "tests"));
  return {
    root: posix(relative(root, dir)) || ".",
    pack: "python",
    languages: ["python"],
    frameworks,
    packageManager: pm,
    commands: {
      install: pm === "uv" ? ["uv", "sync"] : pm === "poetry" ? ["poetry", "install"] : requirements ? ["python", "-m", "pip", "install", "-r", "requirements.txt"] : ["python", "-m", "pip", "install", "-e", "."],
      lint: uses("ruff") ? run("ruff", "check", ".") : null,
      format: uses("ruff") ? run("ruff", "format", ".") : uses("black") ? run("black", ".") : null,
      formatCheck: uses("ruff") ? run("ruff", "format", "--check", ".") : uses("black") ? run("black", "--check", ".") : null,
      typecheck: uses("mypy") ? run("mypy", ".") : uses("pyright") ? run("pyright") : null,
      test: hasTests ? run("pytest") : null,
      e2e: null,
      build: /\[build-system\]/.test(pyproject) && pm === "uv" ? ["uv", "build"] : null,
      run: deps.has("fastapi") ? run("uvicorn", "app.main:app") : deps.has("django") ? run("python", "manage.py", "runserver") : null,
      audit: uses("pip-audit", "pip_audit") ? run("pip-audit") : null,
    },
    qa: frameworks.some((f) => ["fastapi", "django", "flask"].includes(f)) ? "api" : "unit",
    agents: { developer: "adlc-pack-python:python-developer" },
    skills: structuredClone(PACK_SKILLS.python),
    blocked: [".venv/", "venv/", "__pycache__/", ".pytest_cache/", ".mypy_cache/", ".ruff_cache/", ...(pm === "uv" ? ["uv.lock"] : pm === "poetry" ? ["poetry.lock"] : [])],
  };
}

// ---------- profile ----------

export function detect(root) {
  const workspaces = [];
  for (const dir of manifestDirs(root)) {
    const found = [nodeWorkspace(root, dir), pythonWorkspace(root, dir)].filter(Boolean);
    for (const ws of found) workspaces.push(ws);
  }
  const names = new Map();
  for (const ws of workspaces) {
    const base = ws.root === "." ? ws.pack : ws.root.split("/").pop();
    const n = (names.get(base) || 0) + 1;
    names.set(base, n);
    ws.name = n === 1 ? base : `${base}-${n}`;
  }
  const ownership = [];
  for (const ws of workspaces) {
    const prefix = ws.root === "." ? "" : `${ws.root}/`;
    if (ws.pack === "python") {
      ownership.push({ glob: `${prefix}tests/**`, owners: ["qa-engineer", "python-developer"] });
      ownership.push({ glob: `${prefix}**/*.py`, owners: ["python-developer"] });
      ownership.push({ glob: `${prefix}pyproject.toml`, owners: ["architect"] });
    }
  }
  const blockedPaths = [...new Set(workspaces.flatMap((w) => w.blocked))].sort();
  for (const ws of workspaces) delete ws.blocked;
  return { version: PROFILE_VERSION, workspaces, ownership, blockedPaths };
}

const show = (argv) => (argv ? argv.join(" ") : "none (Not verified)");

export function renderProfile(profile) {
  const lines = ["# Stack profile", "", "Proposed by the adlc stack detector and confirmed by the user. `docs/stack.json` is the source; this page is a readable copy.", ""];
  if (!profile.workspaces.length) lines.push("No Node or Python workspace was found. The Tech Lead agrees the commands with the user.", "");
  for (const ws of profile.workspaces) {
    lines.push(`## ${ws.name} (${ws.root})`, "", `Pack: ${ws.pack}. Languages: ${ws.languages.join(", ")}. Frameworks: ${ws.frameworks.join(", ") || "none detected"}. Package manager: ${ws.packageManager}. QA: ${ws.qa}.`, "", "| Check | Command |", "|---|---|");
    for (const name of COMMANDS) lines.push(`| ${name} | ${show(ws.commands[name])} |`);
    lines.push("", `Agents: ${Object.entries(ws.agents).map(([role, agent]) => `${role} ${agent}`).join(", ")}`, "");
    const skills = Object.entries(ws.skills || {}).filter(([, list]) => list.length);
    if (skills.length) lines.push(`Skills loaded on demand: ${skills.map(([role, list]) => `${role} ${list.join(" ")}`).join("; ")}`, "");
  }
  if (profile.ownership.length) {
    lines.push("## Ownership", "", "| Paths | Owners |", "|---|---|", ...profile.ownership.map((o) => `| ${o.glob} | ${o.owners.join(", ")} |`), "");
  }
  lines.push("## Never edited by hand", "", profile.blockedPaths.map((p) => `\`${p}\``).join(", ") || "none", "");
  return lines.join("\n");
}

// Profile shape check for files written by people or by older versions.
export function validateProfile(profile) {
  const problems = [];
  const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isObject(profile)) return ["the profile must be a JSON object"];
  if (profile.version !== PROFILE_VERSION) problems.push(`version must be ${PROFILE_VERSION}`);
  for (const key of ["workspaces", "ownership", "blockedPaths"]) if (!Array.isArray(profile[key])) problems.push(`${key} must be a list`);
  for (const ws of Array.isArray(profile.workspaces) ? profile.workspaces : []) {
    if (!isObject(ws)) {
      problems.push("each workspace must be an object");
      continue;
    }
    const label = `workspace ${typeof ws.name === "string" ? ws.name : "(no name)"}`;
    if (typeof ws.name !== "string" || !ws.name) problems.push(`${label}: name is needed`);
    if (typeof ws.root !== "string" || isAbsolute(ws.root) || /^[A-Za-z]:|^[\\/]/.test(ws.root) || ws.root.split(/[\\/]/).includes("..")) problems.push(`${label}: root must be a relative path inside the project`);
    for (const key of ["pack", "packageManager", "qa"]) if (typeof ws[key] !== "string") problems.push(`${label}: ${key} must be text`);
    for (const key of ["languages", "frameworks"]) if (!Array.isArray(ws[key]) || ws[key].some((v) => typeof v !== "string")) problems.push(`${label}: ${key} must be a list of text`);
    if (!isObject(ws.agents) || Object.values(ws.agents).some((v) => typeof v !== "string")) problems.push(`${label}: agents must map roles to agent names`);
    if (ws.skills !== undefined && (!isObject(ws.skills) || Object.values(ws.skills).some((v) => !Array.isArray(v) || v.some((n) => typeof n !== "string" || !SKILL_NAME.test(n)))))
      problems.push(`${label}: skills must map roles to lists of plugin:skill names`);
    if (!isObject(ws.commands)) {
      problems.push(`${label}: commands must be an object`);
      continue;
    }
    for (const [name, argv] of Object.entries(ws.commands)) {
      if (!COMMANDS.includes(name)) problems.push(`${label}: unknown command ${name}`);
      if (argv !== null && (!Array.isArray(argv) || !argv.length || argv.some((a) => typeof a !== "string"))) problems.push(`${label}: ${name} must be an argument list or null`);
    }
  }
  for (const o of Array.isArray(profile.ownership) ? profile.ownership : [])
    if (!isObject(o) || typeof o.glob !== "string" || !Array.isArray(o.owners) || o.owners.some((v) => typeof v !== "string")) problems.push("ownership entries need a glob and a list of owners");
  for (const p of Array.isArray(profile.blockedPaths) ? profile.blockedPaths : []) if (typeof p !== "string") problems.push("blockedPaths entries must be text");
  return problems;
}
