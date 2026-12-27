// On-demand skills. A delegation prompt may carry a "Load first:" line naming stack pack skills the
// agent loads with the Skill tool (see the lifecycle skill). This hook:
//   PreToolUse Agent|Task   queues the line's skills for the agent about to start;
//   SubagentStart           gives the starting agent its queued line again, as context;
//   PostToolUse Skill       records each load by one of the team's agents;
//   PostToolUse Agent|Task  closes a queued entry that no agent took (the call was refused or failed).
// It only observes in 5.0.0-beta.2: it never denies anything. Requested and loaded skills go to
// docs/metrics/skills.jsonl (names only) so compliance can be measured before any gate is added.
//
// Claude Code gives SubagentStart no prompt and no tool call ID, so a queued entry is matched to
// the agent that starts by session and agent type, oldest first. Entries live in an append-only
// file per session; an entry is taken by creating its claim file exclusively, so parallel hooks
// never lose an update or take the same entry twice.

import { closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentName, emit, failOpen, hooksDisabled, readInput } from "./lib.mjs";
import { appendLog, projectFromCwd, version } from "./runs.mjs";

export const PENDING_MS = 2 * 60 * 1000;
const STALE_SESSION_MS = 24 * 60 * 60 * 1000;
const SKILL = /^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/;
const SAFE = /[^A-Za-z0-9_-]/g;

const stateDir = () => process.env.ADLC_STATE_DIR || join(tmpdir(), "adlc-state");

// Skills that moved to the 3D pack in 5.0.0-beta.3; an old "adlc:" or "adlc-3d:" name for one of
// them means the pack's skill. Any other "adlc-3d:x" from before 5.0 is "adlc:x".
export const MOVED_TO_3D = ["threejs-scene", "pbr-materials", "shader-authoring", "gltf-asset-pipeline", "asset-compression", "webgl-performance", "debugging-3d", "3d-interaction-patterns", "3d-tech-stack", "visual-regression", "project-structure", "react-ui-overlay", "state-management", "design-system", "playwright-testing", "api-conventions", "auth-patterns", "static-hosting", "ci-cd-pipeline", "monitoring"];
// Skills the 3D pack added after the move; an "adlc:" name for one of them is a slip for the pack's.
export const ADDED_IN_3D = ["code-rules-typescript"];
export const normalSkill = (name) => {
  const text = String(name || "").trim();
  const old = /^adlc(?:-3d)?:(.+)$/.exec(text);
  if (old && (MOVED_TO_3D.includes(old[1]) || ADDED_IN_3D.includes(old[1]))) return `adlc-pack-3d-web:${old[1]}`;
  return text.replace(/^adlc-3d:/, "adlc:");
};

// The skills on a prompt's "Load first:" line, plugin-qualified, without duplicates.
export function loadFirst(prompt) {
  const line = /^\s*Load first\s*:\s*(.+)$/im.exec(typeof prompt === "string" ? prompt : "")?.[1] || "";
  return [...new Set(line.split(/[\s,;]+/).map(normalSkill).filter((n) => SKILL.test(n)))];
}

function isLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

// The session's state folder, made private to the user. Null if any part of it is a link.
function sessionDir(sessionId, create) {
  const base = stateDir();
  const session = String(sessionId || "").replace(SAFE, "").slice(0, 80);
  if (!session) return null;
  const dir = join(base, session);
  for (const path of [base, dir]) {
    if (isLink(path)) return null;
    if (create) mkdirSync(path, { recursive: true, mode: 0o700 });
  }
  // Where the temp folder is shared between users (Linux /tmp), use only a session folder that is
  // this user's own and private to them.
  try {
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || (stat.mode & 0o077) !== 0 || (typeof process.getuid === "function" && stat.uid !== process.getuid())) return null;
  } catch {
    return null;
  }
  return dir;
}

function append(file, line) {
  const fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW || 0), 0o600);
  try {
    writeSync(fd, `${line}\n`);
  } finally {
    closeSync(fd);
  }
}

// Creates the claim file for an entry. True only for the one caller that created it.
function claim(dir, id) {
  const claims = join(dir, "claims");
  if (isLink(claims)) return false;
  mkdirSync(claims, { recursive: true, mode: 0o700 });
  try {
    closeSync(openSync(join(claims, String(id).replace(SAFE, "").slice(0, 120) || "none"), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o600));
    return true;
  } catch {
    return false;
  }
}

