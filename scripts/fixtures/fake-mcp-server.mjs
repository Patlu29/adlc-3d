#!/usr/bin/env node
// A small MCP server over stdio for the Code Mode tests. It holds a token in its own environment,
// which the script must never see.
import { createInterface } from "node:readline";

const items = Array.from({ length: 30 }, (_, i) => ({ id: `item-${i + 1}`, name: `Item ${i + 1}`, size: (i + 1) * 10 }));
const tools = [
  { name: "list_items", description: "List items, newest first.", inputSchema: { type: "object", properties: { limit: { type: "integer", description: "How many" } } } },
  { name: "get_item", description: "Get one item with its details.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "create_item", description: "Create an item.", inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "has_token", description: "Whether the server was given its token.", inputSchema: { type: "object", properties: {} } },
  { name: "fail", description: "Always fails.", inputSchema: { type: "object", properties: {} } },
];
const text = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const handlers = {
  list_items: ({ limit = 10 }) => text(items.slice(0, limit).map(({ id, name }) => ({ id, name }))),
  get_item: ({ id }) => text({ ...items.find((i) => i.id === id), detail: "x".repeat(2000) }),
  create_item: ({ name }) => text({ id: `item-${items.length + 1}`, name }),
  has_token: () => text({ hasToken: process.env.FAKE_MCP_TOKEN === "s3cret-token" }),
  fail: () => ({ isError: true, content: [{ type: "text", text: "the fake tool failed" }] }),
};
const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
createInterface({ input: process.stdin }).on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.id == null) return;
  if (msg.method === "initialize") return send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } } });
  if (msg.method === "tools/list") return send({ jsonrpc: "2.0", id: msg.id, result: { tools } });
  if (msg.method === "tools/call") {
    const h = handlers[msg.params.name];
    return send({ jsonrpc: "2.0", id: msg.id, ...(h ? { result: h(msg.params.arguments || {}) } : { error: { code: -32602, message: `no tool ${msg.params.name}` } }) });
  }
  send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "method not found" } });
});
