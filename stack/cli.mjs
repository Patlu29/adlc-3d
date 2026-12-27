#!/usr/bin/env node
// adlc stack command (thin slice).
//   node stack/cli.mjs detect [--project <dir>]           Print the proposed profile; writes nothing
//   node stack/cli.mjs detect --write [--project <dir>]   Write docs/stack.json and docs/stack.md, after the user agreed
//   node stack/cli.mjs detect --write --replace           Replace an existing profile (hand edits are lost)
//   node stack/cli.mjs show [--project <dir>]             Print the current profile and any differences from a fresh detect
//   node stack/cli.mjs commands <check> [--workspace <name>] [--project <dir>]
//                                                         Print the argument list for one check, as JSON

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COMMANDS, detect, renderProfile, validateProfile } from "./detect.mjs";

function parse(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  const positional = [];
  for (let i = 0; i < rest.length; i += 1) {
    if (!rest[i].startsWith("--")) positional.push(rest[i]);
    else if (rest[i] === "--write" || rest[i] === "--replace") flags[rest[i].slice(2)] = true;
    else {
      const value = rest[i + 1];
      if (value === undefined || value.startsWith("--")) return { error: `${rest[i]} needs a value` };
      flags[rest[i].slice(2)] = value;
      i += 1;
    }
  }
  return { command, flags, positional };
}

export function main(argv, out = (s) => process.stdout.write(`${s}\n`)) {
  const parsed = parse(argv);
  if (parsed.error) {
    out(parsed.error);
    return 1;
  }
  const { command, flags, positional } = parsed;
  const project = resolve(flags.project || process.cwd());
  const profilePath = join(project, "docs", "stack.json");
  if (command === "detect") {
    const profile = detect(project);
    out(renderProfile(profile));
    if (!flags.write) {
      out("Nothing written. Show this to the user; once they agree, run detect --write.");
      return 0;
    }
    if (existsSync(profilePath) && !flags.replace) {
      out("docs/stack.json already exists and was not changed. To replace it, after the user agreed, run detect --write --replace and carry over any hand edits (ownership, commands) they want kept.");
      return 2;
    }
    mkdirSync(join(project, "docs"), { recursive: true });
    writeFileSync(profilePath, `${JSON.stringify(profile, null, 2)}\n`);
    writeFileSync(join(project, "docs", "stack.md"), `${renderProfile(profile)}\n`);
    out("Written docs/stack.json and docs/stack.md.");
    return 0;
  }
  if (!existsSync(profilePath)) {
    out("There is no docs/stack.json. Run detect, show it to the user, then detect --write.");
    return 2;
  }
  let profile;
  try {
    profile = JSON.parse(readFileSync(profilePath, "utf8"));
  } catch (error) {
    out(`docs/stack.json is not valid JSON: ${error.message}`);
    return 2;
  }
  const problems = validateProfile(profile);
  if (problems.length) {
    out(`docs/stack.json has problems:\n${problems.map((p) => `- ${p}`).join("\n")}`);
    return 2;
  }
  if (command === "show") {
    out(renderProfile(profile));
    // The stack can change between iterations: compare with a fresh look at the repository.
    const fresh = detect(project);
    const key = (ws) => `${ws.root}|${ws.pack}|${ws.packageManager}|${ws.frameworks.join(",")}`;
    const now = new Set(fresh.workspaces.map(key));
    const before = new Set(profile.workspaces.map(key));
    const added = fresh.workspaces.filter((w) => !before.has(key(w)));
    const gone = profile.workspaces.filter((w) => !now.has(key(w)));
    if (added.length || gone.length)
      out(`The repository has changed since the profile was agreed:\n${[...added.map((w) => `- new or changed: ${w.root} (${w.pack}, ${w.frameworks.join(", ") || "no frameworks"})`), ...gone.map((w) => `- no longer found as recorded: ${w.root} (${w.pack})`)].join("\n")}\nShow the user, then update the profile with their agreement.`);
    return 0;
  }
  if (command === "commands") {
    const check = positional[0];
    if (!COMMANDS.includes(check)) {
      out(`check must be one of ${COMMANDS.join(", ")}`);
      return 1;
    }
    const list = flags.workspace ? profile.workspaces.filter((w) => w.name === flags.workspace) : profile.workspaces;
    out(JSON.stringify(list.map((w) => ({ workspace: w.name, cwd: w.root, argv: w.commands[check] ?? null }))));
    return 0;
  }
  out("usage: stack/cli.mjs detect [--write] | show | commands <check> [--workspace <name>]  [--project <dir>]");
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
