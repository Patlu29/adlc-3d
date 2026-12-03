// The metrics dashboard: one static HTML page built from the same records as docs/metrics/report.md.
// No script runs in it and it loads nothing (its content security policy forbids both), so it can be
// opened from disk or shared as a file. It shows card IDs, never card titles or text, so it carries
// no story content. Every figure shows how many items it rests on.

import { MIN_RELEASES_FOR_RATES, agentTelemetry, approvals, autonomyEvidence, dora, flow, localDate } from "./metrics.mjs";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (v, unit = "") => (v == null || Number.isNaN(v) ? "n/a" : `${Math.round(v * 10) / 10}${unit}`);
const thousands = (n) => (n >= 1_000_000 ? `${Math.round(n / 100_000) / 10}M` : n >= 10_000 ? `${Math.round(n / 1000)}k` : String(n));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function tile(label, value, note) {
  return `<div class="tile"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="note">${esc(note)}</div></div>`;
}

// Horizontal bars: one row per label, scaled to the largest value. Labels and values are text, so
// the chart reads the same with colours off.
function bars(rows, { unit = "", empty = "No data yet." } = {}) {
  if (!rows.length) return `<p class="empty">${esc(empty)}</p>`;
  const max = Math.max(...rows.map((r) => r.value), 1);
  const rowH = 26;
  // Sized for a half-width column, so the text stays readable when the chart is scaled down.
  const labelW = 132;
  const width = 400;
  const barW = width - labelW - 86;
  const items = rows
    .map((r, i) => {
      const y = i * rowH;
      const w = Math.max(1, (r.value / max) * barW);
      return `<g transform="translate(0,${y})"><text x="${labelW - 8}" y="17" class="axis" text-anchor="end">${esc(r.label)}</text><rect x="${labelW}" y="5" width="${w.toFixed(1)}" height="16" rx="3" class="${r.tone || "bar"}"/><text x="${(labelW + w + 6).toFixed(1)}" y="17" class="val">${esc(r.text ?? `${num(r.value)}${unit}`)}</text></g>`;
    })
    .join("");
  return `<svg viewBox="0 0 ${width} ${rows.length * rowH}" role="img" aria-label="Bar chart" class="chart">${items}</svg>`;
}

// Cycle time of each finished card against the day it finished, with the median as a line.
function dots(rows, median) {
  const points = rows.filter((r) => r.cycleDays != null && r.finishedAt);
  if (points.length < 2) return `<p class="empty">${points.length ? "One finished card so far: a chart needs more." : "No finished cards with a start date yet."}</p>`;
  const width = 900;
  const height = 260;
  const pad = { l: 40, r: 12, t: 10, b: 28 };
  const xs = points.map((p) => p.finishedAt);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...points.map((p) => p.cycleDays), 1);
  const x = (t) => pad.l + (maxX === minX ? 0.5 : (t - minX) / (maxX - minX)) * (width - pad.l - pad.r);
  const y = (d) => height - pad.b - (d / maxY) * (height - pad.t - pad.b);
  const circles = points.map((p) => `<circle cx="${x(p.finishedAt).toFixed(1)}" cy="${y(p.cycleDays).toFixed(1)}" r="4" class="dot"><title>${esc(p.id)}: ${num(p.cycleDays, " days")}</title></circle>`).join("");
  const med = median != null ? `<line x1="${pad.l}" x2="${width - pad.r}" y1="${y(median).toFixed(1)}" y2="${y(median).toFixed(1)}" class="median"/><text x="${width - pad.r}" y="${(y(median) - 4).toFixed(1)}" text-anchor="end" class="axis">median ${num(median)} days</text>` : "";
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Cycle time of each finished card" class="chart">
<line x1="${pad.l}" x2="${pad.l}" y1="${pad.t}" y2="${height - pad.b}" class="grid"/><line x1="${pad.l}" x2="${width - pad.r}" y1="${height - pad.b}" y2="${height - pad.b}" class="grid"/>
<text x="${pad.l - 6}" y="${pad.t + 8}" text-anchor="end" class="axis">${num(maxY)}d</text><text x="${pad.l - 6}" y="${height - pad.b}" text-anchor="end" class="axis">0</text>
<text x="${pad.l}" y="${height - 8}" class="axis">${esc(localDate(minX))}</text><text x="${width - pad.r}" y="${height - 8}" text-anchor="end" class="axis">${esc(localDate(maxX))}</text>
${med}${circles}</svg>`;
}

function table(headers, rows) {
  if (!rows.length) return `<p class="empty">No data yet.</p>`;
  return `<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

