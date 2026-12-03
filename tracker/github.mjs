// GitHub client for the adlc-3d tracker: cards are issues in one repository, shown on a Projects
// (v2) board. Every call goes through the user's own `gh` command, so the tracker never reads,
// stores or prints a GitHub token. Calls are explicit about what they do; nothing pretends to be
// ClickUp.

import { execFile } from "node:child_process";
import { TrackerError } from "./clickup.mjs";

const TIMEOUT_MS = 30_000;
// GitHub's secondary rate limits punish bursts of content creation, so writes are paced.
const WRITE_GAP_MS = 1_000;
const MAX_PAGES = 50;

// Runs `gh api -i ...` and returns { code, stdout, stderr }. The child gets the user's environment
// without GH_HOST, so a stray variable cannot point the tracker at another GitHub host.
export function runGh(args, input) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env.GH_HOST;
    delete env.GH_ENTERPRISE_TOKEN;
    const child = execFile("gh", ["api", "-i", "--hostname", "github.com", ...args], { env, timeout: TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === "number" ? error.code : -1) : 0, missing: error?.code === "ENOENT", stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

// "HTTP/2.0 201 Created\nHeader: value\n...\n\n{json}" -> { status, headers, body }
export function parseResponse(stdout) {
  const match = /^HTTP\/[\d.]+ (\d{3})[^\n]*\r?\n([\s\S]*?)\r?\n\r?\n([\s\S]*)$/.exec(stdout);
  if (!match) return null;
  const headers = {};
  for (const line of match[2].split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return { status: Number(match[1]), headers, body: match[3] };
}

const isRateLimit = (status, headers, text) =>
  status === 429 || (status === 403 && (headers["x-ratelimit-remaining"] === "0" || headers["retry-after"] != null || /rate limit/i.test(text)));

export function createGitHubClient({ repo, projectOwner, projectNumber, run = runGh, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "")) throw new TrackerError("request", "the GitHub repository must look like owner/name");
  let lastWrite = 0;
  let repoChecked = false;

  async function call(args, input, { write = false, what = "" } = {}) {
    if (write) {
      const wait = lastWrite + WRITE_GAP_MS - now();
      if (wait > 0) await sleep(wait);
    }
    const result = await run(args, input);
    if (write) lastWrite = now();
    if (result.missing) throw new TrackerError("auth", "the gh command is not installed. The user installs GitHub CLI and runs gh auth login");
    // gh exits 4 when it has no login.
    if (result.code === 4 || /gh auth login|not logged in/i.test(result.stderr)) throw new TrackerError("auth", "gh is not signed in. The user runs gh auth login in their own terminal");
    const response = parseResponse(result.stdout);
    if (!response) throw new TrackerError("unavailable", `cannot reach GitHub (${(result.stderr || "no response").split("\n")[0].slice(0, 200)})`);
    const { status, headers, body } = response;
    if (status >= 500) throw new TrackerError("unavailable", `GitHub returned ${status} for ${what}`, status);
    if (isRateLimit(status, headers, body)) throw new TrackerError("unavailable", "GitHub rate limit reached", status);
    if (status === 401) throw new TrackerError("auth", "GitHub refused gh's login (401). The user runs gh auth login", 401);
    if (status === 403) {
      const sso = headers["x-github-sso"] ? " (the organisation needs SAML single sign-on authorised for gh)" : "";
      throw new TrackerError("auth", `GitHub refused ${what} (403)${sso}`, 403);
    }
    if (status === 404 || status === 410) throw new TrackerError("request", `GitHub has no ${what} (${body.slice(0, 120)})`, status);
    if (status >= 400) throw new TrackerError("request", `GitHub rejected ${what}: ${status} ${body.slice(0, 300)}`, status);
    if (!body.trim()) return {};
    try {
      return { json: JSON.parse(body), headers };
    } catch {
      throw new TrackerError("request", `GitHub sent a response that is not JSON for ${what}`);
    }
  }

  const rest = async (method, path, body) =>
    (await call(["-X", method, path, ...(body === undefined ? [] : ["--input", "-"])], body === undefined ? undefined : JSON.stringify(body), { write: method !== "GET", what: `${method} ${path}` })).json ?? {};

  async function graphql(query, variables, { write = false } = {}) {
    const { json } = await call(["graphql", "--input", "-"], JSON.stringify({ query, variables }), { write, what: "a GraphQL request" });
    const errors = json?.errors || [];
    if (errors.length) {
      const types = errors.map((e) => e.type || "").join(",");
      const message = errors.map((e) => e.message).join("; ").slice(0, 300);
      if (/RATE_LIMITED/.test(types)) throw new TrackerError("unavailable", "GitHub rate limit reached");
      if (/INSUFFICIENT_SCOPES/.test(types) || /required scopes/i.test(message))
        throw new TrackerError("auth", "gh's login lacks a scope. The user runs gh auth refresh -s project in their own terminal");
      if (/FORBIDDEN/.test(types)) throw new TrackerError("auth", `GitHub refused it: ${message}`);
      if (/NOT_FOUND/.test(types)) throw new TrackerError("request", `GitHub could not find it: ${message}`, 404);
      throw new TrackerError("request", `GitHub rejected it: ${message}`);
    }
    return json?.data || {};
  }

  // A 404 on an issue can also mean the repository has become invisible to this login (a scope or
  // SSO change). Only call an issue missing when the repository itself is still readable.
  async function confirmRepo() {
    if (repoChecked) return;
    try {
      await rest("GET", `repos/${repo}`);
      repoChecked = true;
    } catch (error) {
      if (error.status === 404) throw new TrackerError("auth", `gh cannot see ${repo}. Check the login, its scopes (repo) and single sign-on`, 404);
      throw error;
    }
  }

  async function issueCall(method, path, body) {
    try {
      return await rest(method, path, body);
    } catch (error) {
      if (error.status === 404 || error.status === 410) await confirmRepo();
      throw error;
    }
  }

  const PROJECT_QUERY = `query($owner: String!, $number: Int!) {
    repositoryOwner(login: $owner) {
      ... on User { projectV2(number: $number) { ...P } }
      ... on Organization { projectV2(number: $number) { ...P } }
    }
  }
  fragment P on ProjectV2 {
    id title url
    fields(first: 50) { nodes {
      ... on ProjectV2SingleSelectField { id name dataType options { id name } }
      ... on ProjectV2Field { id name dataType }
    } }
    workflows(first: 20) { nodes { name enabled } }
  }`;

  return {
    repo,
    async whoami() {
      const { json, headers } = await call(["-X", "GET", "user"], undefined, { what: "GET user" });
      return { id: String(json.id), login: json.login, scopes: String(headers["x-oauth-scopes"] || "").split(",").map((s) => s.trim()).filter(Boolean) };
    },
    getRepo: () => rest("GET", `repos/${repo}`),
    async getProject() {
      const data = await graphql(PROJECT_QUERY, { owner: projectOwner, number: Number(projectNumber) });
      const project = data.repositoryOwner?.projectV2;
      if (!project) throw new TrackerError("request", `no project number ${projectNumber} owned by ${projectOwner}`, 404);
      return project;
    },
    // Issues opened by one login, any state, without pull requests. Paged by hand, since gh's
    // --paginate joins REST pages into one invalid document on older versions.
    async listIssues(creator) {
      const issues = [];
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const batch = await rest("GET", `repos/${repo}/issues?state=all&per_page=100&page=${page}&creator=${encodeURIComponent(creator)}`);
        const list = Array.isArray(batch) ? batch : [];
        issues.push(...list.filter((i) => !i.pull_request));
        if (list.length < 100) break;
      }
      return issues;
    },
    getIssue: (number) => issueCall("GET", `repos/${repo}/issues/${number}`),
    createIssue: (body) => rest("POST", `repos/${repo}/issues`, body),
    updateIssue: (number, body) => issueCall("PATCH", `repos/${repo}/issues/${number}`, body),
    addComment: (number, body) => issueCall("POST", `repos/${repo}/issues/${number}/comments`, { body }),
    async ensureLabel(name) {
      try {
        await rest("POST", `repos/${repo}/labels`, { name, color: "ededed" });
      } catch (error) {
        // Already there is the outcome we want.
        if (!(error instanceof TrackerError && error.status === 422)) throw error;
      }
    },
    addLabels: (number, labels) => issueCall("POST", `repos/${repo}/issues/${number}/labels`, { labels }),
    async removeLabel(number, name) {
      try {
        await rest("DELETE", `repos/${repo}/issues/${number}/labels/${encodeURIComponent(name)}`);
      } catch (error) {
        // The label was not on the issue: removing it again is fine. Any other 404 is a missing
        // issue or repository, checked like every other issue call.
        if (error instanceof TrackerError && error.status === 404 && /label does not exist/i.test(error.message)) return;
        if (error instanceof TrackerError && error.status === 404) await confirmRepo();
        throw error;
      }
    },
    // Returns the project item; adding an issue already on the project returns its existing item.
    async addToProject(projectId, contentId) {
      const data = await graphql(
        "mutation($p: ID!, $c: ID!) { addProjectV2ItemById(input: { projectId: $p, contentId: $c }) { item { id } } }",
        { p: projectId, c: contentId },
        { write: true }
      );
      return data.addProjectV2ItemById?.item?.id || null;
    },
    setSingleSelect: (projectId, itemId, fieldId, optionId) =>
      graphql(
        "mutation($p: ID!, $i: ID!, $f: ID!, $o: String!) { updateProjectV2ItemFieldValue(input: { projectId: $p, itemId: $i, fieldId: $f, value: { singleSelectOptionId: $o } }) { projectV2Item { id } } }",
        { p: projectId, i: itemId, f: fieldId, o: optionId },
        { write: true }
      ),
    setNumber: (projectId, itemId, fieldId, number) =>
      graphql(
        "mutation($p: ID!, $i: ID!, $f: ID!, $n: Float!) { updateProjectV2ItemFieldValue(input: { projectId: $p, itemId: $i, fieldId: $f, value: { number: $n } }) { projectV2Item { id } } }",
        { p: projectId, i: itemId, f: fieldId, n: number },
        { write: true }
      ),
    clearField: (projectId, itemId, fieldId) =>
      graphql(
        "mutation($p: ID!, $i: ID!, $f: ID!) { clearProjectV2ItemFieldValue(input: { projectId: $p, itemId: $i, fieldId: $f }) { projectV2Item { id } } }",
        { p: projectId, i: itemId, f: fieldId },
        { write: true }
      ),
    // sub_issue_id is the child's numeric database id, not its number. GitHub refuses (422) a child
    // that already has a parent; the body already says "Part of #n", so that is not an error.
    async addSubIssue(parentNumber, childDatabaseId) {
      try {
        await issueCall("POST", `repos/${repo}/issues/${parentNumber}/sub_issues`, { sub_issue_id: Number(childDatabaseId) });
        return true;
      } catch (error) {
        // Only "already has a parent" means it is linked; any other refusal is reported.
        if (error instanceof TrackerError && error.status === 422 && /already|parent/i.test(error.message)) return false;
        throw error;
      }
    },
    // ---------- approvals ----------
    // Approvals are the one thing the lifecycle takes from the tracker, so these calls report
    // everything that could make a decision unreliable and leave the judgement to the caller.

    getUser: (login) => rest("GET", `users/${encodeURIComponent(login)}`),
    // A repository role from the permission endpoint. role_name shows maintain and custom roles,
    // which the older "permission" field folds away. No access at all is a 404.
    async permission(login) {
      try {
        const data = await rest("GET", `repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`);
        return { role: String(data.role_name || data.permission || "none"), push: Boolean(data.user?.permissions?.push) };
      } catch (error) {
        if (error instanceof TrackerError && error.status === 404) return { role: "none", push: false };
        throw error;
      }
    },
    // All comments on an issue, oldest first. Comment ids are kept as text: they outgrow 32-bit
    // integers. Throws when there are more pages than it reads, so a decision is never judged on
    // part of the thread.
    async listComments(number) {
      const comments = [];
      for (let page = 1; ; page += 1) {
        const batch = await issueCall("GET", `repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`);
        const list = Array.isArray(batch) ? batch : [];
        // One page past the limit is read only to see whether anything is there.
        if (page > MAX_PAGES) {
          if (list.length) throw new TrackerError("request", `issue #${number} has more comments than the tracker reads (${MAX_PAGES * 100}); decide this gate in chat`);
          return comments;
        }
        for (const c of list)
          comments.push({
            id: String(c.id),
            nodeId: c.node_id,
            userId: c.user ? String(c.user.id) : null,
            login: c.user?.login ?? null,
            userType: c.user?.type ?? null,
            viaApp: c.performed_via_github_app != null,
            body: c.body || "",
            createdAt: c.created_at,
          });
        if (list.length < 100) return comments;
      }
    },
    // Minimised and edited flags for comments, by node id, in batches.
    async commentFlags(nodeIds) {
      const flags = new Map();
      for (let i = 0; i < nodeIds.length; i += 100) {
        const data = await graphql(
          "query($ids: [ID!]!) { nodes(ids: $ids) { ... on IssueComment { id isMinimized lastEditedAt } } }",
          { ids: nodeIds.slice(i, i + 100) }
        );
        for (const n of data.nodes || []) if (n?.id) flags.set(n.id, { minimized: Boolean(n.isMinimized), edited: n.lastEditedAt != null });
      }
      return flags;
    },
    // Where the issue lives now, and comment deletions recorded on it.
    async issueAudit(issueNodeId) {
      const data = await graphql(
        `query($id: ID!) { node(id: $id) { ... on Issue { repository { nameWithOwner }
          timelineItems(itemTypes: [COMMENT_DELETED_EVENT], last: 100) { nodes { ... on CommentDeletedEvent { createdAt } } } } } }`,
        { id: issueNodeId }
      );
      const issue = data.node;
      if (!issue) throw new TrackerError("request", "GitHub could not find the issue for this gate", 404);
      return { repo: issue.repository?.nameWithOwner ?? "", deletions: (issue.timelineItems?.nodes || []).map((n) => n?.createdAt).filter(Boolean) };
    },

    // Every project item with its issue number and Status, for the drift report.
    async listProjectItems(projectId) {
      const items = [];
      let after = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const data = await graphql(
          `query($p: ID!, $after: String) { node(id: $p) { ... on ProjectV2 { items(first: 100, after: $after) {
            pageInfo { hasNextPage endCursor }
            nodes { id content { ... on Issue { number repository { nameWithOwner } } }
              fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } }
          } } } }`,
          { p: projectId, after }
        );
        const block = data.node?.items;
        for (const n of block?.nodes || []) items.push({ itemId: n.id, number: n.content?.number ?? null, repo: n.content?.repository?.nameWithOwner ?? null, status: n.fieldValueByName?.name ?? null });
        if (!block?.pageInfo?.hasNextPage) break;
        after = block.pageInfo.endCursor;
      }
      return items;
    },
  };
}
