// Generates two cards from the GitHub GraphQL API. No dependencies, Node 24.
//   profile/dashboard.svg — stats + streak (left), most used languages (right)
//   profile/activity.svg  — contributions over the last 31 days
//
// Stars + languages: non-fork repos you own, plus every non-fork repo in the
// organizations listed in OWN_ORGS (orgs you own, e.g. per-project splits).
//
// Env:
//   GH_TOKEN     required — PAT (public + private) or GITHUB_TOKEN (public only)
//   GH_USER      required — GitHub login
//   CARD_NAME    optional — name shown in the stats title (default: GH_USER)
//   OUT_DIR      optional — output directory (default: profile)
//   HIDE_LANGS   optional — comma-separated languages to skip, e.g. "HTML,CSS"
//   OWN_ORGS     optional — comma-separated org logins you own, counted like your own repos
//   STATS_SCOPE  optional — "private" | "public", for logging only

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const TOKEN = process.env.GH_TOKEN;
const USER = process.env.GH_USER;
const NAME = process.env.CARD_NAME || USER;
const OUT_DIR = process.env.OUT_DIR ?? "profile";
const SCOPE = process.env.STATS_SCOPE ?? "unknown";
const list = (v) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const OWN_ORGS = list(process.env.OWN_ORGS);
const HIDE_LANGS = new Set(list(process.env.HIDE_LANGS).map((x) => x.toLowerCase()));

if (!TOKEN || !USER) {
  console.error("GH_TOKEN and GH_USER are required");
  process.exit(1);
}

// ---------- theme ----------

// Catppuccin Mocha — full palette
const MOCHA = {
  rosewater: "#f5e0dc",
  flamingo: "#f2cdcd",
  pink: "#f5c2e7",
  mauve: "#cba6f7",
  red: "#f38ba8",
  maroon: "#eba0ac",
  peach: "#fab387",
  yellow: "#f9e2af",
  green: "#a6e3a1",
  teal: "#94e2d5",
  sky: "#89dceb",
  sapphire: "#74c7ec",
  blue: "#89b4fa",
  lavender: "#b4befe",
  text: "#cdd6f4",
  subtext1: "#bac2de",
  subtext0: "#a6adc8",
  overlay2: "#9399b2",
  overlay1: "#7f849c",
  overlay0: "#6c7086",
  surface2: "#585b70",
  surface1: "#45475a",
  surface0: "#313244",
  base: "#1e1e2e",
  mantle: "#181825",
  crust: "#11111b",
};

// semantic roles — tweak here, not in the renderers
const C = {
  bg: MOCHA.base,
  grid: MOCHA.surface0,
  track: MOCHA.surface1,
  divider: MOCHA.surface0,
  title: MOCHA.mauve,
  accent: MOCHA.mauve,
  point: MOCHA.pink,
  marker: MOCHA.pink,
  raccoon: MOCHA.lavender,
  streakNum: MOCHA.peach,
  streakLabel: MOCHA.pink,
  num: MOCHA.text,
  label: MOCHA.subtext0,
  muted: MOCHA.overlay0,
};

// language bar colors, in rank order
const LANG_COLORS = [
  MOCHA.mauve, MOCHA.pink, MOCHA.peach, MOCHA.yellow,
  MOCHA.green, MOCHA.teal, MOCHA.sky, MOCHA.lavender,
];

const FONT = `'Segoe UI', Ubuntu, 'Helvetica Neue', sans-serif`;

// animation timing (seconds) — the delay gives the page time to settle
const ANIM = {
  delay: 1.2,   // before anything starts
  fade: 1.2,    // fade-in duration
  stagger: 0.15, // gap between consecutive items
  ring: 3,      // streak ring
  bar: 2.4,     // language bars
  line: 3.5,    // activity line
};

