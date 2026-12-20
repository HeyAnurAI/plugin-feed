/**
 * For each plugin plugins.json names: when its repo has a newer GitHub release,
 * a PR here that names that version (branch bump/<id>-<version>). Merging it is
 * the step that ships: the merge publishes the feed (.github/workflows/publish.yml).
 * A plugin not in plugins.json is never added: that one is a person's choice.
 *
 *   node scripts/bump.mjs          open the PRs (GitHub Actions does, every 30 minutes)
 *   node scripts/bump.mjs --dry    say what it would open
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dry = process.argv.includes("--dry");
const sh = (bin, ...args) => execFileSync(bin, args, { cwd: root, encoding: "utf8" }).trim();
const file = path.join(root, "plugins.json");

const newer = (a, b) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
};

/** The plugin's newest release that isn't a draft or prerelease, as a version; null for none. */
function latest(repo) {
  try {
    const tag = sh("gh", "release", "view", "-R", repo, "--json", "tagName", "-q", ".tagName");
    return /^v\d+\.\d+\.\d+$/.test(tag) ? tag.slice(1) : null;
  } catch {
    return null;
  }
}

const named = JSON.parse(readFileSync(file, "utf8")).plugins;
const base = sh("git", "rev-parse", "HEAD");
for (const { repo, version } of named) {
  const out = latest(repo);
  if (!out || !newer(out, version)) continue;
  const id = repo.split("/")[1]?.replace(/-plugin$/, "") ?? repo;
  const branch = `bump/${id}-${out}`;
  if (sh("git", "ls-remote", "--heads", "origin", branch)) {
    console.log(`${repo} ${out}: its PR is open already.`);
    continue;
  }
  console.log(`${repo}: ${version} → ${out}`);
  if (dry) continue;
  const plugins = JSON.parse(readFileSync(file, "utf8")).plugins.map((p) =>
    p.repo === repo ? { ...p, version: out } : p,
  );
  sh("git", "checkout", "-q", "-B", branch, base);
  writeFileSync(file, `${JSON.stringify({ plugins }, null, 2)}\n`);
  sh("git", "commit", "-q", "-am", `${id} ${out}`);
  sh("git", "push", "-q", "origin", branch);
  sh(
    "gh",
    "pr",
    "create",
    "--head",
    branch,
    "--base",
    "main",
    "--title",
    `Ship ${id} ${out}`,
    "--body",
    `${repo} released [v${out}](https://github.com/${repo}/releases/tag/v${out}) (was ${version}). Merging this signs and publishes the feed, so every Anur that can run it gets it.`,
  );
  sh("git", "checkout", "-q", base);
}
