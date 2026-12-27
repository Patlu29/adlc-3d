// SessionStart hook. Warns once when the plugin's pre-5.0 name, adlc-3d, is also enabled (both would
// run their hooks and offer the same agents), and when an adlc 3D project does not have the 3D pack
// enabled (its developers and the 3D knowledge live there from 5.0.0-beta.3). Reads Claude Code's
// settings files and the project's manifest only; never blocks.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { LEGACY_PLUGIN, failOpen, loadProfile, readInput } from "./lib.mjs";
import { projectFromCwd } from "./runs.mjs";

export const PACK_3D = "adlc-pack-3d-web";

// The last settings file that names the plugin decides, as user < project < local in Claude Code.
export function legacyEnabled(cwd, home = homedir()) {
  return pluginEnabled(LEGACY_PLUGIN, cwd, home);
}

export function pluginEnabled(name, cwd, home = homedir()) {
  let enabled = false;
  for (const file of [join(home, ".claude", "settings.json"), join(cwd, ".claude", "settings.json"), join(cwd, ".claude", "settings.local.json")]) {
    let settings;
    try {
      settings = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    for (const [key, value] of Object.entries(settings?.enabledPlugins ?? {}))
      if (key === name || key.startsWith(`${name}@`)) enabled = value === true;
  }
  return enabled;
}

// An adlc project whose profile has a 3d-web workspace or, without a profile, whose root package.json
// depends on three or @react-three/fiber.
export function is3dProject(root) {
  const profile = loadProfile(root);
  if (profile) return profile.workspaces.some((w) => w && w.pack === "3d-web");
  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
    return Boolean(deps.three || deps["@react-three/fiber"]);
  } catch {
    return false;
  }
}

export function messages(cwd, home = homedir()) {
  const out = [];
  // Project settings are read from the project root when there is one, else from the folder itself.
  const root = projectFromCwd(cwd);
  const base = root || cwd;
  if (legacyEnabled(base, home))
    out.push(`adlc: the older adlc-3d plugin is also enabled. Both run their hooks and offer the same agents, so disable one (claude plugin disable ${LEGACY_PLUGIN}@prakash-plugins), then restart.`);
  if (root && is3dProject(root) && !pluginEnabled(PACK_3D, root, home) && !pluginEnabled(LEGACY_PLUGIN, root, home))
    out.push(`adlc: this is a 3D project, and the 3D team (scene, technical art, performance, frontend and backend developers, and the 3D knowledge) is in the ${PACK_3D} plugin, which the settings do not enable. Install it with claude plugin install ${PACK_3D}@prakash-plugins, then restart. Ignore this if you load it another way, such as --plugin-dir.`);
  return out;
}

if (process.argv[1]?.endsWith("session-start.mjs")) {
  await failOpen(async () => {
    const input = await readInput();
    if (!input?.cwd) return;
    const found = messages(input.cwd);
    if (!found.length) return;
    const message = found.join("\n\n");
    // systemMessage shows it to the user; additionalContext tells Claude, so it can explain.
    process.stdout.write(JSON.stringify({ systemMessage: message, hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: message } }));
  });
}
