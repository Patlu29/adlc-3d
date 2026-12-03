#!/usr/bin/env node
// Tests the tracker's GitHub provider in-process, with a fake `gh` backed by a mock of the GitHub
// REST and GraphQL calls the client makes. Run from the repository root: node scripts/test-github.mjs
// No network, no gh install and no GitHub account are needed.

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../tracker/cli.mjs";
import { parseResponse } from "../tracker/github.mjs";

let failures = 0;
let passes = 0;
function ok(condition, name, detail = "") {
  if (condition) passes += 1;
  else {
    failures += 1;
    console.error(`FAIL: ${name}${detail ? `\n  ${String(detail).split("\n").join("\n  ")}` : ""}`);
  }
}

const REPO = "acme/viewer";
const OWNER = { login: "owner", id: 1 };
const OTHER = { login: "stranger", id: 99 };

// ---------- mock GitHub ----------

const gh = {
  me: OWNER,
  scopes: "repo, project",
  private: true,
  issues: new Map(),
  labels: new Set(),
  items: new Map(), // contentId -> item
  comments: [],
  subIssues: [],
  calls: [],
  fail: [], // { match: RegExp on the call, status | network, times, graphqlType }
  options: [
    { id: "opt-todo", name: "Todo" },
    { id: "opt-progress", name: "In Progress" },
    { id: "opt-review", name: "In Review" },
    { id: "opt-done", name: "Done" },
  ],
  workflows: [{ name: "Item closed", enabled: true }, { name: "Auto-add to project", enabled: false }],
  nextNumber: 1,
  users: { owner: { id: 1, login: "owner", type: "User" }, stranger: { id: 99, login: "stranger", type: "User" }, alex: { id: 2, login: "alex", type: "User" }, sam: { id: 3, login: "sam", type: "User" }, reader: { id: 4, login: "reader", type: "User" }, "deploy-bot": { id: 5, login: "deploy-bot", type: "Bot" } },
  roles: { owner: "admin", alex: "write", sam: "maintain", reader: "read" },
  issueRepo: null, // set to simulate a transfer
  deletions: [],
  nextCommentId: 3_000_000_000,
};

function addIssue({ title, body = "", labels = [], user = gh.me }) {
  const number = gh.nextNumber++;
  const issue = {
    number,
    id: 1000 + number,
    node_id: `I_${number}`,
    title,
    body,
    state: "open",
    state_reason: null,
    labels: labels.map((name) => ({ name })),
    user: { login: user.login, id: user.id },
    html_url: `https://github.com/${REPO}/issues/${number}`,
  };
  gh.issues.set(number, issue);
  return issue;
}

function http(status, data, headers = {}) {
  const head = Object.entries({ "Content-Type": "application/json", "X-Oauth-Scopes": gh.scopes, ...headers }).map(([k, v]) => `${k}: ${v}`).join("\n");
  return { code: status >= 400 ? 1 : 0, stdout: `HTTP/2.0 ${status} X\n${head}\n\n${data === undefined ? "" : JSON.stringify(data)}`, stderr: status >= 400 ? `gh: HTTP ${status}` : "" };
}

