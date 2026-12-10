import json
import os
import urllib.request
import urllib.error
from datetime import datetime, timezone, timedelta

USERNAME = os.environ.get("GITHUB_USERNAME", "not-hexil")
TOKEN = os.environ["GH_TOKEN"]

GRAPHQL_URL = "https://api.github.com/graphql"
REST_URL = "https://api.github.com"

# GitHub Linguist colors for your primary languages + fallback
LANG_COLORS = {
    "C": "#555555",
    "C++": "#f34b7d",
    "Java": "#b07219",
    "Rust": "#dea584",
    "TypeScript": "#3178c6",
    "JavaScript": "#f1e05a",
    "Python": "#3572A5",
    "C#": "#178600",
    "Shell": "#89e051",
    "Haskell": "#5e5086",
    "HTML": "#e34c26",
    "CSS": "#563d7c",
    "ShaderLab": "#222c37",
}

def request_json(url, data=None, headers=None):
    req_headers = {
        "Authorization": f"Bearer {TOKEN}",
        "User-Agent": "not-hexil-stats-generator",
        "Accept": "application/vnd.github+json",
    }
    if headers:
        req_headers.update(headers)
    body = json.dumps(data).encode("utf-8") if data else None
    req = urllib.request.Request(url, data=body, headers=req_headers)
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode("utf-8"))

def fetch_graphql_stats():
    now = datetime.now(timezone.utc)
    week_ago = (now - timedelta(days=7)).isoformat()
    month_ago = (now - timedelta(days=30)).isoformat()
    year_ago = (now - timedelta(days=365)).isoformat()

    query = """
    query($login: String!, $week: DateTime!, $month: DateTime!, $year: DateTime!) {
      user(login: $login) {
        week: contributionsCollection(from: $week) {
          totalCommitContributions
          restrictedContributionsCount
        }
        month: contributionsCollection(from: $month) {
          totalCommitContributions
          restrictedContributionsCount
        }
        year: contributionsCollection(from: $year) {
          totalCommitContributions
          restrictedContributionsCount
        }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: {field: PUSHED_AT, direction: DESC}) {
          nodes {
            name
            nameWithOwner
            pushedAt
            defaultBranchRef {
              target {
                ... on Commit {
                  committedDate
                  messageHeadline
                }
              }
            }
            languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
              edges {
                size
                node {
                  name
                  color
                }
              }
            }
          }
        }
      }
    }
    """
    variables = {
        "login": USERNAME,
        "week": week_ago,
        "month": month_ago,
        "year": year_ago,
    }
    res = request_json(GRAPHQL_URL, {"query": query, "variables": variables})
    return res["data"]["user"]

def fetch_total_additions(repos):
    total_additions = 0
    for repo in repos:
        full_name = repo["nameWithOwner"]
        try:
            # Uses contributor stats endpoint to get exact additions by USERNAME
            stats = request_json(f"{REST_URL}/repos/{full_name}/stats/contributors")
            if isinstance(stats, list):
                for contributor in stats:
                    author = contributor.get("author") or {}
                    if author.get("login", "").lower() == USERNAME.lower():
                        total_additions += sum(w.get("a", 0) for w in contributor.get("weeks", []))
        except urllib.error.HTTPError:
            continue
    return total_additions

def format_time_ago(iso_str):
    if not iso_str:
        return "N/A"
    dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
    diff = datetime.now(timezone.utc) - dt
    secs = int(diff.total_seconds())
    if secs < 60:
        return f"{secs}s ago"
    mins = secs // 60
    if mins < 60:
        return f"{mins}m ago"
    hours = mins // 60
    if hours < 24:
        return f"{hours}h ago"
    days = hours // 24
    return f"{days}d ago"

def escape_xml(s):
    return (
        str(s)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )

def build_svg(data):
    week_commits = data["week"]["totalCommitContributions"] + data["week"]["restrictedContributionsCount"]
    month_commits = data["month"]["totalCommitContributions"] + data["month"]["restrictedContributionsCount"]
    year_commits = data["year"]["totalCommitContributions"] + data["year"]["restrictedContributionsCount"]

    repos = data["repositories"]["nodes"]
    total_additions = fetch_total_additions(repos)

    # Find latest commit across owned repos
    latest_commit_date = None
    latest_repo = "N/A"
    for r in repos:
        branch = r.get("defaultBranchRef")
        if branch and branch.get("target"):
            c_date = branch["target"].get("committedDate")
            if c_date and (latest_commit_date is None or c_date > latest_commit_date):
                latest_commit_date = c_date
                latest_repo = r["name"]

    last_commit_str = f"{format_time_ago(latest_commit_date)} ({latest_repo})" if latest_commit_date else "N/A"

    # Aggregate language bytes
    lang_bytes = {}
    lang_colors = {}
    for r in repos:
        for edge in r["languages"]["edges"]:
            name = edge["node"]["name"]
            size = edge["size"]
            color = edge["node"]["color"] or LANG_COLORS.get(name, "#8b949e")
            lang_bytes[name] = lang_bytes.get(name, 0) + size
            lang_colors[name] = color

    total_bytes = sum(lang_bytes.values()) or 1
    sorted_langs = sorted(lang_bytes.items(), key=lambda x: x[1], reverse=True)[:6]

    # Build stacked language bar & legend
    bar_width = 740
    bar_x = 30
    bar_y = 215
    curr_x = bar_x
    bar_rects = []
    legend_items = []

    for idx, (lang, b_count) in enumerate(sorted_langs):
        pct = (b_count / total_bytes) * 100
        w = max((b_count / total_bytes) * bar_width, 2)
        color = lang_colors[lang]
        bar_rects.append(
            f'<rect x="{curr_x:.2f}" y="{bar_y}" width="{w:.2f}" height="10" fill="{color}" />'
        )
        curr_x += w

        col = idx % 3
        row = idx // 3
        lx = 30 + col * 250
        ly = 248 + row * 24
        legend_items.append(
            f'<circle cx="{lx + 5}" cy="{ly - 4}" r="5" fill="{color}" />'
            f'<text x="{lx + 16}" y="{ly}" fill="#c9d1d9" font-size="13" font-family="monospace">{escape_xml(lang)} <tspan fill="#8b949e">{pct:.1f}%</tspan></text>'
        )

    svg = f"""<svg width="800" height="305" viewBox="0 0 800 305" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="bar-clip">
      <rect x="{bar_x}" y="{bar_y}" width="{bar_width}" height="10" rx="5" />
    </clipPath>
  </defs>

  <!-- Background -->
  <rect x="0.5" y="0.5" width="799" height="304" rx="10" fill="#0d1117" stroke="#30363d" />

  <!-- Header -->
  <text x="30" y="38" fill="#58a6ff" font-size="16" font-weight="bold" font-family="monospace">@{escape_xml(USERNAME)} // telemetry</text>
  <text x="770" y="38" text-anchor="end" fill="#8b949e" font-size="12" font-family="monospace">last commit: {escape_xml(last_commit_str)}</text>
  <line x1="30" y1="52" x2="770" y2="52" stroke="#21262d" stroke-width="1" />

  <!-- Stat Boxes -->
  <g font-family="monospace">
    <!-- Week -->
    <rect x="30" y="70" width="172" height="82" rx="6" fill="#161b22" stroke="#30363d" />
    <text x="45" y="95" fill="#8b949e" font-size="12">COMMITS (7D)</text>
    <text x="45" y="130" fill="#f0f6fc" font-size="24" font-weight="bold">{week_commits:,}</text>

    <!-- Month -->
    <rect x="219" y="70" width="172" height="82" rx="6" fill="#161b22" stroke="#30363d" />
    <text x="234" y="95" fill="#8b949e" font-size="12">COMMITS (30D)</text>
    <text x="234" y="130" fill="#f0f6fc" font-size="24" font-weight="bold">{month_commits:,}</text>

    <!-- Year -->
    <rect x="408" y="70" width="172" height="82" rx="6" fill="#161b22" stroke="#30363d" />
    <text x="423" y="95" fill="#8b949e" font-size="12">COMMITS (1Y)</text>
    <text x="423" y="130" fill="#f0f6fc" font-size="24" font-weight="bold">{year_commits:,}</text>

    <!-- Lines Added -->
    <rect x="597" y="70" width="173" height="82" rx="6" fill="#161b22" stroke="#30363d" />
    <text x="612" y="95" fill="#8b949e" font-size="12">LINES ADDED</text>
    <text x="612" y="130" fill="#3fb950" font-size="24" font-weight="bold">+{total_additions:,}</text>
  </g>

  <!-- Languages Section -->
  <text x="30" y="198" fill="#8b949e" font-size="12" font-family="monospace">MOST USED LANGUAGES</text>
  <g clip-path="url(#bar-clip)">
    {"".join(bar_rects)}
  </g>
  {"".join(legend_items)}
</svg>
"""
    with open("stats.svg", "w", encoding="utf-8") as f:
        f.write(svg)

if __name__ == "__main__":
    user_data = fetch_graphql_stats()
    build_svg(user_data)