function pending(dir) {
  try {
    if (isLink(join(dir, "pending.jsonl"))) return [];
    return readFileSync(join(dir, "pending.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter((e) => e && typeof e.id === "string" && typeof e.agent === "string" && Array.isArray(e.skills))
      .map((e) => ({ ...e, skills: e.skills.filter((n) => typeof n === "string" && SKILL.test(n)) }))
      .filter((e) => e.skills.length);
  } catch {
    return [];
  }
}

// Session folders untouched for a day are removed, so the state folder does not grow. A folder's
// age is that of its queue file (appending does not touch the folder), and the current session's
// folder is never removed.
function prune(current) {
  const base = stateDir();
  if (isLink(base)) return;
  let names = [];
  try {
    names = readdirSync(base);
  } catch {
    return;
  }
  const now = Date.now();
  for (const name of names) {
    const path = join(base, name);
    try {
      if (path === current || isLink(path)) continue;
      let touched = statSync(path).mtimeMs;
      try {
        touched = Math.max(touched, statSync(join(path, "pending.jsonl")).mtimeMs);
      } catch {
        // No queue file yet.
      }
      if (now - touched > STALE_SESSION_MS) rmSync(path, { recursive: true, force: true });
    } catch {
      // Another session's hook may be pruning too.
    }
  }
}

// The project, when this hook should act in it: an adlc project with hooks on. It acts only on a
// delegation with a Load first line, which the lifecycle adds with a stack profile or, without one,
// in a 3D project (including a new one, before it has a package.json); 4.x delegations never had one.
function projectFor(input) {
  const root = projectFromCwd(input.cwd);
  if (!root || hooksDisabled(root)) return null;
  return root;
}

const event = (fields) => ({ schemaVersion: 1, plugin: version(), at: new Date().toISOString(), ...fields });

export function handle(input, now = Date.now()) {
  if (!input || typeof input !== "object") return null;
  const name = input.hook_event_name;
  const isAgentCall = ["Agent", "Task"].includes(input.tool_name);

  if (name === "PreToolUse" && isAgentCall) {
    const agent = agentName({ agent_type: input.tool_input?.subagent_type });
    const skills = loadFirst(input.tool_input?.prompt);
    if (!agent || !skills.length || !input.tool_use_id || !projectFor(input)) return null;
    const dir = sessionDir(input.session_id, true);
    if (!dir) return null;
    prune(dir);
    append(join(dir, "pending.jsonl"), JSON.stringify({ id: String(input.tool_use_id), agent, skills, at: now }));
    return null;
  }

  if (name === "SubagentStart") {
    const agent = agentName(input);
    if (!agent) return null;
    const root = projectFor(input);
    const dir = root && sessionDir(input.session_id, false);
    if (!dir) return null;
    for (const entry of pending(dir)) {
      if (entry.agent !== agent || now - entry.at > PENDING_MS || now < entry.at) continue;
      if (!claim(dir, entry.id)) continue;
      appendLog(root, "skills", event({ event: "requested", agentId: String(input.agent_id || ""), agent, skills: entry.skills }));
      return { additionalContext: `adlc: your task's Load first line names ${entry.skills.join(", ")}. Load each with the Skill tool before any other tool.` };
    }
    return null;
  }

  if (name === "PostToolUse" && input.tool_name === "Skill") {
    const agent = agentName(input);
    if (!agent) return null; // the main thread, or another plugin's agent
    const root = projectFor(input);
    if (!root) return null;
    const skill = normalSkill(input.tool_input?.skill);
    if (!skill) return null;
    appendLog(root, "skills", event({ event: "loaded", agentId: String(input.agent_id || ""), agent, skill, ok: input.tool_response?.success !== false }));
    return null;
  }

  if (name === "PostToolUse" && isAgentCall) {
    // A foreground call has finished, so its agent started long ago: an entry still unclaimed
    // belongs to a call that never started an agent. A background call returns at once, before
    // its agent may have started, so its entry is left to expire instead.
    if (!input.tool_use_id || input.tool_response?.status === "async_launched" || input.tool_input?.run_in_background) return null;
    const dir = sessionDir(input.session_id, false);
    if (dir && pending(dir).some((e) => e.id === String(input.tool_use_id))) claim(dir, input.tool_use_id);
    return null;
  }
  return null;
}

if (process.argv[1]?.endsWith("skills.mjs")) {
  await failOpen(async () => {
    const input = await readInput();
    const out = handle(input);
    if (out?.additionalContext) emit("SubagentStart", { additionalContext: out.additionalContext });
  });
}