function fakeGh(args, input) {
  const graphql = args[0] === "graphql";
  const method = graphql ? "POST" : args[args.indexOf("-X") + 1];
  const path = graphql ? "graphql" : args[args.indexOf("-X") + 2];
  const body = input ? JSON.parse(input) : undefined;
  const label = graphql ? `graphql ${body.query.replace(/\s+/g, " ").slice(0, 80)}` : `${method} ${path}`;
  gh.calls.push({ label, method, path, body, graphql });
  const rule = gh.fail.find((f) => f.times > 0 && f.match.test(label));
  if (rule) {
    rule.times -= 1;
    if (rule.network) return { code: 1, stdout: "", stderr: "error connecting to api.github.com" };
    if (rule.graphqlType) return http(200, { errors: [{ type: rule.graphqlType, message: `injected ${rule.graphqlType}` }] });
    return http(rule.status, { message: rule.message || "injected" }, rule.headers || {});
  }
  if (graphql) return graphqlCall(body);
  const repoPath = `repos/${REPO}`;
  let m;
  if (method === "GET" && path === "user") return http(200, { login: gh.me.login, id: gh.me.id });
  if (method === "GET" && (m = /^users\/([^/?]+)$/.exec(path))) {
    const u = gh.users[decodeURIComponent(m[1])];
    return u ? http(200, u) : http(404, { message: "Not Found" });
  }
  if (method === "GET" && (m = /^repos\/[^/]+\/[^/]+\/collaborators\/([^/]+)\/permission$/.exec(path))) {
    const role = gh.roles[decodeURIComponent(m[1])];
    if (!role) return http(404, { message: "Not Found" });
    return http(200, { permission: role === "maintain" ? "write" : role, role_name: role, user: { permissions: { push: ["write", "maintain", "admin"].includes(role) } } });
  }
  if (method === "GET" && (m = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments\?(.*)$/.exec(path))) {
    const page = Number(new URLSearchParams(m[2]).get("page"));
    const all = gh.comments.filter((c) => c.issue === Number(m[1]));
    return http(200, all.slice((page - 1) * 100, page * 100).map((c) => ({ id: c.id, node_id: `IC_${c.id}`, user: c.user, performed_via_github_app: c.viaApp ? { slug: "some-app" } : null, body: c.body, created_at: c.created_at })));
  }
  if (method === "GET" && path === repoPath) return http(200, { full_name: REPO, private: gh.private, permissions: { push: true } });
  if (method === "GET" && (m = /^repos\/[^/]+\/[^/]+\/issues\?(.*)$/.exec(path))) {
    const q = new URLSearchParams(m[1]);
    const page = Number(q.get("page"));
    const all = [...gh.issues.values()].filter((i) => !q.get("creator") || i.user.login === q.get("creator"));
    return http(200, all.slice((page - 1) * 100, page * 100));
  }
  if ((m = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)$/.exec(path))) {
    const issue = gh.issues.get(Number(m[1]));
    if (!issue) return http(404, { message: "Not Found" });
    if (method === "GET") return http(200, issue);
    if (method === "PATCH") {
      Object.assign(issue, body);
      return http(200, issue);
    }
  }
  if (method === "POST" && path === `${repoPath}/issues`) return http(201, addIssue(body));
  if (method === "POST" && path === `${repoPath}/labels`) {
    if (gh.labels.has(body.name)) return http(422, { message: "Validation Failed", errors: [{ code: "already_exists" }] });
    gh.labels.add(body.name);
    return http(201, { name: body.name });
  }
  if ((m = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/(comments|labels|sub_issues)(?:\/(.+))?$/.exec(path))) {
    const issue = gh.issues.get(Number(m[1]));
    if (!issue) return http(404, { message: "Not Found" });
    if (m[2] === "comments") {
      const comment = { id: gh.nextCommentId++, body: body.body, created_at: new Date().toISOString(), issue: issue.number, user: { id: gh.me.id, login: gh.me.login, type: "User" } };
      gh.comments.push(comment);
      return http(201, comment);
    }
    if (m[2] === "labels" && method === "POST") {
      for (const name of body.labels) {
        if (!gh.labels.has(name)) return http(422, { message: `label ${name} does not exist` });
        if (!issue.labels.some((l) => l.name === name)) issue.labels.push({ name });
      }
      return http(200, issue.labels);
    }
    if (m[2] === "labels" && method === "DELETE") {
      const name = decodeURIComponent(m[3]);
      if (!issue.labels.some((l) => l.name === name)) return http(404, { message: "Label does not exist" });
      issue.labels = issue.labels.filter((l) => l.name !== name);
      return http(200, issue.labels);
    }
    if (m[2] === "sub_issues") {
      if (gh.subIssues.some((s) => s.child === body.sub_issue_id)) return http(422, { message: "already has a parent" });
      if (typeof body.sub_issue_id !== "number") return http(422, { message: "sub_issue_id must be a number" });
      gh.subIssues.push({ parent: issue.number, child: body.sub_issue_id });
      return http(201, {});
    }
  }
  return http(404, { message: `mock has no ${method} ${path}` });
}

function graphqlCall({ query, variables }) {
  if (query.includes("nodes(ids")) {
    const nodes = variables.ids.map((id) => {
      const c = gh.comments.find((x) => `IC_${x.id}` === id);
      return c ? { id, isMinimized: Boolean(c.minimized), lastEditedAt: c.edited ? new Date().toISOString() : null } : null;
    });
    return http(200, { data: { nodes } });
  }
  if (query.includes("COMMENT_DELETED_EVENT")) {
    const number = Number(String(variables.id).replace("I_", ""));
    if (!gh.issues.has(number)) return http(200, { data: { node: null } });
    return http(200, { data: { node: { repository: { nameWithOwner: gh.issueRepo || REPO }, timelineItems: { nodes: gh.deletions.map((at) => ({ createdAt: at })) } } } });
  }
  if (query.includes("repositoryOwner"))
    return http(200, {
      data: {
        repositoryOwner: {
          projectV2: {
            id: "PVT_1",
            title: "Viewer board",
            url: "https://github.com/users/owner/projects/3",
            fields: { nodes: [{ id: "F_status", name: "Status", dataType: "SINGLE_SELECT", options: gh.options }, { id: "F_points", name: "Points", dataType: "NUMBER" }, { id: "F_title", name: "Title", dataType: "TITLE" }] },
            workflows: { nodes: gh.workflows },
          },
        },
      },
    });
  if (query.includes("addProjectV2ItemById")) {
    let item = gh.items.get(variables.c);
    if (!item) {
      const number = Number(variables.c.replace("I_", ""));
      item = { id: `PVTI_${number}`, number, status: null, points: null };
      gh.items.set(variables.c, item);
    }
    return http(200, { data: { addProjectV2ItemById: { item: { id: item.id } } } });
  }
  const item = [...gh.items.values()].find((i) => i.id === variables?.i);
  if (query.includes("clearProjectV2ItemFieldValue")) {
    if (variables.f === "F_points") item.points = null;
    return http(200, { data: { clearProjectV2ItemFieldValue: { projectV2Item: { id: item.id } } } });
  }
  if (query.includes("updateProjectV2ItemFieldValue")) {
    if (variables.o !== undefined) {
      const option = gh.options.find((o) => o.id === variables.o);
      if (!option) return http(200, { errors: [{ type: "", message: "Could not resolve to a single select option" }] });
      item.status = option.name;
    } else item.points = variables.n;
    return http(200, { data: { updateProjectV2ItemFieldValue: { projectV2Item: { id: item.id } } } });
  }
  if (query.includes("items(first")) {
    const nodes = [...gh.items.values()].map((i) => ({ id: i.id, content: { number: i.number, repository: { nameWithOwner: REPO } }, fieldValueByName: i.status ? { name: i.status } : null }));
    return http(200, { data: { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } });
  }
  return http(200, { errors: [{ type: "", message: "mock has no such query" }] });
}