// raccoon, braille art — each dot is drawn as a pixel; swap in any braille art
const RACCOON = [
  "⠀⠀⠀⠀⠀⠀⠀⣠⠴⠶⢤⡀⠀⠀⠀⠀⠀⠀⠀⢀⠴⠚⠳⡄⠀⠀⠀⠀",
  "⠀⠀⠀⠀⠀⠀⢠⡏⡰⣖⣄⠙⠦⠶⠞⠚⠚⠲⠖⠁⣴⣭⣣⣿⠀⠀⠀⠀",
  "⠀⠀⠀⠀⠀⠀⢸⡇⢯⠞⠋⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠙⠚⡿⠀⠀⠀⠀",
  "⠀⠀⠀⠀⠀⠀⣲⠇⠀⢀⠄⠀⢀⣂⠈⢦⣤⣴⢀⣈⣉⠐⠤⣹⡅⠀⠀⠀",
  "⠀⠀⠀⠀⠀⢀⡞⢀⠔⢁⡴⠊⢉⣉⠁⠞⠀⠘⠋⣠⣄⠙⢦⡑⢷⣄⠀⠀",
  "⠀⠀⠀⠀⠐⡯⠈⠁⡰⠁⠀⠀⢿⢟⠶⠒⣦⣴⡚⢿⠟⠀⠀⢹⡄⢺⠄⠀",
  "⠀⠀⠀⠀⠀⢶⠀⠀⠻⢄⣀⣀⠄⠋⣤⣀⣩⢯⣤⢦⡑⠠⠄⠊⢀⡞⠀⠀",
  "⠀⣀⣤⠤⣄⠀⢑⡦⣀⠀⠀⠀⠀⡼⠁⣶⠀⠘⠀⠰⠎⣧⡀⢴⠏⠀⠀⠀",
  "⣴⠏⠀⡠⡬⢷⣠⠇⠀⠀⠰⢶⠞⠙⣟⣆⣀⠁⠰⠆⣾⡟⠙⡾⢳⡀⠀⠀",
  "⣿⠊⢉⠤⠤⣾⠏⠀⠀⠀⠀⠈⢆⠀⣴⠋⠉⡀⢠⡆⣹⣦⡴⠁⢸⡇⠀⠀",
  "⣿⠊⠉⣀⠤⡏⠀⠀⠲⣤⣄⣤⡤⠞⠉⠓⠶⠶⠶⠚⠁⠉⠲⠶⠚⠳⡄⠀",
  "⢻⡔⠊⢀⡼⡇⠀⠀⠀⠀⠀⠈⠳⡄⠀⠀⠀⠀⠀⠀⠀⠈⢀⠃⠀⠀⣿⠀",
  "⠀⠳⣄⡏⠀⣧⠀⠀⠀⠀⠀⣠⡤⣿⡀⠀⠀⠀⠀⠀⠀⢀⠎⣠⠔⣲⣷⡄",
  "⠀⠀⠈⠙⠛⠶⠷⢤⣀⣠⡎⠀⢲⣵⡷⢤⣤⡤⠤⠴⠞⠳⠾⠤⠤⠬⠿⠃",
  "⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠉⠉⠉⠉⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
];

// ---------- helpers ----------

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const fmtDate = (d) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const fmtNum = (n) => n.toLocaleString("en-US");

const delay = (i = 0) => `animation-delay:${(ANIM.delay + i * ANIM.stagger).toFixed(2)}s`;

function brailleDots(lines) {
  // [dx, dy, bit] for the 8 braille dots
  const map = [[0, 0, 0x01], [0, 1, 0x02], [0, 2, 0x04], [1, 0, 0x08], [1, 1, 0x10], [1, 2, 0x20], [0, 3, 0x40], [1, 3, 0x80]];
  const pts = [];
  lines.forEach((line, row) => {
    [...line].forEach((ch, col) => {
      const o = ch.codePointAt(0) - 0x2800;
      if (o <= 0 || o > 0xff) return;
      for (const [dx, dy, bit] of map) if (o & bit) pts.push([col * 2 + dx, row * 4 + dy]);
    });
  });
  const cols = Math.max(...lines.map((l) => [...l].length)) * 2;
  return { pts, cols, rows: lines.length * 4 };
}

// ---------- data ----------

async function gql(query, variables, { partial = false } = {}) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "profile-cards",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (json.errors) {
    // partial: keep whatever resolved (e.g. an org the token can't see) and warn
    if (!partial || !json.data) throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
    for (const e of json.errors) console.warn(`::warning::${e.message}`);
  }
  return json.data;
}

