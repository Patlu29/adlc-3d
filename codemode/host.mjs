// The script host. Runs the model-written script in a Node process started with the permission
// model on: it may read only this file and the script, and may not write files, start processes
// or workers, or open network connections. Its environment is empty. The only way out is
// process.send to the trusted runner, which decides what each call may do.
//
// Each server is a global object whose methods are tool names:
//   const items = await demo.list_items({ limit: 5 });

// The permission model does not cover signals, so the script must not be able to kill the runner
// or any other process of the user's. Locked before the script loads.
// _debugProcess sends SIGUSR1, which switches on another Node process's inspector.
for (const name of ["kill", "_kill", "_debugProcess", "_debugEnd", "_rawDebug", "dlopen", "setUncaughtExceptionCaptureCallback"]) {
  if (!(name in process)) continue;
  Object.defineProperty(process, name, {
    value: () => {
      throw new Error("process signals are not available to Code Mode scripts");
    },
    writable: false,
    configurable: false,
  });
}

// If the runner goes away (killed, crashed), this process ends with it.
let finished = false;
process.on("disconnect", () => {
  if (!finished) process.exit(1);
});

const scriptPath = process.argv[2];
const servers = JSON.parse(process.argv[3] || "[]");
const pending = new Map();
let nextId = 1;

process.on("message", (message) => {
  // The runner measures this process before it ends, then lets it go.
  if (message?.type === "bye") {
    finished = true;
    return process.disconnect();
  }
  const entry = pending.get(message?.id);
  if (!entry) return;
  pending.delete(message.id);
  if (message.ok) entry.resolve(message.value);
  else entry.reject(new Error(message.error));
});

function call(server, tool, args) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    process.send({ type: "call", id, server, tool, args: args ?? {} });
  });
}

for (const server of servers) {
  globalThis[server] = new Proxy(
    {},
    {
      get(_target, tool) {
        if (typeof tool !== "string" || tool === "then") return undefined;
        return (args) => call(server, tool, args);
      },
    }
  );
}

try {
  await import(new URL(`file://${scriptPath}`).href);
  process.send({ type: "done" });
} catch (error) {
  process.send({ type: "failed", error: String(error?.stack || error).slice(0, 2000) });
  finished = true;
  process.disconnect();
  process.exitCode = 1;
}
