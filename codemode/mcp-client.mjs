// A minimal MCP client over stdio (newline-delimited JSON-RPC 2.0), enough for Code Mode:
// initialize, tools/list and tools/call. No dependencies. It runs only in the trusted runner, so
// a server's credentials (passed in its env) never reach the generated script.

import { spawn } from "node:child_process";

const PROTOCOL_VERSION = "2025-06-18";
const REQUEST_TIMEOUT_MS = 60_000;

export class McpError extends Error {}

export async function connectStdio(name, { command, args = [], env = {}, cwd, track = () => {} }) {
  // Its own process group, so closing it also stops anything it started (an npx wrapper, say).
  const child = spawn(command, args, { cwd, env: { PATH: process.env.PATH, ...env }, stdio: ["pipe", "pipe", "pipe"], detached: true });
  track(child);
  let nextId = 1;
  const pending = new Map();
  let buffer = "";
  let stderr = "";
  let closed = false;

  const failAll = (error) => {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };
  child.on("error", (error) => {
    closed = true;
    failAll(new McpError(`MCP server ${name} could not start: ${error.message}`));
  });
  child.on("exit", (code) => {
    closed = true;
    failAll(new McpError(`MCP server ${name} exited (${code})${stderr ? `: ${stderr.trim().split("\n").slice(-1)[0].slice(0, 200)}` : ""}`));
  });
  child.stderr.on("data", (d) => {
    stderr = (stderr + d).slice(-2000);
  });
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.id == null || !pending.has(message.id)) continue;
      const { resolve, reject, timer } = pending.get(message.id);
      clearTimeout(timer);
      pending.delete(message.id);
      if (message.error) reject(new McpError(`${name}: ${message.error.message || "error"}`));
      else resolve(message.result);
    }
  });

  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(new McpError(`MCP server ${name} is not running`));
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new McpError(`${name}: ${method} timed out`));
      }, REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      send({ jsonrpc: "2.0", id, method, params });
    });

  await request("initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "adlc-3d-codemode", version: "0.1.0" } });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });

  return {
    name,
    pid: child.pid,
    async listTools() {
      const tools = [];
      let cursor;
      for (let page = 0; page < 20; page += 1) {
        const result = await request("tools/list", cursor ? { cursor } : {});
        tools.push(...(result.tools || []));
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      return tools;
    },
    callTool: (tool, args) => request("tools/call", { name: tool, arguments: args ?? {} }),
    close() {
      if (closed) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    },
  };
}