// ---------- helpers ----------

const STORIES = `# User stories

### US-1: Rotate the model (FR-5, Must, 3 pts)
As a shopper, I want to rotate the product by dragging, so that I can see it from every side.

**Acceptance criteria**
- AC-1: Given the scene has loaded, when I drag horizontally, then the model rotates
- AC-2: Given I use only the keyboard, when I press the arrow keys, then the model rotates

### US-2: Change the colour (FR-6, Should)
As a shopper, I want to change the shade colour, so that I can preview options.

**Acceptance criteria**
- AC-1: Given the panel is open, when I pick a colour, then the shade changes within 200 ms
`;

const QA = `# QA report

## Bugs
### BUG-1: Drag stops after one second
- Severity: major
- Breaks: US-1 AC-1
`;

function makeProject() {
  const dir = mkdtempSync(join(tmpdir(), "adlc-github-"));
  mkdirSync(join(dir, "docs", "requirements"), { recursive: true });
  writeFileSync(join(dir, "docs", "project-status.md"), "# Project status\n");
  writeFileSync(join(dir, "docs", "requirements", "user-stories.md"), STORIES);
  writeFileSync(join(dir, "docs", "qa-report.md"), QA);
  return dir;
}

let sleeps = 0;
async function run(dir, args) {
  const chunks = [];
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk) => {
    chunks.push(String(chunk));
    return true;
  };
  let code;
  try {
    code = await main([...args, "--project", dir], { ghRun: async (a, i) => fakeGh(a, i), sleep: async () => { sleeps += 1; } });
  } finally {
    process.stdout.write = write;
  }
  return { code, out: chunks.join("") };
}

const state = (dir) => JSON.parse(readFileSync(join(dir, "docs", "tracker", "remote.json"), "utf8"));
const config = (dir) => JSON.parse(readFileSync(join(dir, "docs", "tracker", "config.json"), "utf8"));
const issueNamed = (id) => [...gh.issues.values()].filter((i) => i.title.startsWith(`[${id}]`));
const writes = () => gh.calls.filter((c) => c.method !== "GET" && !(c.graphql && !/mutation/.test(c.body.query))).length;

// ---------- response parsing ----------

{
  const parsed = parseResponse('HTTP/2.0 201 Created\nX-Oauth-Scopes: repo\nRetry-After: 30\n\n{"a":1}');
  ok(parsed.status === 201 && parsed.headers["retry-after"] === "30" && parsed.body === '{"a":1}', "gh -i output is split into status, headers and body", JSON.stringify(parsed));
  ok(parseResponse("") === null, "no status line means no response");
}

// ---------- setup ----------

const dir = makeProject();
{
  let r = await run(dir, ["init", "--provider", "github", "--repo", "acme"]);
  ok(r.code === 1 && /--repo <owner\/name> and --project-number/.test(r.out), "init needs a repository and a project number", r.out);
  r = await run(dir, ["init", "--provider", "github", "--repo", REPO, "--project-number", "3"]);
  ok(r.code === 0, "init sets up the GitHub provider and checks it", r.out);
  ok(/signed in to GitHub as owner/.test(r.out) && /Viewer board/.test(r.out), "check names the login and the project", r.out);
  ok(/move cards on their own.*Item closed/.test(r.out) && !/Auto-add/.test(r.out.split("Warning")[1] || ""), "check warns about enabled workflows that move cards", r.out);
  ok(/Number field named Points/.test(r.out), "check finds the Points field", r.out);
  const c = config(dir);
  ok(c.provider === "github" && c.repo === REPO && c.project === "3" && c.projectOwner === "acme", "the config records the repository and project", JSON.stringify(c));
  ok(c.ownerId === "1" && c.ownerLogin === "owner", "the tracker's own login is recorded", JSON.stringify(c));
  ok(c.statusMap.backlog === "Todo" && c.statusMap.in_progress === "In Progress" && c.statusMap.in_review === "In Review" && c.statusMap.done === "Done", "the status map is proposed from the Status options", JSON.stringify(c.statusMap));
  ok(c.github?.projectId === "PVT_1" && c.github.options.Done === "opt-done" && c.github.pointsFieldId === "F_points", "project and field ids are cached", JSON.stringify(c.github));
  ok(!gh.calls.some((c2) => /token/i.test(c2.label)), "the tracker never asks gh for a token");
}

