import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const ORG = process.env.GITHUB_REPOSITORY_OWNER || "flickboxhq";
const REPO_LIMIT = Number(process.env.REPO_LIMIT || 6);
const TOKEN = process.env.GITHUB_TOKEN;
const README_TARGETS = [
  { file: path.join("profile", "README.md"), assetPrefix: "./assets" },
  { file: "README.md", assetPrefix: "./profile/assets" },
];
const GENERATED_DIR = path.join("profile", "assets", "generated");
const REPOS_DIR = path.join(GENERATED_DIR, "repos");

const ghHeaders = {
  Accept: "application/vnd.github+json",
  "User-Agent": "Mozilla/5.0 (compatible; flickbox-org-readme-updater/1.0)",
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

function decodeEntities(text) {
  return (text || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function escapeXml(text) {
  return (text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function wrapText(text, maxChars = 66, maxLines = 2) {
  const words = text.split(/\s+/);
  const lines = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }

  if (lines.length < maxLines && current) {
    const consumed = lines.join(" ").split(/\s+/).filter(Boolean).length;
    const remaining = words.slice(consumed).join(" ");
    if (remaining.length > maxChars) {
      lines.push(remaining.slice(0, maxChars - 1).trimEnd() + "…");
    } else {
      lines.push(remaining);
    }
  }

  return lines.slice(0, maxLines);
}

function replaceSection(readme, name, content, { required = false, file = "README.md" } = {}) {
  const start = `<!--${name}:START-->`;
  const end = `<!--${name}:END-->`;
  const startIdx = readme.indexOf(start);
  const endIdx = readme.indexOf(end);

  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    if (required) throw new Error(`Markers for ${name} not found in ${file}`);
    return readme;
  }

  return (
    readme.slice(0, startIdx + start.length) +
    "\n" +
    content +
    "\n" +
    readme.slice(endIdx)
  );
}

async function fetchOrgRepos() {
  const url =
    `https://api.github.com/orgs/${ORG}/repos` +
    `?type=public&sort=pushed&direction=desc&per_page=100`;

  const res = await fetch(url, { headers: ghHeaders });
  if (!res.ok) {
    throw new Error(`GitHub org repos API responded ${res.status}: ${await res.text()}`);
  }
  return await res.json();
}

const LANG_COLORS = {
  TypeScript: "#38BDF8",
  JavaScript: "#FACC15",
  Dart: "#22D3EE",
  Flutter: "#22D3EE",
  Go: "#38BDF8",
  Python: "#34D399",
  PHP: "#A78BFA",
  Kotlin: "#818CF8",
  Vue: "#2DD4BF",
  Java: "#FB923C",
  HTML: "#FB923C",
  CSS: "#818CF8",
};

function buildRepoCardSvg(repo, index) {
  const accent = LANG_COLORS[repo.language] || "#38BDF8";
  const idPrefix = `fbrc${index + 1}`;
  const repoName = repo.name.length > 30 ? repo.name.slice(0, 29) + "…" : repo.name;
  const rawDesc =
    decodeEntities(repo.description || "").replace(/\s+/g, " ").trim() ||
    "Open-source project by FlickBox Technologies.";
  const descLines = wrapText(rawDesc, 66, 2);
  const langLabel = repo.language || "Multi-stack";
  const langWidth = Math.max(66, Math.round(langLabel.length * 6.5 + 24));
  const updatedLabel = formatDate(repo.pushed_at) || "Active";
  const stars = Number(repo.stargazers_count || 0);
  const forks = Number(repo.forks_count || 0);

  const descMarkup =
    descLines.length === 1
      ? `<text x="24" y="96" class="sans" font-size="12.5" fill="#94A3B8">${escapeXml(descLines[0])}</text>`
      : `<text x="24" y="90" class="sans" font-size="12.5" fill="#94A3B8">${escapeXml(descLines[0])}</text>` +
        `<text x="24" y="109" class="sans" font-size="12.5" fill="#94A3B8">${escapeXml(descLines[1])}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 490 176" width="490" height="176" role="img" aria-label="${escapeXml(repo.name)}: ${escapeXml(rawDesc)}">
  <defs>
    <linearGradient id="${idPrefix}-bg" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#0D1424"/>
      <stop offset="100%" stop-color="#090F1C"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-top" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${accent}" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <style>
    .sans { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, 'Inter', Helvetica, Arial, sans-serif; }
    .mono { font-family: 'JetBrains Mono', 'Cascadia Code', 'SFMono-Regular', Consolas, Menlo, monospace; }
  </style>

  <rect x="0.8" y="0.8" width="488.4" height="174.4" rx="20" fill="url(#${idPrefix}-bg)" stroke="#1E293B" stroke-width="1.1"/>
  <rect x="85" y="0.5" width="320" height="1.5" fill="url(#${idPrefix}-top)"/>

  <rect x="24" y="20" width="32" height="32" rx="10" fill="#0F192E" stroke="${accent}" stroke-opacity="0.35"/>
  <circle cx="36" cy="32" r="2.2" fill="none" stroke="${accent}" stroke-width="1.4"/>
  <circle cx="36" cy="40" r="2.2" fill="none" stroke="${accent}" stroke-width="1.4"/>
  <circle cx="44" cy="35" r="2.2" fill="none" stroke="#94A3B8" stroke-width="1.4"/>
  <line x1="36" y1="34.2" x2="36" y2="37.8" stroke="${accent}" stroke-width="1.3"/>
  <path d="M 36 38.5 Q 44 38.5 44 37.2" fill="none" stroke="#94A3B8" stroke-width="1.3"/>

  <text x="68" y="34" class="sans" font-size="16" font-weight="800" fill="#FFFFFF">${escapeXml(repoName)}</text>
  <text x="68" y="50" class="mono" font-size="9.5" fill="#64748B">flickboxhq/${escapeXml(repoName)}</text>

  <text x="466" y="38" text-anchor="end" class="mono" font-size="10.5" font-weight="700" fill="${stars > 0 ? "#FBBF24" : "#64748B"}">★ ${stars}${forks > 0 ? `  ·  ⑂ ${forks}` : ""}</text>

  ${descMarkup}

  <line x1="24" y1="128" x2="466" y2="128" stroke="#182235" stroke-width="1"/>

  <rect x="24" y="138" width="${langWidth}" height="22" rx="6" fill="#0F172A" stroke="#1E293B"/>
  <circle cx="35" cy="149" r="3" fill="${accent}"/>
  <text x="44" y="152.5" class="mono" font-size="9.5" font-weight="600" fill="#CBD5E1">${escapeXml(langLabel)}</text>

  <text x="${36 + langWidth}" y="152.5" class="mono" font-size="9.5" fill="#64748B">Updated ${escapeXml(updatedLabel)}</text>

  <text x="466" y="152.5" text-anchor="end" class="mono" font-size="10" font-weight="700" fill="#38BDF8">VIEW REPO  →</text>
</svg>
`;
}

function buildLabsStatusSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 132" width="1000" height="132" role="img" aria-label="FlickBox Labs Open Source — Upcoming public repositories at github.com/flickboxhq">
  <defs>
    <linearGradient id="ls-bg" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#0D1424"/>
      <stop offset="100%" stop-color="#090F1C"/>
    </linearGradient>
    <linearGradient id="ls-top" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0066FF" stop-opacity="0"/>
      <stop offset="50%" stop-color="#38BDF8" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="#22D3EE" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <style>
    .sans { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, 'Inter', Helvetica, Arial, sans-serif; }
    .mono { font-family: 'JetBrains Mono', 'Cascadia Code', 'SFMono-Regular', Consolas, Menlo, monospace; }
  </style>

  <rect x="0.8" y="0.8" width="998.4" height="130.4" rx="20" fill="url(#ls-bg)" stroke="#1E293B" stroke-width="1.1"/>
  <rect x="180" y="0.5" width="640" height="1.5" fill="url(#ls-top)"/>

  <!-- Clean Rounded-Square Flask Icon -->
  <rect x="28" y="40" width="52" height="52" rx="15" fill="#0B1C38" stroke="#0066FF" stroke-opacity="0.4"/>
  <path d="M 50.5 55 H 57.5 M 51.5 55 V 62 L 45.2 73.2 C 44.7 74.2 45.4 75.5 46.6 75.5 H 61.4 C 62.6 75.5 63.3 74.2 62.8 73.2 L 56.5 62 V 55" fill="none" stroke="#38BDF8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="53" cy="70.5" r="1.6" fill="#22D3EE"/>

  <text x="102" y="46" class="mono" font-size="9.5" font-weight="700" fill="#38BDF8" letter-spacing="1.6">OPEN-SOURCE REGISTRY  ·  AUTO-SYNCED</text>
  <text x="102" y="74" class="sans" font-size="19" font-weight="800" fill="#FFFFFF">Open-source tools &amp; experimental builds from FlickBox Labs.</text>
  <text x="102" y="98" class="sans" font-size="12.5" fill="#94A3B8">Public repositories published under github.com/flickboxhq automatically appear here via GitHub Actions.</text>

  <rect x="824" y="48" width="146" height="36" rx="18" fill="#0B1C38" stroke="#38BDF8" stroke-opacity="0.4"/>
  <text x="897" y="70" text-anchor="middle" class="sans" font-size="12" font-weight="700" fill="#38BDF8">View Org  →</text>
</svg>
`;
}

async function generateRepoCards(repos) {
  await mkdir(REPOS_DIR, { recursive: true });
  const cards = [];

  for (let i = 0; i < repos.length; i++) {
    const repo = repos[i];
    const svg = buildRepoCardSvg(repo, i);
    const fileName = `repo-${i + 1}.svg`;
    await writeFile(path.join(REPOS_DIR, fileName), svg, "utf8");
    cards.push({ repo, fileName });
  }

  return cards;
}

function buildRepoCardGrid(cards, assetPrefix = "./assets") {
  if (cards.length === 0) {
    return `<div align="center">\n  <a href="https://github.com/orgs/${ORG}/repositories"><img src="${assetPrefix}/generated/labs-status.svg" width="100%" alt="FlickBox Labs Open Source — View github.com/${ORG}" /></a>\n</div>`;
  }

  const rows = [];
  for (let i = 0; i < cards.length; i += 2) {
    const pair = cards.slice(i, i + 2);
    const line = pair
      .map(
        ({ repo, fileName }) =>
          `<a href="${repo.html_url}"><img src="${assetPrefix}/generated/repos/${fileName}" width="49%" alt="${escapeXml(repo.name)}" /></a>`
      )
      .join("\n  ");
    rows.push(`  ${line}`);
  }

  return `<div align="center">\n${rows.join("\n  <br/>\n")}\n</div>`;
}

async function main() {
  await mkdir(GENERATED_DIR, { recursive: true });

  const allRepos = await fetchOrgRepos();
  const recentRepos = allRepos
    .filter(
      (r) =>
        !r.fork &&
        !r.archived &&
        !r.private &&
        r.name.toLowerCase() !== ".github"
    )
    .slice(0, REPO_LIMIT);

  await writeFile(path.join(GENERATED_DIR, "labs-status.svg"), buildLabsStatusSvg(), "utf8");
  const repoCards = await generateRepoCards(recentRepos);

  for (const target of README_TARGETS) {
    let original;
    try {
      original = await readFile(target.file, "utf8");
    } catch {
      continue;
    }
    const next = replaceSection(
      original,
      "ORG_REPOS",
      buildRepoCardGrid(repoCards, target.assetPrefix),
      { required: target.file.includes("profile"), file: target.file }
    );
    if (next !== original) {
      await writeFile(target.file, next, "utf8");
    }
  }

  console.log(`Synced ${ORG} organization READMEs (${repoCards.length} public code repos).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
