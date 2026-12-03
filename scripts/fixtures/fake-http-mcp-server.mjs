// A fake Streamable HTTP MCP server for the Code Mode tests. It answers on 127.0.0.1 at a random port,
// prints the port, and accepts only the bearer token in FAKE_HTTP_TOKEN. initialize answers with JSON
// and a session id; tools/list and tools/call answer as server-sent events.
import { createServer } from "node:http";

const token = process.env.FAKE_HTTP_TOKEN || "";
const SESSION = "session-123";
const tools = [
  { name: "whoami", description: "Says whether the request was signed in", inputSchema: { type: "object", properties: {} } },
  { name: "create_note", description: "Makes a note", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
];

const server = createServer((req, res) => {
  if (req.headers.authorization !== `Bearer ${token}`) {
    res.writeHead(401).end();
    return;
  }
  if (req.method === "DELETE") {
    res.writeHead(200).end();
    return;
  }
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const message = JSON.parse(body);
    if (message.id === undefined) {
      res.writeHead(202).end();
      return;
    }
    if (message.method !== "initialize" && (req.headers["mcp-session-id"] !== SESSION || !req.headers["mcp-protocol-version"])) {
      res.writeHead(400).end();
      return;
    }
    const answer = (result) => ({ jsonrpc: "2.0", id: message.id, result });
    if (message.method === "initialize") {
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": SESSION });
      res.end(JSON.stringify(answer({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake-http", version: "1" } })));
      return;
    }
    let result;
    if (message.method === "tools/list") result = { tools };
    else if (message.params?.name === "whoami") result = { content: [{ type: "text", text: JSON.stringify({ signedIn: true, session: req.headers["mcp-session-id"] }) }] };
    else if (message.params?.name === "create_note") result = { content: [{ type: "text", text: JSON.stringify({ created: message.params.arguments.text }) }] };
    else result = { content: [{ type: "text", text: "unknown tool" }], isError: true };
    res.writeHead(200, { "content-type": "text/event-stream" });
    // A notification first, then the answer split over two data lines, as SSE allows.
    res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress", params: { progress: 1 } })}\n\n`);
    const text = JSON.stringify(answer(result));
    const half = text.indexOf(',"result"') + 1; // between two members, where a line break is valid JSON
    res.end(`event: message\ndata: ${text.slice(0, half)}\ndata: ${text.slice(half)}\n\n`);
  });
});
server.listen(0, "127.0.0.1", () => process.stdout.write(`${server.address().port}\n`));