const PROFILE_QUERY = `
  query($login: String!) {
    user(login: $login) {
      createdAt
      pullRequests { totalCount }
      issues { totalCount }
      repositoriesContributedTo(first: 1, contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, REPOSITORY]) { totalCount }
    }
  }`;

const REPO_PAGE = `
        pageInfo { hasNextPage endCursor }
        nodes {
          stargazerCount
          languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
            edges { size node { name } }
          }
        }`;

const USER_REPOS_QUERY = `
  query($login: String!, $cursor: String) {
    owner: user(login: $login) {
      repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, isFork: false) {${REPO_PAGE}
      }
    }
  }`;

const ORG_REPOS_QUERY = `
  query($login: String!, $cursor: String) {
    owner: organization(login: $login) {
      repositories(first: 100, after: $cursor, isFork: false) {${REPO_PAGE}
      }
    }
  }`;

const YEAR_QUERY = `
  query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions
        contributionCalendar {
          weeks { contributionDays { date contributionCount } }
        }
      }
    }
  }`;

async function fetchProfile() {
  const { user } = await gql(PROFILE_QUERY, { login: USER });
  if (!user) throw new Error(`user ${USER} not found`);
  return user;
}

async function fetchRepos() {
  let stars = 0;
  const langBytes = new Map();
  const counted = [];

  const owners = [
    { login: USER, query: USER_REPOS_QUERY },
    ...OWN_ORGS.map((login) => ({ login, query: ORG_REPOS_QUERY })),
  ];

  for (const { login, query } of owners) {
    let cursor = null;
    let repos = 0;
    do {
      // partial: an org the token can't see is skipped with a warning, not a failed run
      const data = await gql(query, { login, cursor }, { partial: query === ORG_REPOS_QUERY });
      const page = data?.owner?.repositories;
      if (!page) {
        console.warn(`::warning::skipped ${login} (not found or not accessible with this token)`);
        break;
      }
      for (const repo of page.nodes) {
        stars += repo.stargazerCount;
        repos++;
        for (const { size, node } of repo.languages.edges) {
          if (HIDE_LANGS.has(node.name.toLowerCase())) continue;
          langBytes.set(node.name, (langBytes.get(node.name) ?? 0) + size);
        }
      }
      cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (cursor);
    counted.push(`${login} (${repos})`);
  }

  const total = [...langBytes.values()].reduce((a, b) => a + b, 0) || 1;
  const langs = [...langBytes.entries()]
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8)
    .map(([name, bytes]) => ({ name, pct: (bytes / total) * 100 }));

  return { stars, langs, counted };
}

