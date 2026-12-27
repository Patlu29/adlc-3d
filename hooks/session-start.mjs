// SessionStart hook: warns once when the plugin's pre-5.0 name, adlc-3d, is also enabled. Both would
// run their hooks and offer the same agents. Reads Claude Code's settings files only; never blocks.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { LEGACY_PLUGIN, failOpen, readInput } from "./lib.mjs";

// The last settings file that names the old plugin decides, as user < project < local in Claude Code.
export function legacyEnabled(cwd, home = homedir()) {
  let enabled = false;
  for (const file of [join(home, ".claude", "settings.json"), join(cwd, ".claude", "settings.json"), join(cwd, ".claude", "settings.local.json")]) {
    let settings;
    try {
      settings = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    for (const [key, value] of Object.entries(settings?.enabledPlugins ?? {}))
      if (key === LEGACY_PLUGIN || key.startsWith(`${LEGACY_PLUGIN}@`)) enabled = value === true;
  }
  return enabled;
}

if (process.argv[1]?.endsWith("session-start.mjs")) {
  await failOpen(async () => {
    const input = await readInput();
    if (!input?.cwd || !legacyEnabled(input.cwd)) return;
    const message = `adlc: the older adlc-3d plugin is also enabled. Both run their hooks and offer the same agents, so disable one (claude plugin disable ${LEGACY_PLUGIN}@prakash-plugins), then restart.`;
    // systemMessage shows it to the user; additionalContext tells Claude, so it can explain.
    process.stdout.write(JSON.stringify({ systemMessage: message, hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: message } }));
  });
}
