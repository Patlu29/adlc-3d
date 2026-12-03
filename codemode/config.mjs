// Code Mode server configuration: the project's .adlc/codemode.json, plus servers it imports by name
// from the user's Claude Code MCP configuration. Only the documented Claude Code locations are read:
//   local scope    ~/.claude.json   projects["<project path>"].mcpServers
//   project scope  <project>/.mcp.json   mcpServers
//   user scope     ~/.claude.json   mcpServers
// The first scope that defines a name wins, as in Claude Code. Connectors added in claude.ai and
// servers that plugins declare are not in these files, so they cannot be imported.
//
// Nothing here prints a value from env or headers: trust shows where each value comes from.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";

export const SCOPES = ["local", "project", "user"];
const NAME = /^[a-z][a-z0-9_]{0,40}$/;
// Environment keys that change which program runs or what it loads; a server may never set them.
export const FORBIDDEN_ENV = /^(PATH|NODE_OPTIONS|NODE_PATH|LD_\w+|DYLD_\w+|PYTHONPATH|PYTHONSTARTUP|RUBYOPT|PERL5OPT|BASH_ENV|ENV|HOME)$/i;

let claudeJsonOverride = null;
export function setClaudeJsonPath(path) {
  claudeJsonOverride = path;
}
const claudeJsonPath = () => claudeJsonOverride || join(userInfo().homedir, ".claude.json");

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

// The MCP server definitions of each scope, as plain objects keyed by server name.
export function claudeServers(project) {
  const claude = readJson(claudeJsonPath()) || {};
  let real = project;
  try {
    real = realpathSync(project);
  } catch {
    // Keep the given path.
  }
  const local = claude.projects?.[real]?.mcpServers || claude.projects?.[project]?.mcpServers || {};
  const projectFile = join(project, ".mcp.json");
  const shared = existsSync(projectFile) ? readJson(projectFile)?.mcpServers || {} : {};
  const user = claude.mcpServers || {};
  return { local, project: shared, user };
}

// config.import is a list of server names, or an object of { codemodeName: "claudeName" } when a
// Claude Code name is not a valid script name (my-server becomes my_server, for example).
export function importList(config) {
  const spec = config.import;
  if (spec === undefined) return [];
  if (Array.isArray(spec)) return spec.map((n) => [String(n), String(n)]);
  if (spec && typeof spec === "object") return Object.entries(spec).map(([alias, n]) => [alias, String(n)]);
  throw new Error("import must be a list of server names, or an object of { name: claudeName }");
}

// The imported definitions, with the scope each came from. A missing name is an error: trust must
// cover exactly what will run.
export function resolveImports(project, config) {
  const list = importList(config);
  if (!list.length) return {};
  const scopes = claudeServers(project);
  const out = {};
  for (const [alias, source] of list) {
    const scope = SCOPES.find((s) => scopes[s][source] && typeof scopes[s][source] === "object");
    if (!scope) throw new Error(`import: no MCP server named ${source} in your Claude Code configuration (local, project or user scope)`);
    out[alias] = { spec: scopes[scope][source], from: `${scope} scope, ${source}` };
  }
  return out;
}

export const kind = (spec) => (spec.type === "http" || spec.type === "streamable-http" ? "http" : spec.type === "sse" ? "sse" : spec.url && !spec.command ? "http" : "stdio");

export function checkServer(name, spec, reserved) {
  if (!NAME.test(name) || reserved.has(name)) throw new Error(`server name "${name}" must be lowercase letters, digits and _ and not a JavaScript global; rename it with import: { "${name.replace(/[^a-z0-9_]/gi, "_").toLowerCase()}": "${name}" }`);
  if (!spec || typeof spec !== "object") throw new Error(`server ${name} must be an object`);
  const type = kind(spec);
  if (type === "sse") throw new Error(`server ${name} uses the older SSE transport, which Code Mode does not support; use its Streamable HTTP address if it has one`);
  if (type === "stdio") {
    if (typeof spec.command !== "string" || !spec.command) throw new Error(`server ${name} needs a command`);
    for (const key of Object.keys(spec.env || {})) if (FORBIDDEN_ENV.test(key)) throw new Error(`server ${name} may not set ${key}`);
  } else {
    let url;
    try {
      url = new URL(expandText(String(spec.url), () => "x"));
    } catch {
      throw new Error(`server ${name} needs a valid url`);
    }
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error(`server ${name} must use https (plain http only for localhost)`);
  }
}

// ${VAR} and ${VAR:-default}, as in Claude Code's .mcp.json, and a whole value of "$VAR", as in
// earlier Code Mode configs. lookup(name) gives the value or undefined.
function expandText(text, lookup) {
  if (/^\$[A-Za-z_]\w*$/.test(text)) {
    const value = lookup(text.slice(1));
    if (value === undefined) throw new Error(`needs the environment variable ${text.slice(1)}`);
    return value;
  }
  return text.replace(/\$\{([A-Za-z_]\w*)(?::-([^}]*))?\}/g, (_, name, fallback) => {
    const value = lookup(name);
    if (value !== undefined && value !== "") return value;
    if (fallback !== undefined) return fallback;
    throw new Error(`needs the environment variable ${name}`);
  });
}

export function expand(text, env = process.env) {
  return expandText(String(text), (name) => env[name]);
}

// The connection details with every variable filled in. Errors name the variable, never a value.
export function connection(name, spec, env = process.env) {
  const fill = (v) => {
    try {
      return expand(v, env);
    } catch (error) {
      throw new Error(`server ${name} ${error.message}`);
    }
  };
  const map = (obj = {}) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fill(v)]));
  if (kind(spec) === "http") return { type: "http", url: fill(spec.url), headers: map(spec.headers) };
  return { type: "stdio", command: fill(spec.command), args: (spec.args || []).map(fill), env: map(spec.env) };
}

// Where a value comes from, without the value.
function source(value) {
  const text = String(value);
  const vars = [...text.matchAll(/\$\{([A-Za-z_]\w*)(?::-[^}]*)?\}/g)].map((m) => m[1]);
  if (/^\$[A-Za-z_]\w*$/.test(text)) vars.push(text.slice(1));
  return vars.length ? `from your ${vars.join(", ")}` : "written in the config (value not shown)";
}

const safeUrl = (raw) => {
  try {
    const url = new URL(raw);
    return `${url.origin}${url.pathname}${url.search ? "?…" : ""}`;
  } catch {
    return "(not a valid url)";
  }
};

// The lines trust shows for one server: what it runs or reaches, and where each secret comes from.
export function describe(name, spec, from) {
  const lines = [];
  const origin = from ? ` (imported from ${from})` : "";
  if (kind(spec) === "http") {
    lines.push(`  ${name}: Streamable HTTP ${safeUrl(spec.url)}${origin}`);
    for (const [key, value] of Object.entries(spec.headers || {})) lines.push(`      header ${key}: ${source(value)}`);
    if (spec.oauth) lines.push("      it signs in with OAuth in Claude Code; Code Mode cannot use that sign-in and needs a header instead");
  } else {
    lines.push(`  ${name}: ${[spec.command, ...(spec.args || [])].join(" ")}${origin}`);
    for (const [key, value] of Object.entries(spec.env || {})) lines.push(`      ${key}: ${source(value)}`);
  }
  return lines;
}