// ---------- push ----------

{
  // An issue someone else opened with a card's name is never adopted.
  addIssue({ title: "[US-2] Change the colour", user: OTHER });
  gh.calls = [];
  let r = await run(dir, ["push"]);
  ok(r.code === 0, "push succeeds", r.out);
  ok(issueNamed("US-1").length === 1 && issueNamed("BUG-1").length === 1, "push creates one issue per card", [...gh.issues.values()].map((i) => i.title).join("\n"));
  ok(issueNamed("US-2").length === 2 && issueNamed("US-2").some((i) => i.user.login === "owner"), "an issue opened by someone else is not adopted", JSON.stringify(issueNamed("US-2").map((i) => i.user.login)));
  const us1 = issueNamed("US-1")[0];
  const s = state(dir);
  ok(s.cards["US-1"].key === `#${us1.number}` && s.cards["US-1"].remoteId === String(us1.number) && s.cards["US-1"].dbId === String(us1.id), "the card records the issue number, key and database id", JSON.stringify(s.cards["US-1"]));
  const item = gh.items.get(us1.node_id);
  ok(item?.status === "Todo" && item.points === 3, "the issue is on the board with its Status and Points", JSON.stringify(item));
  ok(us1.labels.some((l) => l.name === "adlc-story") || us1.labels.length > 0, "labels are set on create", JSON.stringify(us1.labels));
  ok(sleeps > 0, "writes are paced");
  gh.calls = [];
  r = await run(dir, ["push"]);
  ok(r.code === 0 && writes() === 0, "a second push with no changes writes nothing", gh.calls.map((c) => c.label).join("\n"));
}

// ---------- idempotency across a failure ----------

{
  writeFileSync(join(dir, "docs", "qa-report.md"), `${QA}\n### BUG-2: Panel flickers\n- Severity: minor\n`);
  gh.fail.push({ match: /addProjectV2ItemById/, network: true, times: 1 });
  let r = await run(dir, ["push"]);
  ok(r.code === 3 && /queued/.test(r.out), "a failure after the issue is created queues the push", r.out);
  ok(issueNamed("BUG-2").length === 1 && state(dir).cards["BUG-2"].remoteId && !state(dir).cards["BUG-2"].itemId, "the created issue is recorded before the board step", JSON.stringify(state(dir).cards["BUG-2"]));
  r = await run(dir, ["push"]);
  const bug2 = issueNamed("BUG-2");
  ok(r.code === 0 && bug2.length === 1 && gh.items.get(bug2[0].node_id)?.status === "Todo", "the replay puts the same issue on the board without a duplicate", r.out);
}

// ---------- conflicts ----------

{
  const us1 = issueNamed("US-1")[0];
  us1.body = `${us1.body}\n\nEdited on GitHub`;
  writeFileSync(join(dir, "docs", "requirements", "user-stories.md"), STORIES.replace("see it from every side", "see it from every angle"));
  let r = await run(dir, ["push"]);
  ok(r.code === 2 && /edited the issue on GitHub/.test(r.out) && us1.body.includes("Edited on GitHub"), "an issue edited on GitHub is not overwritten", r.out);
  r = await run(dir, ["push", "--force"]);
  ok(r.code === 0 && !us1.body.includes("Edited on GitHub") && us1.body.includes("every angle"), "push --force overwrites it", r.out);
}

// ---------- move, comment, task ----------

