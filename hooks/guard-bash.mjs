// PreToolUse guard for Bash in an ADLC project. Stops the shell commands that would let Claude or an
// agent act as the user in ClickUp or in a chat channel. It is a speed bump, not a wall: a determined
// command can be disguised. The real control for approvals is that the token owner's ClickUp comments
// never count as approvals (see tracker/cli.mjs, gate status). With GitHub as the tracker, it also
// keeps commands away from gh's login and from writing issues around the tracker.

import { join } from "node:path";
import { emit, failOpen, findProjectRoot, hooksDisabled, readInput } from "./lib.mjs";

const RULES = [
  [/\bapprovers\s+(?:add|remove)\b/, "approvers are added and removed only by the user, in their own terminal. Ask the user to run it"],
  [/\bCLICKUP_API_URL\s*=/, "CLICKUP_API_URL is only for the plugin's own tests; a fake server could fake an approval"],
  [/api\.clickup\.com/i, "ClickUp is reached only through the tracker command, which checks content and keeps the record. Use node \"${CLAUDE_PLUGIN_ROOT}/tracker/cli.mjs\""],
  [/\bapprovers\s+\$/, "approvers are added and removed only by the user, in their own terminal. Ask the user to run it"],
  [/\b(?:CLICKUP_API_TOKEN|SLACK_WEBHOOK_URL|TEAMS_WEBHOOK_URL)\b/, "commands must not touch the ClickUp token or a webhook URL; the tracker reads them itself, and the user sets them in their own shell profile"],
  [/(?:^|[;&|(]\s*)(?:printenv|env)\s*(?:$|[;&|)])/, "commands must not print the whole environment, which holds the ClickUp token and webhook URLs"],
  // GitHub as a tracker: the tracker writes as the user's gh login, so no command may change that
  // login, read its token, or write issues and project items around the tracker.
  [/\bgh\s+auth\s+(?:token|switch|login|logout|refresh|setup-git)\b/, "commands must not read gh's token or change its login; the user does that in their own terminal"],
  [/\b(?:GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GH_HOST|GH_CONFIG_DIR)\b/, "commands must not set or read gh's token, host or configuration; the tracker uses the user's own gh login"],
  [/\bgh\s+(?:-{1,2}[\w-]+(?:[=\s]+\S+)?\s+)*issue\s+(?:create|edit|comment|close|reopen|delete|transfer|pin|unpin|lock|unlock)\b/, "issues are written only by the tracker command, which checks content and keeps the record. Use node \"${CLAUDE_PLUGIN_ROOT}/tracker/cli.mjs\""],
  [/\bgh\s+(?:-{1,2}[\w-]+(?:[=\s]+\S+)?\s+)*project\s+(?!list\b|view\b|field-list\b|item-list\b)[\w-]+/, "project items and fields are changed only by the tracker command. Use node \"${CLAUDE_PLUGIN_ROOT}/tracker/cli.mjs\""],
  // Any field (-f, -F, attached or not) makes gh api send a POST, so fields count as writes.
  // Within one command: line continuations count, but not the next command after |, & or ;.
  [/\bgh\s+api\b[^;&|]*?(?:-X\s*=?\s*(?:POST|PATCH|PUT|DELETE)\b|--method[=\s]+(?:POST|PATCH|PUT|DELETE)\b|\s-[fF]|--(?:raw-)?field\b|--input\b|\bgraphql\b)/i, "writes through gh api are made only by the tracker command; read-only gh commands are fine"],
  // A speed bump, not a wall: a determined command can disguise it. The trust record itself is out of
  // the script's reach, which is the real control.
  [/\brunner\.mjs\b[^;&|]*(?:\btrust\b|\$)/, "trusting a Code Mode configuration lets it run commands with the user's secrets, so only the user does it, in their own terminal"],
  [/\bgh\s+alias\s+(?:set|import)\b/, "gh aliases could hide issue or project writes from this guard; the user sets aliases in their own terminal"],
];

export function checkBash(input) {
  const command = input?.tool_input?.command;
  const cwd = input?.cwd;
  if (typeof command !== "string" || !cwd) return null;
  const located = findProjectRoot(join(cwd, ".adlc-probe"), cwd);
  if (!located || hooksDisabled(located.root)) return null;
  // Quotes and backslashes are dropped first, so approvers "add" is caught like approvers add.
  const plain = command.replace(/["'\\`]/g, "");
  for (const [pattern, why] of RULES) if (pattern.test(plain)) return why;
  return null;
}

if (process.argv[1]?.endsWith("guard-bash.mjs")) {
  await failOpen(async () => {
    const reason = checkBash(await readInput());
    if (reason) emit("PreToolUse", { permissionDecision: "deny", permissionDecisionReason: `adlc-3d guard: ${reason}.` });
  });
}