// Kept small, so the page stays light. It names the day it was generated, so it changes daily.
const MAX_CARDS = 200;
const MAX_SPRINTS = 26;

export function renderDashboard({ today, project = "", cards, sprints, releases, incidents, statusText, runs, tracker }) {
  const f = flow(cards);
  f.rows = (f.rows || []).sort((a, b) => a.finishedAt - b.finishedAt).slice(-MAX_CARDS);
  const d = dora({ releases, cards, incidents });
  const gates = approvals(statusText);
  const t = agentTelemetry(runs);
  const auto = autonomyEvidence({ statusText, releases, incidents, today });
  const decided = Object.values(gates).reduce((a, g) => a + g.decided, 0);
  const firstTime = Object.values(gates).reduce((a, g) => a + g.firstTime, 0);
  const totalTokens = Object.values(t.agents).reduce((a, x) => a + x.tokens, 0);

  const tiles = [
    tile("Releases shipped", d.shipped.length, d.ratesShown ? `${num(d.perThirtyDays)} per 30 days` : `rates from ${MIN_RELEASES_FOR_RATES} releases`),
    tile("Cycle time", f.cycle.n ? `${num(f.cycle.median)} days` : "n/a", f.cycle.n ? `median of ${f.cycle.n} cards; 85th percentile ${num(f.cycle.p85)}` : tracker ? "no finished cards yet" : "needs a tracker"),
    tile("Change failure", d.ratesShown ? `${d.changeFailureRate}%` : `${d.failedReleases.length} of ${d.shipped.length}`, "releases that caused an incident"),
    tile("Time to restore", d.restore.n ? `${num(d.restore.median)} h` : "n/a", d.restore.n ? `median of ${plural(d.restore.n, "incident")}` : "no incident with both times"),
    tile("Approved first time", decided ? `${firstTime} of ${decided}` : "n/a", "gate decisions"),
    tile("Agent tokens", thousands(totalTokens), `${Object.values(t.agents).reduce((a, x) => a + x.runs, 0)} runs; tokens, not money`),
  ].join("");

  const closedSprints = Object.values(sprints || {}).filter((s) => s.closed).sort((a, b) => a.number - b.number).slice(-MAX_SPRINTS);
  const sprintRows = closedSprints.flatMap((s) => {
    const committed = Object.values(s.committed).reduce((a, c) => a + c, 0);
    return [
      { label: `Sprint ${s.number} committed`, value: committed, text: `${committed} pts`, tone: "bar muted" },
      { label: `Sprint ${s.number} completed`, value: s.closed.completed, text: `${s.closed.completed} pts` },
    ];
  });
  const iterationRows = Object.entries(t.byIteration).map(([it, i]) => ({ label: it === "unknown" ? "No iteration" : `Iteration ${it}`, value: i.tokens, text: thousands(i.tokens) }));
  const agentRows = Object.entries(t.agents)
    .sort((a, b) => b[1].tokens - a[1].tokens)
    .map(([agent, a]) => ({ label: agent, value: a.tokens, text: `${thousands(a.tokens)}${a.tokensUnknown ? ` (+${a.tokensUnknown} unknown)` : ""}` }));
  const gateRows = Object.entries(gates).map(([gate, g]) => [gate, g.decided, g.firstTime, g.withChanges, g.rejected]);
  const releaseRows = d.shipped.slice(-10).map((r) => {
    const ship = d.toShip.find((x) => x.version === r.version);
    return [r.version, r.date, ship?.n ? `${num(ship.median)} days (n=${ship.n})` : "no card history", d.failedReleases.includes(r.version) ? "caused an incident" : ""];
  });
  const autonomyRows = auto.types.map((x) => [x.type, x.current, `${x.clean} of ${x.window.length}${x.needed ? ` (needs ${x.needed})` : ""}`, x.problems, x.suggestion]);
  const found = Object.entries(d.detectedBy || {}).map(([k, v]) => [k, v]);

  return `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Delivery dashboard</title>
<style>
:root { --bg: #ffffff; --fg: #1c1f23; --muted: #5d6670; --line: #d9dde2; --bar: #2f6fdb; --bar-muted: #b7c6e4; --dot: #2f6fdb; --panel: #f6f8fa; }
@media (prefers-color-scheme: dark) { :root { --bg: #111418; --fg: #e8eaed; --muted: #9aa3ad; --line: #2c333b; --bar: #6ea2ff; --bar-muted: #34496e; --dot: #6ea2ff; --panel: #181c21; } }
* { box-sizing: border-box; }
body { margin: 0; padding: 24px 16px 48px; background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 1040px; margin: 0 auto; }
h1 { font-size: 24px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 32px 0 8px; }
.sub, .note, .empty, .source { color: var(--muted); } .sub { margin: 0 0 20px; } .source { font-size: 13px; margin: 4px 0 0; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
.tile { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
.label { font-size: 13px; color: var(--muted); } .value { font-size: 22px; font-weight: 600; margin: 2px 0; } .note { font-size: 12px; }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 24px; }
.chart { width: 100%; height: auto; display: block; } .bar { fill: var(--bar); } .bar.muted { fill: var(--bar-muted); }
.axis, .val { font-size: 12px; fill: var(--muted); } .val { fill: var(--fg); } .grid { stroke: var(--line); } .dot { fill: var(--dot); opacity: 0.8; } .median { stroke: var(--muted); stroke-dasharray: 4 4; }
table { border-collapse: collapse; width: 100%; font-size: 14px; } th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); vertical-align: top; } th { color: var(--muted); font-weight: 600; }
.scroll { overflow-x: auto; }
</style>
</head>
<body>
<main>
<h1>Delivery dashboard</h1>
<p class="sub">${esc(project ? `${project}, ` : "")}generated ${esc(today)} by the adlc-3d tracker from the project's own records. Figures show how many items they rest on; below ${MIN_RELEASES_FOR_RATES} releases, counts are shown instead of rates.</p>
<div class="tiles">${tiles}</div>

<h2>Cycle time of each finished card (n=${f.rows.filter((r) => r.cycleDays != null).length})</h2>
${dots(f.rows || [], f.cycle.median)}
<p class="source">From the card state history (first in progress to first ready for release or done). Hover a dot for the card.</p>

<div class="grid2">
<section><h2>Sprints (n=${closedSprints.length})</h2>${bars(sprintRows, { empty: "No closed sprint yet." })}</section>
<section><h2>How incidents were found (n=${(incidents || []).length})</h2>${table(["Found by", "Incidents"], found)}</section>
</div>

<h2>Releases (n=${d.shipped.length})</h2>
<div class="scroll">${table(["Version", "Shipped", "Cycle time to ship", ""], releaseRows)}</div>

<h2>Gate decisions (n=${decided})</h2>
<div class="scroll">${table(["Gate", "Decisions", "Approved first time", "With changes", "Rejections"], gateRows)}</div>

<div class="grid2">
<section><h2>Agent tokens per iteration (n=${Object.values(t.agents).reduce((a, x) => a + x.runs, 0)} runs)</h2>${bars(iterationRows, { empty: "No agent runs logged yet." })}</section>
<section><h2>Agent tokens per agent (n=${Object.keys(t.agents).length} agents)</h2>${bars(agentRows, { empty: "No agent runs logged yet." })}</section>
</div>
<p class="source">Tokens as Claude Code reports them for delegated agents; the Tech Lead's own conversation is not included. No money figures.</p>

<h2>Autonomy evidence</h2>
<div class="scroll">${table(["Iteration type", "Mode", "Clean", "Problems", "Suggestion"], autonomyRows)}</div>
<p class="source">A suggestion for the user only; the user sets the Autonomy line.</p>
</main>
</body>
</html>
`;
}