{
  const us1 = issueNamed("US-1")[0];
  let r = await run(dir, ["move", "US-1", "--state", "in_progress", "--note", "Phase 3 Build started"]);
  ok(r.code === 0 && gh.items.get(us1.node_id).status === "In Progress", "move sets the project Status", r.out);
  ok(gh.comments.some((c) => c.issue === us1.number && c.body === "Phase 3 Build started"), "a move note is an issue comment");
  r = await run(dir, ["move", "US-1", "--state", "done"]);
  ok(gh.items.get(us1.node_id).status === "Done" && us1.state === "closed" && us1.state_reason === "completed", "done closes the issue as completed", JSON.stringify(us1));
  r = await run(dir, ["move", "US-1", "--state", "in_review"]);
  ok(gh.items.get(us1.node_id).status === "In Review" && us1.state === "open", "moving out of done reopens the issue", JSON.stringify(us1));
  r = await run(dir, ["comment", "US-1", "--text", "Approve A1"]);
  ok(r.code === 1 && /reads like a gate decision/.test(r.out), "a note that reads like a decision is refused", r.out);
  r = await run(dir, ["task", "--stories", "US-1", "--agent", "scene-developer"]);
  const task = issueNamed("US-1/scene-developer")[0];
  ok(r.code === 0 && task && task.body.includes(`Part of #${us1.number}`), "an agent task is an issue that names its parent", task?.body);
  ok(gh.subIssues.some((s) => s.parent === us1.number && s.child === task.id), "the task is a sub-issue, linked by its database id", JSON.stringify(gh.subIssues));
  gh.calls = [];
  r = await run(dir, ["task", "--stories", "US-1", "--agent", "scene-developer"]);
  ok(!gh.calls.some((c) => /sub_issues/.test(c.label)) && issueNamed("US-1/scene-developer").length === 1, "a repeated task neither duplicates nor relinks", gh.calls.map((c) => c.label).join("\n"));
  // Someone renamed a Status option: the cached option id is stale and is fetched again.
  gh.options[1] = { id: "opt-progress-2", name: "In Progress" };
  r = await run(dir, ["move", "US-2", "--state", "in_progress"]);
  const us2 = issueNamed("US-2").find((i) => i.user.login === "owner");
  ok(r.code === 0 && gh.items.get(us2.node_id).status === "In Progress", "a stale option id is refetched once", r.out);
}

// ---------- sprints and releases ----------

{
  let r = await run(dir, ["sprint", "start", "--number", "1", "--goal", "Rotate", "--start", "2026-12-01", "--end", "2026-12-12", "--capacity", "8", "--cards", "US-1,BUG-1"]);
  const us1 = issueNamed("US-1")[0];
  ok(r.code === 0 && us1.labels.some((l) => l.name === "sprint-1"), "sprint start labels the cards", r.out);
  r = await run(dir, ["sprint", "drop", "--cards", "BUG-1"]);
  ok(r.code === 0 && !issueNamed("BUG-1")[0].labels.some((l) => l.name === "sprint-1"), "sprint drop removes the label", r.out);
  r = await run(dir, ["sprint", "drop", "--cards", "BUG-1"]);
  ok(r.code === 0, "removing a label that is already gone is not an error", r.out);
  r = await run(dir, ["release", "start", "--version", "1.0.0", "--cards", "US-1"]);
  const rel = issueNamed("REL-1.0.0")[0];
  ok(r.code === 0 && rel && us1.labels.some((l) => l.name === "release-1.0.0"), "release start creates the release issue and labels its cards", r.out);
  r = await run(dir, ["release", "ship", "--version", "1.0.0", "--date", "2026-12-12"]);
  ok(r.code === 0 && rel.state === "closed" && gh.items.get(rel.node_id).status === "Done", "release ship closes the release issue", JSON.stringify(rel));
}

// ---------- approvals on GitHub cards ----------

