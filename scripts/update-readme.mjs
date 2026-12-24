import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const ORG = process.env.GITHUB_REPOSITORY_OWNER || "flickboxhq";
const REPO_LIMIT = Number(process.env.REPO_LIMIT || 6);
const TOKEN = process.env.GITHUB_TOKEN;
const README = path.join("profile", "README.md");
const GENERATED_DIR = path.join("profile", "assets", "generated");
const REPOS_DIR = path.join(GENERATED_DIR, "repos");

const ghHeaders = {
  Accept: "application/vnd.github+json",
  "User-Agent": "Mozilla/5.0 (compatible; flickbox-org-readme-updater/1.0)",
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

// ---------- helpers ----------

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

function replaceSection(readme, name, content, { required = false } = {}) {
  const start = `<!--${name}:START-->`;
  const end = `<!--${name}:END-->`;
  const startIdx = readme.indexOf(start);
  const endIdx = readme.indexOf(end);

  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    if (required) throw new Error(`Markers for ${name} not found in ${README}`);
    console.log(`Skipping ${name}: markers not found.`);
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

// ---------- GitHub Org API fetching ----------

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

// ---------- Spatial OS Themes ----------

const CARD_THEMES = [
  { accent: "#00F0FF", soft: "#7DD3FC", pillBg: "#092136", border: "#1B3B5E" },
  { accent: "#C084FC", soft: "#E9D5FF", pillBg: "#1A1034", border: "#3B2464" },
  { accent: "#00FFA3", soft: "#6EE7B7", pillBg: "#082422", border: "#154A42" },
  { accent: "#60A5FA", soft: "#BFDBFE", pillBg: "#101E3A", border: "#243B6B" },
];

const LANG_THEMES = {
  TypeScript: { accent: "#60A5FA", soft: "#BFDBFE", pillBg: "#101E3A", border: "#243B6B" },
  JavaScript: { accent: "#FACC15", soft: "#FEF08A", pillBg: "#211D0C", border: "#4A3E14" },
  Dart: { accent: "#00F0FF", soft: "#7DD3FC", pillBg: "#092136", border: "#1B3B5E" },
  Flutter: { accent: "#00F0FF", soft: "#7DD3FC", pillBg: "#092136", border: "#1B3B5E" },
  Go: { accent: "#22D3EE", soft: "#A5F3FC", pillBg: "#08242C", border: "#154A58" },
  Python: { accent: "#00FFA3", soft: "#6EE7B7", pillBg: "#082422", border: "#154A42" },
  PHP: { accent: "#C084FC", soft: "#E9D5FF", pillBg: "#1A1034", border: "#3B2464" },
  Kotlin: { accent: "#A855F7", soft: "#E9D5FF", pillBg: "#1A1034", border: "#3B2464" },
  Vue: { accent: "#34D399", soft: "#A7F3D0", pillBg: "#082422", border: "#154A42" },
  Java: { accent: "#FB923C", soft: "#FED7AA", pillBg: "#24160B", border: "#4E2E16" },
  HTML: { accent: "#FB923C", soft: "#FED7AA", pillBg: "#24160B", border: "#4E2E16" },
  CSS: { accent: "#818CF8", soft: "#C7D2FE", pillBg: "#141838", border: "#2D346B" },
};

function getRepoTheme(lang, index) {
  if (lang && LANG_THEMES[lang]) return LANG_THEMES[lang];
  return CARD_THEMES[index % CARD_THEMES.length];
}

// ---------- Repository Card Generator (490 x 176) ----------

function buildRepoCardSvg(repo, index) {
  const theme = getRepoTheme(repo.language, index);
  const idPrefix = `rc${index + 1}`;
  const repoName = repo.name.length > 30 ? repo.name.slice(0, 29) + "…" : repo.name;
  const rawDesc =
    decodeEntities(repo.description || "").replace(/\s+/g, " ").trim() ||
    "Public engineering repository from FlickBox Technologies.";
  const descLines = wrapText(rawDesc, 66, 2);
  const langLabel = repo.language || "Multi-stack";
  const langWidth = Math.max(66, Math.round(langLabel.length * 6.5 + 26));
  const updatedLabel = formatDate(repo.pushed_at).toUpperCase() || "ACTIVE";
  const stars = Number(repo.stargazers_count || 0);
  const forks = Number(repo.forks_count || 0);

  const descMarkup =
    descLines.length === 1
      ? `<text x="20" y="96" class="display" font-size="13" fill="#94A3B8">${escapeXml(descLines[0])}</text>`
      : `<text x="20" y="91" class="display" font-size="13" fill="#94A3B8">${escapeXml(descLines[0])}</text>` +
        `<text x="20" y="110" class="display" font-size="13" fill="#94A3B8">${escapeXml(descLines[1])}</text>`;

  const statsX = forks > 0 ? 356 : 412;
  const forkMarkup =
    forks > 0
      ? `<rect x="414" y="20" width="56" height="22" rx="6" fill="#0A1324" stroke="#1E293B"/>
         <text x="442" y="34.5" text-anchor="middle" class="mono" font-size="9.5" font-weight="600" fill="#94A3B8">⑂ ${forks}</text>`
      : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 490 176" width="490" height="176" role="img" aria-label="${escapeXml(repo.name)}: ${escapeXml(rawDesc)}">
  <defs>
    <linearGradient id="${idPrefix}-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#060A13"/>
      <stop offset="100%" stop-color="#0B1222"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-top" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${theme.accent}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${theme.accent}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${theme.accent}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <style>
    .display { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', Helvetica, Arial, sans-serif; }
    .mono { font-family: 'JetBrains Mono', 'Cascadia Code', 'SFMono-Regular', Consolas, Menlo, monospace; }
    .pulse { animation: rPulse 2.6s ease-in-out infinite; }
    @keyframes rPulse { 0%, 100% { opacity: 0.45; } 50% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .pulse { animation: none !important; } }
  </style>

  <rect x="1.5" y="1.5" width="487" height="173" rx="16" fill="url(#${idPrefix}-bg)" stroke="${theme.border}" stroke-width="1.25"/>
  <rect x="75" y="1" width="340" height="2" rx="1" fill="url(#${idPrefix}-top)"/>

  <rect x="20" y="19" width="24" height="24" rx="7" fill="${theme.pillBg}" stroke="${theme.accent}" stroke-opacity="0.45"/>
  <circle cx="29" cy="27" r="2" fill="none" stroke="${theme.accent}" stroke-width="1.4"/>
  <circle cx="29" cy="35" r="2" fill="none" stroke="${theme.accent}" stroke-width="1.4"/>
  <circle cx="36" cy="30" r="2" fill="none" stroke="${theme.soft}" stroke-width="1.4"/>
  <line x1="29" y1="29" x2="29" y2="33" stroke="${theme.accent}" stroke-width="1.3"/>
  <path d="M 29 33.5 Q 36 33.5 36 32" fill="none" stroke="${theme.soft}" stroke-width="1.3"/>

  <text x="54" y="35.5" class="display" font-size="15.5" font-weight="700" fill="#F8FAFC">${escapeXml(repoName)}</text>

  <rect x="${statsX}" y="20" width="58" height="22" rx="6" fill="#0A1324" stroke="${theme.border}"/>
  <text x="${statsX + 29}" y="34.5" text-anchor="middle" class="mono" font-size="9.5" font-weight="700" fill="${stars > 0 ? "#FDE68A" : "#94A3B8"}">★ ${stars}</text>
  ${forkMarkup}

  <text x="20" y="64" class="mono" font-size="9.5" font-weight="600" fill="#475569" letter-spacing="1.1">LABS // 0${index + 1}  ·  <tspan fill="#64748B">PUBLIC MODULE</tspan></text>

  ${descMarkup}

  <line x1="20" y1="126" x2="470" y2="126" stroke="#162136" stroke-width="1"/>

  <rect x="20" y="138" width="${langWidth}" height="22" rx="6" fill="${theme.pillBg}" stroke="${theme.accent}" stroke-opacity="0.4"/>
  <circle class="pulse" cx="32" cy="149" r="3" fill="${theme.accent}"/>
  <text x="41" y="152.5" class="mono" font-size="9.5" font-weight="700" fill="${theme.soft}">${escapeXml(langLabel)}</text>

  <text x="${28 + langWidth + 10}" y="152.5" class="mono" font-size="9.5" fill="#64748B">SYNC · ${escapeXml(updatedLabel)}</text>

  <rect x="386" y="138" width="84" height="22" rx="6" fill="#0A1324" stroke="${theme.accent}" stroke-opacity="0.5"/>
  <text x="428" y="152.5" text-anchor="middle" class="mono" font-size="9.5" font-weight="700" fill="${theme.accent}">SOURCE ↗</text>
</svg>
`;
}

function buildLabsStatusSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 144" width="1000" height="144" role="img" aria-label="FlickBox Labs Open-Source Registry — Auto-synced public repositories for github.com/flickboxhq">
  <defs>
    <linearGradient id="ls-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#05070E"/>
      <stop offset="100%" stop-color="#0A1021"/>
    </linearGradient>
    <linearGradient id="ls-rim" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#C084FC" stop-opacity="0.45"/>
      <stop offset="50%" stop-color="#1E293B" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="#00FFA3" stop-opacity="0.45"/>
    </linearGradient>
    <linearGradient id="ls-top" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#C084FC" stop-opacity="0"/>
      <stop offset="50%" stop-color="#00F0FF" stop-opacity="0.85"/>
      <stop offset="100%" stop-color="#00FFA3" stop-opacity="0"/>
    </linearGradient>
    <filter id="ls-glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="2.5" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <style>
    .display { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', Helvetica, Arial, sans-serif; }
    .mono { font-family: 'JetBrains Mono', 'Cascadia Code', 'SFMono-Regular', Consolas, Menlo, monospace; }
    .spin { animation: lSpin 14s linear infinite; }
    .pulse { animation: lPulse 2.4s ease-in-out infinite; }
    @keyframes lSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    @keyframes lPulse { 0%, 100% { opacity: 0.45; } 50% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .spin, .pulse { animation: none !important; } }
  </style>

  <rect x="1.5" y="1.5" width="997" height="141" rx="18" fill="url(#ls-bg)" stroke="url(#ls-rim)" stroke-width="1.25"/>
  <rect x="160" y="1" width="680" height="2" rx="1" fill="url(#ls-top)"/>

  <!-- Animated Orbital Registry Core -->
  <g transform="translate(68, 72)">
    <circle cx="0" cy="0" r="30" fill="#0B1328" stroke="#1E3050" stroke-width="1.2"/>
    <g class="spin">
      <circle cx="0" cy="0" r="22" fill="none" stroke="#C084FC" stroke-width="2" stroke-dasharray="40 36 18 36" stroke-linecap="round"/>
    </g>
    <circle class="pulse" cx="0" cy="0" r="5" fill="#00FFA3" filter="url(#ls-glow)"/>
  </g>

  <text x="122" y="44" class="mono" font-size="10" font-weight="700" fill="#C084FC" letter-spacing="1.6">FLICKBOX LABS // OPEN-SOURCE REGISTRY</text>
  <text x="122" y="74" class="display" font-size="20" font-weight="800" fill="#F8FAFC">Engineering open-source tools &amp; experimental builds.</text>
  <text x="122" y="99" class="display" font-size="13" fill="#94A3B8">New public repositories under github.com/flickboxhq sync automatically into this showcase grid.</text>

  <g transform="translate(122, 112)" class="mono" font-size="9.5" font-weight="600">
    <text x="0" y="11" fill="#00F0FF">● GITHUB.COM/FLICKBOXHQ</text>
    <text x="184" y="11" fill="#C084FC">● OPEN-SOURCE TOOLS</text>
    <text x="346" y="11" fill="#00FFA3">● AUTO-SYNC WORKFLOW READY</text>
  </g>

  <rect x="822" y="54" width="148" height="36" rx="10" fill="#081C24" stroke="#00FFA3" stroke-opacity="0.5"/>
  <text x="896" y="76" text-anchor="middle" class="mono" font-size="10.5" font-weight="700" fill="#00FFA3">VIEW ORG ↗</text>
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

function buildRepoCardGrid(cards) {
  if (cards.length === 0) {
    return `<div align="center">\n  <a href="https://github.com/orgs/${ORG}/repositories"><img src="./assets/generated/labs-status.svg" width="100%" alt="FlickBox Labs Open-Source Registry — View github.com/${ORG}" /></a>\n</div>`;
  }

  const rows = [];
  for (let i = 0; i < cards.length; i += 2) {
    const pair = cards.slice(i, i + 2);
    const line = pair
      .map(
        ({ repo, fileName }) =>
          `<a href="${repo.html_url}"><img src="./assets/generated/repos/${fileName}" width="49%" alt="${escapeXml(repo.name)}" /></a>`
      )
      .join("\n  ");
    rows.push(`  ${line}`);
  }

  return `<div align="center">\n${rows.join("\n  <br/>\n")}\n</div>`;
}

// ---------- main ----------

async function main() {
  await mkdir(GENERATED_DIR, { recursive: true });
  const original = await readFile(README, "utf8");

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
  const next = replaceSection(original, "ORG_REPOS", buildRepoCardGrid(repoCards), {
    required: true,
  });

  if (next !== original) {
    await writeFile(README, next, "utf8");
  }

  console.log(`Synced ${ORG} organization README (${repoCards.length} public code repos).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