async function fetchYears(createdAt) {
  const now = new Date();
  const days = new Map();
  let commits = 0;

  // contributionsCollection accepts at most a one-year span per request
  let from = new Date(createdAt);
  while (from < now) {
    const next = new Date(from);
    next.setUTCFullYear(next.getUTCFullYear() + 1);
    const to = next < now ? new Date(next.getTime() - 1000) : now;

    const { user } = await gql(YEAR_QUERY, { login: USER, from: from.toISOString(), to: to.toISOString() });
    const cc = user.contributionsCollection;
    commits += cc.totalCommitContributions;
    for (const week of cc.contributionCalendar.weeks) {
      for (const d of week.contributionDays) days.set(d.date, d.contributionCount);
    }
    from = next;
  }

  const sorted = [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  return { days: sorted, commits };
}

function computeStreaks(days) {
  let longest = { len: 0, start: null, end: null };
  let run = { len: 0, start: null };

  for (const d of days) {
    if (d.count > 0) {
      if (run.len === 0) run.start = d.date;
      run.len++;
      if (run.len > longest.len) longest = { len: run.len, start: run.start, end: d.date };
    } else {
      run = { len: 0, start: null };
    }
  }

  // a zero-contribution "today" doesn't break the current streak yet
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;

  const current = { len: 0, start: null, end: null };
  if (i >= 0 && days[i].count > 0) {
    current.end = days[i].date;
    while (i >= 0 && days[i].count > 0) {
      current.len++;
      current.start = days[i].date;
      i--;
    }
  }

  return {
    total: days.reduce((sum, d) => sum + d.count, 0),
    first: days[0]?.date ?? null,
    last: days.at(-1)?.date ?? null,
    longest,
    current,
  };
}

// ---------- shared style ----------

const STYLE = `
    text { font-family: ${FONT}; }
    .fi   { opacity: 0; animation: fi ${ANIM.fade}s ease-out forwards; }
    .grow { transform: scaleX(0); transform-box: fill-box; transform-origin: 0 50%; animation: grow ${ANIM.bar}s cubic-bezier(.2,.7,.2,1) forwards; }
    .ring { stroke-dasharray: 252; stroke-dashoffset: 252; animation: ring ${ANIM.ring}s ease-out forwards; }
    .ln   { stroke-dasharray: 2400; stroke-dashoffset: 2400; animation: draw ${ANIM.line}s ease-out forwards; }
    @keyframes fi   { to { opacity: 1; } }
    @keyframes grow { to { transform: scaleX(1); } }
    @keyframes ring { to { stroke-dashoffset: 0; } }
    @keyframes draw { to { stroke-dashoffset: 0; } }
    .ttl  { fill: ${C.title}; font-size: 18px; font-weight: 600; }
    .sub  { fill: ${C.label}; font-size: 13px; }
    .ax   { fill: ${C.muted}; font-size: 11px; }
    .sl   { fill: ${C.num}; font-size: 14px; font-weight: 600; }
    .sv   { fill: ${C.num}; font-size: 14px; font-weight: 700; }
    .num  { fill: ${C.num}; font-size: 28px; font-weight: 700; }
    .cnum { fill: ${C.streakNum}; font-size: 28px; font-weight: 700; }
    .lbl  { fill: ${C.label}; font-size: 14px; }
    .clbl { fill: ${C.streakLabel}; font-size: 14px; font-weight: 700; }
    .dt   { fill: ${C.muted}; font-size: 12px; }
    .ln-n { fill: ${C.num}; font-size: 13px; font-weight: 600; }
    .ln-p { fill: ${C.label}; font-size: 12px; }`;

// ---------- panels ----------

const PANEL_GAP = 12;
const LEFT_W = 520;
const PANEL_H = 195;

function statsPanel(stats) {
  const rows = [
    ["Total Stars Earned:", stats.stars],
    ["Total Commits:", stats.commits],
    ["Total PRs:", stats.prs],
    ["Total Issues:", stats.issues],
    ["Contributed to (last year):", stats.contributedTo],
  ];

  const rowSvg = rows
    .map(([label, value], i) => {
      const y = 70 + i * 26;
      return `<g class="fi" style="${delay(i)}">
      <circle cx="31" cy="${y - 5}" r="4.5" fill="${C.marker}"/>
      <text x="46" y="${y}" class="sl">${esc(label)}</text>
      <text x="262" y="${y}" class="sv">${fmtNum(value)}</text>
    </g>`;
    })
    .join("\n    ");

  // raccoon, right-aligned and vertically centered
  const { pts, cols, rows: rRows } = brailleDots(RACCOON);
  const dot = 2.5, size = 2;
  const artW = cols * dot, artH = rRows * dot;
  const ox = LEFT_W - 25 - artW;
  const oy = (PANEL_H - artH) / 2;
  const d = pts.map(([x, y]) => `M${(ox + x * dot).toFixed(1)} ${(oy + y * dot).toFixed(1)}h${size}v${size}h-${size}z`).join("");

  return `<g>
    <rect width="${LEFT_W}" height="${PANEL_H}" rx="10" fill="${C.bg}"/>
    <text x="25" y="35" class="ttl fi" style="${delay(0)}">${esc(NAME)}'s GitHub stats</text>
    ${rowSvg}
    <path d="${d}" fill="${C.raccoon}" class="fi" style="${delay(rows.length)}"/>
  </g>`;
}

function streakPanel(s, y0) {
  const W = LEFT_W;
  const cols = [W / 6, W / 2, (5 * W) / 6];
  const range = (a, b) => (a && b ? (a === b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`) : "—");

  return `<g transform="translate(0 ${y0})">
    <rect width="${W}" height="${PANEL_H}" rx="10" fill="${C.bg}"/>
    <line x1="${W / 3}" y1="28" x2="${W / 3}" y2="${PANEL_H - 28}" stroke="${C.divider}"/>
    <line x1="${(2 * W) / 3}" y1="28" x2="${(2 * W) / 3}" y2="${PANEL_H - 28}" stroke="${C.divider}"/>

    <g class="fi" style="${delay(1)}">
      <text x="${cols[0]}" y="84" text-anchor="middle" class="num">${fmtNum(s.total)}</text>
      <text x="${cols[0]}" y="120" text-anchor="middle" class="lbl">Total Contributions</text>
      <text x="${cols[0]}" y="145" text-anchor="middle" class="dt">${esc(range(s.first, s.last))}</text>
    </g>

    <circle cx="${cols[1]}" cy="74" r="40" fill="none" stroke="${C.track}" stroke-width="5"/>
    <circle cx="${cols[1]}" cy="74" r="40" fill="none" stroke="${C.accent}" stroke-width="5" class="ring" style="${delay(0)}" transform="rotate(-90 ${cols[1]} 74)"/>
    <g class="fi" style="${delay(2)}">
      <text x="${cols[1]}" y="84" text-anchor="middle" class="cnum">${s.current.len}</text>
      <text x="${cols[1]}" y="140" text-anchor="middle" class="clbl">Current Streak</text>
      <text x="${cols[1]}" y="162" text-anchor="middle" class="dt">${esc(range(s.current.start, s.current.end))}</text>
    </g>

    <g class="fi" style="${delay(3)}">
      <text x="${cols[2]}" y="84" text-anchor="middle" class="num">${s.longest.len}</text>
      <text x="${cols[2]}" y="120" text-anchor="middle" class="lbl">Longest Streak</text>
      <text x="${cols[2]}" y="145" text-anchor="middle" class="dt">${esc(range(s.longest.start, s.longest.end))}</text>
    </g>
  </g>`;
}

function langsPanel(langs, x0, w, h) {
  const barW = w - 50;
  // spread rows over the full panel height, capped so few languages don't float apart
  const rowH = langs.length > 1 ? Math.min(44, (h - 117) / (langs.length - 1)) : 0;

  const rows = langs
    .map((l, i) => {
      const y = 72 + i * rowH;
      const color = LANG_COLORS[i % LANG_COLORS.length];
      const fill = Math.max(2, (l.pct / 100) * barW);
      return `<g>
      <g class="fi" style="${delay(i)}">
        <circle cx="30" cy="${y - 4}" r="4.5" fill="${color}"/>
        <text x="42" y="${y}" class="ln-n">${esc(l.name)}</text>
        <text x="${w - 25}" y="${y}" text-anchor="end" class="ln-p">${l.pct.toFixed(2)}%</text>
      </g>
      <rect x="25" y="${y + 9}" width="${barW}" height="6" rx="3" fill="${C.track}"/>
      <rect x="25" y="${y + 9}" width="${fill.toFixed(1)}" height="6" rx="3" fill="${color}" class="grow" style="${delay(i)}"/>
    </g>`;
    })
    .join("\n    ");

  const empty = langs.length
    ? ""
    : `<text x="25" y="72" class="ln-p">no language data</text>`;

  return `<g transform="translate(${x0} 0)">
    <rect width="${w}" height="${h}" rx="10" fill="${C.bg}"/>
    <text x="25" y="35" class="ttl fi" style="${delay(0)}">Most Used Languages</text>
    ${rows}${empty}
  </g>`;
}

function renderDashboard(stats, streaks, langs) {
  const W = 820;
  const H = PANEL_H * 2 + PANEL_GAP;
  const rightX = LEFT_W + PANEL_GAP;
  const rightW = W - rightX;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(NAME)} GitHub stats, streak and languages">
  <style>${STYLE}
  </style>
  ${statsPanel(stats)}
  ${streakPanel(streaks, PANEL_H + PANEL_GAP)}
  ${langsPanel(langs, rightX, rightW, H)}
</svg>
`;
}

// ---------- activity graph ----------

function renderActivity(days) {
  const W = 820, H = 300;
  const pl = 52, pr = 24, pt = 56, pb = 44;
  const cw = W - pl - pr, ch = H - pt - pb;

  const recent = days.slice(-31);
  const n = recent.length;
  const max = Math.max(1, ...recent.map((d) => d.count));
  const ticks = 4;
  const step = Math.max(1, Math.ceil(max / ticks));
  const yMax = step * ticks;

  const x = (i) => pl + (n === 1 ? cw / 2 : (i * cw) / (n - 1));
  const y = (v) => pt + ch * (1 - v / yMax);

  const pts = recent.map((d, i) => [x(i), y(d.count)]);
  const line = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const area = `${line} L${x(n - 1).toFixed(1)},${pt + ch} L${x(0).toFixed(1)},${pt + ch} Z`;

  const grid = Array.from({ length: ticks + 1 }, (_, k) => {
    const v = step * k;
    const gy = y(v).toFixed(1);
    return `<line x1="${pl}" y1="${gy}" x2="${W - pr}" y2="${gy}" stroke="${C.grid}" stroke-width="1"/>
    <text x="${pl - 10}" y="${gy}" dy="4" text-anchor="end" class="ax">${v}</text>`;
  }).join("\n    ");

  const xLabels = recent
    .map((d, i) =>
      i % 2 === 0
        ? `<text x="${x(i).toFixed(1)}" y="${pt + ch + 20}" text-anchor="middle" class="ax">${Number(d.date.slice(8))}</text>`
        : "",
    )
    .join("");

  // dots appear once the line has passed them
  const dots = pts
    .map(([px, py], i) => {
      const t = ANIM.delay + (i / Math.max(1, n - 1)) * ANIM.line * 0.8;
      return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.5" fill="${C.point}" class="fi" style="animation-delay:${t.toFixed(2)}s;animation-duration:.4s"><title>${esc(recent[i].date)}: ${recent[i].count}</title></circle>`;
    })
    .join("");

  const sum = recent.reduce((s, d) => s + d.count, 0);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(NAME)} contributions, last 31 days">
  <style>${STYLE}
  </style>
  <rect width="${W}" height="${H}" rx="10" fill="${C.bg}"/>
  <text x="${pl - 28}" y="32" class="ttl">contributions · last 31 days</text>
  <text x="${W - pr}" y="32" text-anchor="end" class="sub">${fmtNum(sum)} total</text>
  <g>
    ${grid}
  </g>
  <path d="${area}" fill="${C.accent}" fill-opacity="0.14" class="fi" style="animation-delay:${(ANIM.delay + ANIM.line * 0.6).toFixed(2)}s"/>
  <path d="${line}" class="ln" style="${delay(0)}" fill="none" stroke="${C.accent}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
  ${dots}
  ${xLabels}
</svg>
`;
}

// ---------- main ----------

try {
  console.log(`scope: ${SCOPE} (${SCOPE === "private" ? "PAT — public + private" : "built-in token — public only"})`);

  const profile = await fetchProfile();
  const [{ days, commits }, { stars, langs, counted }] = await Promise.all([
    fetchYears(profile.createdAt),
    fetchRepos(),
  ]);
  const streaks = computeStreaks(days);

  const stats = {
    stars,
    commits,
    prs: profile.pullRequests.totalCount,
    issues: profile.issues.totalCount,
    contributedTo: profile.repositoriesContributedTo.totalCount,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(join(OUT_DIR, "dashboard.svg"), renderDashboard(stats, streaks, langs));
  await writeFile(join(OUT_DIR, "activity.svg"), renderActivity(days));

  console.log(`wrote ${OUT_DIR}/dashboard.svg, ${OUT_DIR}/activity.svg`);
  console.log(`repos counted for stars + languages: ${counted.join(", ")}`);
  console.log(
    `stars ${stars} · commits ${commits} · prs ${stats.prs} · issues ${stats.issues} · contributed ${stats.contributedTo} · ` +
      `streak ${streaks.current.len}/${streaks.longest.len} · langs ${langs.map((l) => l.name).join(", ")}`,
  );
} catch (err) {
  console.error(`::error::profile-cards failed: ${err.message}`);
  process.exit(1);
}
// Formatted and Added Minimal documentation with Claude Opus for reproducibility