{
  let r = await run(dir, ["gate", "request", "--gate", "A1", "--text", "Scope"]);
  ok(r.code === 1 && /chat only/.test(r.out), "with card approvals off, approvals stay in chat", r.out);
  r = await run(dir, ["config", "--card-approvals", "on"]);
  ok(r.code === 0 && /Card approvals: on/.test(r.out) && !/public/.test(r.out), "card approvals can be turned on for GitHub", r.out);

  // Approvers: a person with write access, never the tracker's own login, a reader or a bot.
  r = await run(dir, ["approvers", "add", "owner"]);
  ok(r.code === 1 && /login the tracker posts as/.test(r.out), "the tracker's own login cannot be an approver", r.out);
  r = await run(dir, ["approvers", "add", "reader"]);
  ok(r.code === 1 && /has read access/.test(r.out), "a reader cannot be an approver", r.out);
  r = await run(dir, ["approvers", "add", "deploy-bot"]);
  ok(r.code === 1 && /is a Bot/.test(r.out), "a bot cannot be an approver", r.out);
  r = await run(dir, ["approvers", "add", "alex"]);
  await run(dir, ["approvers", "add", "sam"]);
  ok(/approvers: alex, sam/.test((await run(dir, ["config"])).out) && config(dir).approvers.every((a) => a.provider === "github"), "approvers with write or maintain access are added, tagged with the provider", JSON.stringify(config(dir).approvers));

  const it1 = issueNamed("IT-1")[0];
  const say = (user, body, extra = {}) => gh.comments.push({ id: gh.nextCommentId++, body, created_at: new Date(Date.now() + 1000).toISOString(), issue: it1.number, user: { id: gh.users[user].id, login: user, type: gh.users[user].type }, ...extra });
  const request = async () => {
    const res = await run(dir, ["gate", "request", "--gate", "A1", "--text", "Scope: US-1 and US-2"]);
    ok(res.code === 0, "gate request posts the request", res.out);
  };
  const status = () => run(dir, ["gate", "status", "--gate", "A1"]);

  await request();
  const posted = gh.comments.filter((c) => c.issue === it1.number).at(-1);
  ok(/@alex, @sam/.test(posted.body) && /Approve A1/.test(posted.body), "the request names the approvers and the exact words", posted.body);
  r = await status();
  ok(r.code === 5 && /pending/.test(r.out), "no answer is pending", r.out);
  say("owner", "Approve A1");
  say("stranger", "Approve A1");
  say("alex", "> Approve A1");
  r = await status();
  ok(r.code === 5, "the owner, non-approvers and quoted lines never count", r.out);
  say("alex", "**Approve** A1");
  r = await status();
  ok(r.code === 0 && /Approval A1: approved/.test(r.out) && /By: alex on GitHub/.test(r.out), "an approver's plain approval counts", r.out);

  await request();
  say("alex", "Reject A1: too big", { edited: true });
  say("sam", "Approve A1");
  r = await status();
  ok(r.code === 2 && /a comment by alex was edited/.test(r.out), "an edited decision stops for the user instead of being skipped", r.out);

  await request();
  say("alex", "Reject A1: too big", { minimized: true });
  say("sam", "Approve A1");
  r = await status();
  ok(r.code === 2 && /minimised/.test(r.out), "a minimised decision stops for the user", r.out);

  await request();
  gh.deletions = [new Date(Date.now() + 5000).toISOString()];
  say("sam", "Approve A1");
  r = await status();
  ok(r.code === 2 && /was deleted after the request/.test(r.out), "a comment deleted after the request stops for the user", r.out);
  gh.deletions = [];

  await request();
  gh.issueRepo = "elsewhere/repo";
  say("sam", "Approve A1");
  r = await status();
  ok(r.code === 2 && /has moved to elsewhere\/repo/.test(r.out), "a transferred issue stops for the user", r.out);
  gh.issueRepo = null;

  await request();
  say("alex", "Approve A1", { viaApp: true });
  r = await status();
  ok(r.code === 2 && /posted by an app/.test(r.out), "a decision posted through an app stops for the user", r.out);

  await request();
  gh.roles.sam = "read";
  say("sam", "Reject A1: not ready");
  say("alex", "Approve A1");
  r = await status();
  ok(r.code === 2 && /sam answered \(rejected\) but no longer has write access/.test(r.out), "a rejection from an approver who lost access is not skipped", r.out);
  gh.roles.sam = "maintain";

  // The reviewer's exploit: the tracker's admin login edits a rejection into ordinary text.
  await request();
  say("sam", "looks fine", { edited: true });
  say("alex", "Approve A1");
  r = await status();
  ok(r.code === 2 && /a comment by sam was edited/.test(r.out), "a rejection edited into ordinary text still stops for the user", r.out);

  await request();
  gh.comments.filter((x) => x.issue === it1.number).at(-1).edited = true; // the request itself
  say("alex", "Approve A1");
  r = await status();
  ok(r.code === 2 && /the request itself was changed/.test(r.out), "an edited request stops for the user", r.out);

  await request();
  gh.users.alex = { id: 77, login: "alex", type: "User" }; // the old login now belongs to someone else
  say("alex", "Approve A1");
  gh.comments.at(-1).user.id = 2; // the comment was made by the original account
  r = await status();
  ok(r.code === 2 && /no longer has write access/.test(r.out), "a login that now resolves to another account does not count", r.out);
  gh.users.alex = { id: 2, login: "alex", type: "User" };

  await request();
  say("alex", "Approve A1");
  say("sam", "Reject A1: not yet");
  r = await status();
  ok(r.code === 2 && /Conflicting/.test(r.out), "conflicting answers go to the user", r.out);

  // A ClickUp approver whose id matches a GitHub user does not count on GitHub.
  const c = config(dir);
  writeFileSync(join(dir, "docs", "tracker", "config.json"), JSON.stringify({ ...c, approvers: [...c.approvers.filter((a) => a.username !== "sam"), { id: "3", username: "sam-in-clickup" }] }));
  await request();
  say("sam", "Approve A1");
  r = await status();
  ok(r.code === 5, "an approver from another provider never counts", r.out);
  writeFileSync(join(dir, "docs", "tracker", "config.json"), JSON.stringify(c));

  // A thread too long to read in full is not judged on part of it.
  await request();
  for (let i = 0; i < 5000; i += 1) say("stranger", "chatter");
  r = await status();
  ok(r.code === 2 && /more comments than the tracker reads/.test(r.out), "a thread too long to read stops for the user", r.out.slice(0, 200));
  gh.comments = gh.comments.filter((x) => x.body !== "chatter");
  // ClickUp's approvers remove stays within ClickUp.
  const withBoth = config(dir);
  writeFileSync(join(dir, "docs", "tracker", "config.json"), JSON.stringify({ ...withBoth, provider: "clickup", listId: "1", approvers: [...withBoth.approvers, { id: "3", username: "x", provider: "clickup" }] }));
  // approvers remove on ClickUp needs no network, so it runs here without a ClickUp mock.
  await run(dir, ["approvers", "remove", "3"]);
  const after = config(dir).approvers;
  ok(after.some((a) => a.provider === "github" && a.id === "3") && !after.some((a) => a.provider === "clickup"), "removing a ClickUp approver leaves a GitHub approver with the same id", JSON.stringify(after));
  writeFileSync(join(dir, "docs", "tracker", "config.json"), JSON.stringify(withBoth));
  await run(dir, ["config", "--card-approvals", "off"]);
}

