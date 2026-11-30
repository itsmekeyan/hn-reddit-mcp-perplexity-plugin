#!/usr/bin/env node
// Validate this plugin against Perplexity Computer's documented import rules
// (help center: "Create or upload a custom plugin", "Adding custom remote connectors").
// Perplexity skips bad connectors silently, so this script fails loudly instead.
// Usage: node scripts/validate.mjs [pluginDir]   (zero dependencies)

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2] ?? new URL("..", import.meta.url).pathname;
const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

const IGNORED_DIRS = new Set([".git", "node_modules", "dist"]);
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (IGNORED_DIRS.has(name)) return [];
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(join(root, file), "utf8"));
  } catch (e) {
    err(`${file}: not valid JSON (${e.message})`);
    return null;
  }
}

// ---- plugin.json: root, or the Claude Code / Codex fallback locations
const manifestPath = ["plugin.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json"].find((p) =>
  existsSync(join(root, p)),
);
if (!manifestPath) err("No plugin.json at the root, .claude-plugin/ or .codex-plugin/");
const manifest = manifestPath ? readJson(manifestPath) : null;
if (manifest) {
  if (typeof manifest.name !== "string" || !manifest.name.trim()) err("plugin.json: `name` is required");
  else if (!/^[a-z0-9][a-z0-9-]*$/.test(manifest.name)) warn("plugin.json: prefer a kebab-case `name`");
  if (manifest.description !== undefined) {
    if (typeof manifest.description !== "string") err("plugin.json: `description` must be a string");
    else if (manifest.description.length > 1024) err("plugin.json: `description` is over 1,024 characters");
  }
  if (manifest.version !== undefined && !/^\d+\.\d+\.\d+$/.test(manifest.version))
    err("plugin.json: `version` should be semver (x.y.z)");
}

// ---- mcp.json / .mcp.json at the package root
const mcpPath = ["mcp.json", ".mcp.json"].find((p) => existsSync(join(root, p)));
let serverCount = 0;
if (mcpPath) {
  const mcp = readJson(mcpPath);
  const servers = mcp?.mcpServers;
  if (!servers || typeof servers !== "object") err(`${mcpPath}: needs a top-level \`mcpServers\` object`);
  else {
    const entries = Object.entries(servers);
    serverCount = entries.length;
    if (serverCount > 15) err(`${mcpPath}: ${serverCount} servers; Perplexity imports only the first 15`);
    for (const [name, s] of entries) {
      const at = `${mcpPath} → ${name}`;
      if (!["streamable-http", "http", "sse"].includes(s?.type))
        err(`${at}: \`type\` must be streamable-http, http or sse (got ${JSON.stringify(s?.type)}); it would be skipped`);
      if (s?.command || s?.args) err(`${at}: local stdio servers are skipped by Perplexity`);
      if (s?.headers) err(`${at}: servers with fixed \`headers\` are skipped by Perplexity`);
      let url;
      try {
        url = new URL(s?.url);
      } catch {
        err(`${at}: \`url\` is missing or invalid`);
      }
      if (url) {
        if (url.protocol !== "https:") err(`${at}: \`url\` must be HTTPS`);
        if (/\$\{|\{\{|%7B|<|>/i.test(s.url)) err(`${at}: \`url\` contains a placeholder; it would be skipped`);
        if (url.username || url.password || url.search) err(`${at}: \`url\` must not carry credentials or a query string`);
        // A long random path segment looks like a secret token; this repo is public.
        if (url.pathname.split("/").some((seg) => seg.length >= 16 && /[0-9]/.test(seg) && /^[A-Za-z0-9_-]+$/.test(seg)))
          err(`${at}: \`url\` path looks like it contains a secret; the repo is public`);
      }
    }
  }
}

// ---- skills/<name>/SKILL.md with name + description frontmatter
const skillsDir = join(root, "skills");
const skills = existsSync(skillsDir)
  ? readdirSync(skillsDir).filter((d) => statSync(join(skillsDir, d)).isDirectory())
  : [];
if (skills.length > 32) err(`${skills.length} skills; the limit is 32`);
for (const dir of skills) {
  const file = join(skillsDir, dir, "SKILL.md");
  if (!existsSync(file)) {
    err(`skills/${dir}: missing SKILL.md`);
    continue;
  }
  const fm = /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, "utf8"))?.[1];
  if (!fm) {
    err(`skills/${dir}/SKILL.md: missing YAML frontmatter`);
    continue;
  }
  const field = (k) => new RegExp(`^${k}:\\s*(.+)$`, "m").exec(fm)?.[1]?.trim();
  if (!field("name")) err(`skills/${dir}/SKILL.md: frontmatter needs \`name\``);
  const desc = field("description");
  if (!desc) err(`skills/${dir}/SKILL.md: frontmatter needs \`description\``);
  else if (desc.length > 1024) err(`skills/${dir}/SKILL.md: description is over 1,024 characters`);
}

if (!serverCount && !skills.length) err("A plugin must include at least one skill or connector");

// ---- package limits and secret scan
const files = walk(root);
const bytes = files.reduce((n, f) => n + statSync(f).size, 0);
if (files.length > 1000) err(`${files.length} files; the limit is 1,000`);
if (bytes > 20 * 1024 * 1024) err(`${(bytes / 1048576).toFixed(1)} MB uncompressed; the limit is 20 MB`);

const SECRET_PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}/, "GitHub token"],
  [/\bsk-[A-Za-z0-9_-]{20,}/, "API secret key (sk-…)"],
  [/\bpplx-[A-Za-z0-9]{20,}/, "Perplexity API key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, "Slack token"],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, "Google API key"],
  [/(?:secret|token|password|api[_-]?key)["'\s]*[:=]\s*["'][^"'\s]{12,}["']/i, "hard-coded credential"],
  [/\/mcp\/[A-Za-z0-9_-]{16,}/, "secret MCP path"],
];
const SELF = new URL(import.meta.url).pathname;
for (const f of files) {
  if (f === SELF || /\.(zip|png|jpe?g|gif|ico)$/i.test(f)) continue;
  const text = readFileSync(f, "utf8");
  for (const [re, label] of SECRET_PATTERNS) if (re.test(text)) err(`${relative(root, f)}: possible ${label}`);
}
for (const f of files) if (/(^|\/)\.(env|dev\.vars)(\..*)?$/.test(f) && !f.endsWith(".example")) err(`${relative(root, f)}: env file in package`);

// ---- report
for (const w of warnings) console.log(`warn  ${w}`);
for (const e of errors) console.log(`FAIL  ${e}`);
console.log(
  `${errors.length ? "✗" : "✓"} ${manifest?.name ?? "?"}: ${serverCount} connector(s), ${skills.length} skill(s), ${files.length} files, ${(bytes / 1024).toFixed(1)} KB`,
);
process.exit(errors.length ? 1 : 0);
