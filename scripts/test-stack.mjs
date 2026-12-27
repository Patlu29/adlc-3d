#!/usr/bin/env node
// Tests the stack profile: detection of Node and Python workspaces, the profile check, and the hooks
// reading docs/stack.json for ownership and generated paths. Run: node scripts/test-stack.mjs

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { detect, pythonDeps, renderProfile, validateProfile } from "../stack/detect.mjs";
import { main as stackCli } from "../stack/cli.mjs";
import { agentName, globToRegExp, ownersOf } from "../hooks/lib.mjs";

const HOOKS = join(dirname(fileURLToPath(import.meta.url)), "..", "hooks");
let failures = 0;
let passes = 0;
const ok = (cond, name, detail = "") => {
  if (cond) passes += 1;
  else {
    failures += 1;
    console.error(`FAIL: ${name}${detail ? `\n  ${String(detail).split("\n").join("\n  ")}` : ""}`);
  }
};
const base = realpathSync(mkdtempSync(join(tmpdir(), "adlc-stack-")));
function project(name, files) {
  const root = join(base, name);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

// ---------- detection ----------

const PYPROJECT = `[project]
name = "api"
dependencies = ["fastapi>=0.115", "uvicorn[standard]>=0.30", "pydantic>=2", "SQLAlchemy==2.0.36"]

[dependency-groups]
dev = ["pytest>=8", "ruff>=0.6", "mypy>=1.11", "pip-audit>=2.7"]
`;
const WEB = JSON.stringify({ scripts: { dev: "vite", build: "vite build", lint: "eslint .", test: "vitest run" }, dependencies: { react: "19", "@react-three/fiber": "9", three: "0.170" }, devDependencies: { typescript: "5" } });

{
  const deps = pythonDeps(PYPROJECT, "requests==2.32\n# comment\nDjango>=5 ; python_version>'3.10'\n");
  ok(["fastapi", "uvicorn", "pydantic", "sqlalchemy", "pytest", "ruff", "mypy", "pip-audit", "requests", "django"].every((d) => deps.has(d)), "Python dependencies are read from pyproject and requirements", [...deps].join(", "));

  const mono = project("mono", { "services/api/pyproject.toml": PYPROJECT, "services/api/uv.lock": "", "apps/web/package.json": WEB, "apps/web/package-lock.json": "", "apps/web/node_modules/x/package.json": "{}", "services/api/.venv/lib/pyproject.toml": "" });
  const p = detect(mono);
  const api = p.workspaces.find((w) => w.root === "services/api");
  const web = p.workspaces.find((w) => w.root === "apps/web");
  ok(p.workspaces.length === 2 && api && web, "a monorepo gives one workspace per manifest, skipping node_modules and .venv", JSON.stringify(p.workspaces.map((w) => w.root)));
  ok(api.pack === "python" && api.packageManager === "uv" && api.frameworks.includes("fastapi") && api.qa === "api", "the FastAPI service is a Python workspace using uv, tested as an API", JSON.stringify(api));
  ok(JSON.stringify(api.commands.test) === '["uv","run","pytest"]' && JSON.stringify(api.commands.lint) === '["uv","run","ruff","check","."]' && JSON.stringify(api.commands.audit) === '["uv","run","pip-audit"]' && api.commands.e2e === null, "Python commands are argument lists, and missing ones are null", JSON.stringify(api.commands));
  ok(web.pack === "3d-web" && web.packageManager === "npm" && JSON.stringify(web.commands.build) === '["npm","run","build"]' && web.commands.typecheck === null, "the React Three Fiber app is the 3D web pack, with commands from its scripts", JSON.stringify(web.commands));
  ok(api.agents.developer === "adlc-pack-python:python-developer", "the Python workspace names the pack's developer agent");
  ok(p.blockedPaths.includes(".venv/") && p.blockedPaths.includes("uv.lock") && p.blockedPaths.includes("node_modules/") && p.blockedPaths.includes("package-lock.json"), "generated paths of both stacks are listed", JSON.stringify(p.blockedPaths));
  ok(validateProfile(p).length === 0, "a detected profile passes the profile check", validateProfile(p).join("; "));
  ok(/\| e2e \| none \(Not verified\) \|/.test(renderProfile(p)), "the readable profile shows missing checks as Not verified");
  ok(JSON.stringify(api.skills.architect) === '["adlc-pack-python:python-service"]' && api.skills["qa-engineer"] && !api.skills["product-manager"], "the Python workspace lists the pack skill core roles may load on demand", JSON.stringify(api.skills));
  ok(JSON.stringify(web.skills.architect) === '["adlc-pack-3d-web:3d-tech-stack","adlc-pack-3d-web:project-structure","adlc-pack-3d-web:state-management","adlc-pack-3d-web:code-rules-typescript"]' && JSON.stringify(web.skills["code-reviewer"]) === '["adlc-pack-3d-web:code-rules-typescript"]' && web.skills["qa-engineer"].includes("adlc-pack-3d-web:debugging-3d") && !web.skills["product-manager"], "the 3D workspace lists the 3D pack skills core roles load on demand", JSON.stringify(web.skills));
  ok(web.agents.developer === "adlc-pack-3d-web:frontend-developer" && web.agents.scene === "adlc-pack-3d-web:scene-developer", "the 3D workspace names the 3D pack's developers", JSON.stringify(web.agents));
  const generic = detect(project("generic", { "package.json": JSON.stringify({ dependencies: { express: "4" } }) })).workspaces[0];
  ok(JSON.stringify(generic.skills["code-reviewer"]) === '["adlc-pack-3d-web:code-rules-typescript"]' && !JSON.stringify(generic.skills).includes("debugging-3d") && !generic.skills["ux-ui-designer"], "a plain TypeScript workspace gets the TypeScript rules for its reviewers and no 3D skills", JSON.stringify(generic.skills));
  ok(/Skills loaded on demand: architect adlc-pack-python:python-service/.test(renderProfile(p)), "the readable profile shows the on-demand skills");
  const withSkills = (skills) => validateProfile({ ...p, workspaces: [{ ...api, skills }] });
  ok(withSkills(undefined).length === 0, "a profile from before on-demand skills is still valid");
  ok(withSkills({ architect: ["python-service"] }).length === 1 && withSkills({ architect: "adlc:x" }).length === 1 && withSkills(["adlc:x"]).length === 1, "skills must map roles to lists of plugin:skill names");

  const poetry = project("poetry", { "pyproject.toml": '[tool.poetry]\nname = "x"\n[tool.poetry.dependencies]\npython = "^3.12"\nflask = "^3"\n', "poetry.lock": "" });
  const pw = detect(poetry).workspaces[0];
  ok(pw.packageManager === "poetry" && pw.frameworks.includes("flask") && JSON.stringify(pw.commands.install) === '["poetry","install"]', "Poetry projects use poetry commands, and their dependency tables are read", JSON.stringify(pw));

  const meta = pythonDeps('[project]\nname = "x"\ndescription = "Django REST backend"\nversion = "1.0.0"\ndependencies = [\n  "uvicorn[standard]>=0.30", # server\n]\n', "-r base.txt\n");
  ok(meta.has("uvicorn") && !meta.has("django") && !meta.has("1.0.0") && !meta.has("x") && !meta.has("-r"), "only dependency lists are read, not a description, version or pip option", [...meta].join(", "));

  const pip = project("pip", { "requirements.txt": "django>=5\npip-audit\n" });
  const pc = detect(pip).workspaces[0].commands;
  ok(JSON.stringify(pc.run) === '["python","manage.py","runserver"]' && JSON.stringify(pc.audit) === '["python","-m","pip_audit"]' && JSON.stringify(pc.install) === '["python","-m","pip","install","-r","requirements.txt"]', "pip projects run scripts with python and tools as modules", JSON.stringify(pc));
  const pipToml = project("pip-toml", { "pyproject.toml": '[project]\nname = "x"\ndependencies = ["flask"]\n' });
  ok(JSON.stringify(detect(pipToml).workspaces[0].commands.install) === '["python","-m","pip","install","-e","."]', "a pip project without requirements.txt installs itself");

  const outside = project("outside", { "pyproject.toml": PYPROJECT });
  const linked = project("linked", { "README.md": "hi" });
  symlinkSync(outside, join(linked, "elsewhere"));
  ok(detect(linked).workspaces.length === 0, "the walk does not follow symbolic links out of the project");
  ok(detect(project("nullpkg", { "package.json": "null" })).workspaces.length === 0, "a package.json holding null is skipped, not a crash");

  const web3d = detect(project("web3d", { "web/package.json": WEB })).blockedPaths;
  ok(["dist-test/", "playwright-report/", "test-results/"].every((p) => web3d.includes(p)), "a 3D web workspace keeps the 4.x generated folders blocked", JSON.stringify(web3d));

  const none = project("empty", { "README.md": "hi" });
  ok(detect(none).workspaces.length === 0 && /No Node or Python workspace/.test(renderProfile(detect(none))), "a repository with no known manifest says so");

  {
    const problems = validateProfile({ version: 1, workspaces: [{ name: "x", root: "../escape", commands: { test: "pytest" } }], ownership: [], blockedPaths: [] }).join("; ");
    ok(/root must be a relative path/.test(problems) && /test must be an argument list/.test(problems), "the profile check refuses a root outside the project and a command given as text", problems);
  }
  ok(/root must be a relative path/.test(validateProfile({ version: 1, workspaces: [{ name: "x", root: "C:/x", commands: {} }], ownership: [], blockedPaths: [] }).join(";")), "a Windows absolute root is refused");
  let threw = false;
  let malformed = [];
  try {
    malformed = [validateProfile({ version: 1, workspaces: {} }), validateProfile({ version: 1, workspaces: [null], ownership: [], blockedPaths: [] }), validateProfile(null)];
  } catch {
    threw = true;
  }
  ok(!threw && malformed.every((m) => m.length > 0), "a malformed profile gives problems, not a crash", JSON.stringify(malformed));
}

// ---------- the stack command ----------

{
  const root = project("cli", { "docs/project-status.md": "# Project status\n", "pyproject.toml": PYPROJECT, "uv.lock": "" });
  const out = [];
  let code = stackCli(["detect", "--project", root], (s) => out.push(s));
  ok(code === 0 && /Nothing written/.test(out.join("\n")), "detect writes nothing without --write");
  code = stackCli(["detect", "--write", "--project", root], () => {});
  out.length = 0;
  code = stackCli(["commands", "test", "--project", root], (s) => out.push(s));
  ok(code === 0 && JSON.parse(out[0])[0].argv.join(" ") === "uv run pytest", "commands prints the argument list for a check", out.join("\n"));
  writeFileSync(join(root, "package.json"), WEB);
  out.length = 0;
  stackCli(["show", "--project", root], (s) => out.push(s));
  ok(/The repository has changed since the profile was agreed/.test(out.join("\n")), "show reports a stack change since the profile was agreed", out.join("\n").slice(-300));
  const before = readFileSync(join(root, "docs", "stack.json"), "utf8");
  out.length = 0;
  code = stackCli(["detect", "--write", "--project", root], (s) => out.push(s));
  ok(code === 2 && readFileSync(join(root, "docs", "stack.json"), "utf8") === before && /--replace/.test(out.join("\n")), "detect --write never replaces an agreed profile without --replace");
  ok(stackCli(["detect", "--write", "--replace", "--project", root], () => {}) === 0 && readFileSync(join(root, "docs", "stack.json"), "utf8") !== before, "detect --write --replace replaces it");
  out.length = 0;
  ok(stackCli(["detect", "--project", "--write"], (s) => out.push(s)) === 1 && !existsSync(join(process.cwd(), "--write")), "a flag without a value is refused", out.join("\n"));
}

// ---------- hooks with a profile ----------

ok(globToRegExp("services/api/**/*.py").test("services/api/app/main.py") && globToRegExp("services/api/**/*.py").test("services/api/main.py") && !globToRegExp("services/api/**/*.py").test("services/web/main.py") && globToRegExp("tests/**").test("tests/unit/a.py"), "globs match across folders with ** and not with *");
ok(agentName({ agent_type: "adlc-pack-python:python-developer" }) === "python-developer" && agentName({ agent_type: "adlc:architect" }) === "architect" && agentName({ agent_type: "other:thing" }) === null, "pack agents are recognised by the hooks, other plugins' agents are not");

{
  const root = project("hooked", {
    "docs/project-status.md": "# Project status\n",
    "services/api/pyproject.toml": PYPROJECT,
    "services/api/uv.lock": "",
    "services/api/app/main.py": "print('debug')\n",
    "apps/web/package.json": WEB,
    "apps/web/package-lock.json": "",
    "apps/web/src/scene/Camera.ts": "export const c = 1;\n",
  });
  stackCli(["detect", "--write", "--project", root], () => {});
  const hook = (name, input) => {
    const r = spawnSync(process.execPath, [join(HOOKS, name)], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, ADLC_HOOKS: "", ADLC3D_HOOKS: "" } });
    return r.stdout;
  };
  const write = (rel, agent, content = "x = 1\n") => hook("guard.mjs", { tool_name: "Write", cwd: root, tool_input: { file_path: join(root, rel), content }, ...(agent ? { agent_type: agent } : {}) });
  const edit = (rel, agent) => hook("review.mjs", { tool_name: "Edit", cwd: root, tool_input: { file_path: join(root, rel), old_string: "a", new_string: "b" }, ...(agent ? { agent_type: agent } : {}) });

  ok(/deny/.test(write("services/api/.venv/lib/x.py", "adlc-pack-python:python-developer")), "a file in .venv is never edited");
  ok(/deny/.test(write("services/api/uv.lock", "adlc-pack-python:python-developer")), "uv.lock is never edited by hand");
  ok(/deny/.test(write("apps/web/node_modules/x/index.js", "adlc:frontend-developer")), "node_modules in a workspace folder is never edited");
  ok(!/deny/.test(write("services/api/app/main.py", "adlc-pack-python:python-developer")), "the Python developer writes Python source");
  ok(/deny/.test(write("docs/project-status.md", "adlc-pack-python:python-developer")), "a pack agent cannot write the Tech Lead's state file");
  ok(/deny/.test(write("assets/source/model.blend", "adlc-pack-python:python-developer")), "the user's source assets stay read only with a profile");
  ok(!/owned by/.test(edit("services/api/app/main.py", "adlc-pack-python:python-developer")), "no ownership warning for the owner");
  ok(/owned by python-developer/.test(edit("services/api/app/main.py", "adlc:scene-developer")), "another agent editing Python source is warned", edit("services/api/app/main.py", "adlc:scene-developer"));
  ok(/owned by architect/.test(edit("services/api/pyproject.toml", "adlc-pack-python:python-developer")), "pyproject.toml belongs to the architect");
  const pyFile = (rel, text) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
    return edit(rel, "adlc-pack-python:python-developer");
  };
  const svc = pyFile("services/api/app/svc.py", "def f(x):\n    print(x)\n    try:\n        return eval(x)\n    except:\n        pass\n    assert x\n    y = 1  # type: ignore\n    z = 'print(no)'  # noqa: E501 long\n");
  ok(["print() left in", "code from data", "bare except", "assert outside tests", "type: ignore without a reason"].every((r) => svc.includes(r)) && !/noqa without a rule/.test(svc), "Python code rules are listed after an edit", svc);
  const test = pyFile("services/api/tests/test_x.py", "def test_a():\n    assert 1 == 1\n");
  ok(!/assert outside tests/.test(test), "assert is fine in tests", test);
  ok(!/print\(\) left in/.test(pyFile("services/api/app/clean.py", "x = 'print(1)'\n")), "a rule word inside a string is not a hit");
  ok(/owned by scene-developer/.test(edit("apps/web/src/scene/Camera.ts", "adlc:frontend-developer")), "the 3D workspace keeps the 4.x ownership map inside its folder", edit("apps/web/src/scene/Camera.ts", "adlc:frontend-developer"));
  ok(/owned by product-manager/.test(edit("docs/requirements/requirements.md", "adlc-pack-python:python-developer")) && /owned by architect/.test(edit("docs/handoffs/architect.md", "adlc-pack-python:python-developer")), "project documents and handoff notes keep their owners with a profile");
  ok(/deny/.test(write("apps/web/assets/source/model.blend", "adlc:technical-artist")) && /deny/.test(write("apps/web/playwright-report/index.html", "adlc:qa-engineer")), "source assets and test reports in a workspace folder stay read only");
  const orm = pyFile("services/api/app/repo.py", "def get(session, model):\n    model.eval()\n    return session.exec(select(Item))\n");
  ok(!/code from data/.test(orm), "a method named exec or eval is not taken for the built-in", orm);
  const profilePath = join(root, "docs", "stack.json");
  const good = readFileSync(profilePath, "utf8");
  writeFileSync(profilePath, JSON.stringify({ ...JSON.parse(good), ownership: { bad: true } }));
  ok(/print\(\) left in/.test(pyFile("services/api/app/again.py", "print(1)\n")), "a malformed ownership list does not switch off the review rules");
  writeFileSync(profilePath, good);
}

if (failures) {
  console.error(`\n${failures} stack check(s) failed, ${passes} passed.`);
  process.exit(1);
}
console.log(`All ${passes} stack checks passed.`);