// ---------- failures ----------

{
  // A deleted issue is forgotten and created again, but only when the repository is still visible.
  const bug1 = issueNamed("BUG-1")[0];
  gh.issues.delete(bug1.number);
  writeFileSync(join(dir, "docs", "qa-report.md"), `${QA.replace("Drag stops after one second", "Drag stops after one second on Safari")}\n### BUG-2: Panel flickers\n- Severity: minor\n`);
  let r = await run(dir, ["push"]);
  ok(r.code === 2 && !state(dir).cards["BUG-1"].remoteId, "a deleted issue is forgotten", r.out);
  r = await run(dir, ["push"]);
  ok(issueNamed("BUG-1").length === 1 && state(dir).cards["BUG-1"].remoteId, "the next push creates it again", r.out);

  const bug1b = issueNamed("BUG-1")[0];
  writeFileSync(join(dir, "docs", "qa-report.md"), `${QA}\n### BUG-2: Panel flickers\n- Severity: minor\n`);
  gh.fail.push({ match: new RegExp(`GET repos/${REPO}/issues/${bug1b.number}$`), status: 404, times: 1 }, { match: new RegExp(`GET repos/${REPO}$`), status: 404, times: 1 });
  r = await run(dir, ["push"]);
  ok(r.code === 3 || r.code === 2, "a repository that has become invisible stops the push", r.out);
  ok(state(dir).cards["BUG-1"].remoteId === String(bug1b.number), "and the card is not forgotten, so nothing is recreated", JSON.stringify(state(dir).cards["BUG-1"]));
  gh.fail = [];
  await run(dir, ["push"]);

  gh.fail.push({ match: /POST .*comments/, status: 403, headers: { "X-RateLimit-Remaining": "0" }, times: 1 });
  r = await run(dir, ["comment", "US-1", "--text", "Rate limited note"]);
  ok(r.code === 3 && /rate limit/.test(r.out), "a rate limit queues the operation", r.out);
  r = await run(dir, ["board"]);
  ok(gh.comments.filter((c) => c.body === "Rate limited note").length === 0, "a read-only command does not replay the queue");
  r = await run(dir, ["comment", "US-1", "--text", "Second note"]);
  ok(gh.comments.filter((c) => c.body === "Rate limited note").length === 1 && gh.comments.some((c) => c.body === "Second note"), "the next command replays it once, in order", r.out);

  gh.fail.push({ match: /addProjectV2ItemById|updateProjectV2ItemFieldValue/, graphqlType: "INSUFFICIENT_SCOPES", times: 1 });
  r = await run(dir, ["move", "BUG-2", "--state", "in_progress"]);
  ok(r.code === 2 && /gh auth refresh -s project/.test(r.out), "a missing project scope asks the user to refresh gh's login", r.out);
  gh.fail = [];
  await run(dir, ["board"]);

  gh.me = OTHER;
  gh.calls = [];
  r = await run(dir, ["comment", "US-1", "--text", "Posted as someone else?"]);
  ok(r.code === 2 && /signed in as stranger/.test(r.out) && !gh.comments.some((c) => c.body === "Posted as someone else?") && writes() === 0, "a switched gh account is refused before anything is written", r.out);
  gh.me = OWNER;
  r = await run(dir, ["check"]);
  ok(r.code === 0, "check passes again once the account is switched back", r.out);
}

// ---------- review regressions ----------

