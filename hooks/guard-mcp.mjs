// PreToolUse guard for MCP tools (the user's connectors) called by this plugin's agents in an ADLC
// project. The Tech Lead (the main thread) is left to Claude Code's own permissions. An agent may
// call a connector tool only when all of these hold:
//   - the agent is one of CONNECTOR_AGENTS (the others have fixed tool lists without MCP anyway)
//   - the project lists the server on its "Connectors:" line in docs/project-status.md
//   - the server does not control this computer or Claude itself (browser, terminal, sessions)
//   - the tool's name reads as a read (get, list, search ...) and names no write
// Agents never write to a connector: what should change goes to the Tech Lead as a request.

import { join } from "node:path";
import { CONNECTOR_AGENTS, agentName, connectorsFor, emit, failOpen, findProjectRoot, hooksDisabled, readInput } from "./lib.mjs";

// Servers that act on this machine, the user's browser or Claude's own sessions and settings.
const CONTROL = /chrome|browser|computer|terminal|shell|simulator|desktop|^ccd_|session|window|sidebar|settings|scheduled|artifact|registry|codemode|filesystem/i;
const READ_VERBS = new Set(["get", "list", "search", "read", "fetch", "query", "find", "describe", "view", "show", "lookup", "retrieve", "count", "whoami", "summarize", "summarise"]);
const WRITE_WORDS = /^(?:create|update|delete|remove|send|post|add|edit|set|write|publish|move|merge|approve|reject|submit|upload|transition|comment|reply|assign|archive|close|cancel|invite|share|execute|run|apply|log|start|stop|copy|import|export|generate|resize|tag|enroll|enable|disable|mark|pin|unpin|schedule|book|pay|transfer|install|deploy|trigger|push|commit|rename|clear|reset|follow|react|draft|certify|uncertify|withdraw|waive|terminate|complete|reopen|pick|change|upgrade|map|check)$/;

// The Claude desktop app names connector servers by an id (mcp__80fe2ae4-04da-...__getJiraIssue), so
// the listed name cannot appear in the server. For such servers the product words of the listed
// connector are looked for in the tool name instead.
const SERVER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRODUCTS = { atlassian: ["atlassian", "jira", "confluence", "compass"], jira: ["jira"], confluence: ["confluence"], figma: ["figma"], github: ["github"], linear: ["linear"], notion: ["notion"], asana: ["asana"], sentry: ["sentry"], slack: ["slack"] };

export function serverListed(server, tool, allowed) {
  const name = server.toLowerCase();
  if (allowed.some((s) => name.includes(s))) return true;
  if (!SERVER_ID.test(server)) return false;
  const toolWords = words(tool);
  return allowed.some((s) => (PRODUCTS[s] || [s]).some((p) => toolWords.includes(p)));
}

const deny = (reason) => emit("PreToolUse", { permissionDecision: "deny", permissionDecisionReason: `adlc-3d connectors: ${reason}` });

// "mcp__claude_ai_Atlassian__searchJiraIssuesUsingJql" -> { server: "claude_ai_Atlassian", tool: "searchJiraIssuesUsingJql" }
export function splitTool(name) {
  const rest = name.slice("mcp__".length);
  const at = rest.lastIndexOf("__");
  return at > 0 ? { server: rest.slice(0, at), tool: rest.slice(at + 2) } : null;
}

export function words(tool) {
  return tool
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function isRead(tool) {
  const w = words(tool);
  return w.length > 0 && READ_VERBS.has(w[0]) && !w.some((x) => WRITE_WORDS.test(x));
}

export function checkMcp(input) {
  const name = input?.tool_name;
  if (typeof name !== "string" || !name.startsWith("mcp__")) return null;
  const agent = agentName(input);
  if (!agent) return null; // the Tech Lead, or another plugin's agent
  const cwd = input?.cwd;
  if (!cwd) return null;
  const located = findProjectRoot(join(cwd, ".adlc-probe"), cwd);
  if (!located || hooksDisabled(located.root)) return null;
  const parts = splitTool(name);
  if (!parts) return `${name} is not a connector tool name this guard understands.`;
  if (!CONNECTOR_AGENTS.includes(agent))
    return `the ${agent} does not use connectors. Put what you need under Requests for other agents.`;
  if (CONTROL.test(parts.server))
    return `${parts.server} controls this computer, the browser or Claude itself, and agents never use it.`;
  const allowed = connectorsFor(located.root);
  if (!allowed.length)
    return `no connectors are turned on for agents in this project. The user lists them on a "Connectors:" line in docs/project-status.md; until then, ask the Tech Lead.`;
  if (!serverListed(parts.server, parts.tool, allowed))
    return `${parts.server} is not on this project's Connectors line (${allowed.join(", ")}). Ask the Tech Lead.`;
  if (!isRead(parts.tool))
    return `agents only read connectors, and ${parts.tool} may change something. Put the change under Requests for other agents; the Tech Lead makes it with the user's agreement.`;
  return null;
}

if (process.argv[1]?.endsWith("guard-mcp.mjs")) {
  await failOpen(async () => {
    const reason = checkMcp(await readInput());
    if (reason) deny(reason);
  });
}