{
  // Start with an empty queue: earlier failures left operations queued.
  await run(dir, ["push"]);
  ok(state(dir).pending.length === 0, "the queue is empty before the regression checks", JSON.stringify(state(dir).pending));
  // A Status write that fails after the card is on the board is retried by the next sync.
  writeFileSync(join(dir, "docs", "qa-report.md"), `${QA}\n### BUG-2: Panel flickers\n- Severity: minor\n\n### BUG-3: Shadow acne\n- Severity: minor\n`);
  gh.fail.push({ match: /updateProjectV2ItemFieldValue/, network: true, times: 1 });
  let r = await run(dir, ["push"]);
  const bug3 = issueNamed("BUG-3")[0];
  ok(r.code === 3 && gh.items.get(bug3.node_id) && gh.items.get(bug3.node_id).status === null, "a failed Status write leaves the card on the board without a Status", r.out);
  r = await run(dir, ["push"]);
  ok(r.code === 0 && gh.items.get(bug3.node_id).status === "Todo" && issueNamed("BUG-3").length === 1, "the next sync sets the Status, without a duplicate", r.out);

  // A new card that starts in done is closed, even if the close fails the first time.
  writeFileSync(join(dir, "docs", "requirements", "backlog.md"), "# Backlog\n\n| ID | Type | Summary | Source | Priority | Status | Links |\n|---|---|---|---|---|---|---|\n| CR-7 | Feature | Old work | User | Could | Done (iteration 1) | |\n");
  gh.fail.push({ match: /PATCH repos\/acme\/viewer\/issues\/\d+$/, network: true, times: 1 });
  r = await run(dir, ["push"]);
  r = await run(dir, ["push"]);
  const cr7 = issueNamed("CR-7")[0];
  ok(cr7?.state === "closed" && gh.items.get(cr7.node_id).status === "Done", "a card created in done ends up closed, after a failed close", JSON.stringify(cr7));

  // release ship checks the account before writing anything.
  await run(dir, ["release", "start", "--version", "1.1.0", "--cards", "US-2"]);
  gh.me = OTHER;
  gh.calls = [];
  r = await run(dir, ["release", "ship", "--version", "1.1.0"]);
  ok(writes() === 0 && /signed in as stranger/.test(r.out), "release ship refuses a switched account before any write", gh.calls.map((c) => c.label).join("\n"));
  gh.me = OWNER;
  await run(dir, ["board"]);

  // A sub-issue refusal other than "already has a parent" is reported, not taken as linked.
  const fresh = makeProject();
  await run(fresh, ["init", "--provider", "github", "--repo", REPO, "--project-number", "3"]);
  await run(fresh, ["push"]);
  gh.fail.push({ match: /sub_issues/, status: 422, message: "Sub-issue limit reached", times: 1 });
  r = await run(fresh, ["task", "--stories", "US-1", "--agent", "technical-artist"]);
  const freshState = state(fresh);
  ok(r.code === 2 && !freshState.cards["US-1/technical-artist"]?.subIssueOf, "a sub-issue refusal for another reason is reported and retried later", r.out);
}

// An init that stops early still records whose login the tracker writes as.
{
  const early = makeProject();
  gh.scopes = "repo";
  let r = await run(early, ["init", "--provider", "github", "--repo", REPO, "--project-number", "3"]);
  ok(r.code === 2 && /lacks the project scope/.test(r.out) && config(early).ownerId === "1", "an init stopped by a missing scope still records the owner", r.out);
  gh.scopes = "repo, project";
  gh.me = OTHER;
  gh.calls = [];
  r = await run(early, ["push"]);
  ok(writes() === 0 && /signed in as stranger/.test(r.out), "pushing as another account after an early stop writes nothing", gh.calls.map((c) => c.label).join("\n"));
  gh.me = OWNER;
  const none = makeProject();
  mkdirSync(join(none, "docs", "tracker"), { recursive: true });
  writeFileSync(join(none, "docs", "tracker", "config.json"), JSON.stringify({ version: 1, provider: "github", repo: REPO, project: "3", projectOwner: "acme", content: "full", statusMap: {} }));
  gh.calls = [];
  r = await run(none, ["push"]);
  ok(writes() === 0 && /no recorded GitHub login/.test(r.out), "a config with no recorded owner refuses to write", r.out);
}

// The repository name in the config may differ in case from GitHub's.
{
  const c = config(dir);
  writeFileSync(join(dir, "docs", "tracker", "config.json"), JSON.stringify({ ...c, repo: "Acme/Viewer" }));
  const r = await run(dir, ["board", "--remote"]);
  ok(!/is not on the project/.test(r.out), "board --remote matches the repository name without regard to case", r.out);
  writeFileSync(join(dir, "docs", "tracker", "config.json"), JSON.stringify(c));
}

// ---------- drift ----------

{
  await run(dir, ["push"]);
  const us1 = issueNamed("US-1")[0];
  gh.items.get(us1.node_id).status = "Done";
  addIssue({ title: "[US-9] Made by hand" });
  const r = await run(dir, ["board", "--remote"]);
  ok(/US-1: the project shows "Done", the lifecycle expects "In Review"/.test(r.out), "board --remote reports a Status changed on GitHub", r.out);
  ok(/US-9: #\d+ is on GitHub but not in docs\/tracker\/remote.json/.test(r.out), "and an issue made by hand", r.out);
}

// ---------- public repositories ----------

{
  const pub = makeProject();
  gh.private = false;
  const r = await run(pub, ["init", "--provider", "github", "--repo", REPO, "--project-number", "3"]);
  ok(/public: every card, comment and note is visible/.test(r.out), "check warns that a public repository shows every card", r.out);
  gh.private = true;
}

if (failures) {
  console.error(`\n${failures} GitHub check(s) failed, ${passes} passed.`);
  process.exit(1);
}
console.log(`All ${passes} GitHub checks passed.`);
