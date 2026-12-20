/**
 * Anur's plugin feed: the plugins plugins.json names, each by the version of
 * its GitHub release. This takes each release's module as built, writes the
 * feed's index with each file's hash, and signs the index with Anur's plugin
 * key, so the app installs nothing anyone else wrote.
 *
 *   pnpm feed <dir>     build and sign the feed into <dir>, to test with ANUR_PLUGIN_FEED
 *   pnpm check          what a publish would ship; fails on a version whose file changed
 *   pnpm release        build, sign and upload the plugins newer than the live feed, from main
 *
 * The private key is PLUGIN_SIGNING_KEY in GitHub Actions (this repo's secret); on a Mac,
 * the macOS Keychain (service "anur-plugin-signing"), else ~/.anur-release/plugin-signing.pem.
 */
import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, sign } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const BUCKET = "anur-releases";
const DISTRIBUTION = "EVKBSGJARHF1U";
// In GitHub Actions the AWS role's credentials are already in the environment; on a Mac, the profile.
const AWS = process.env.GITHUB_ACTIONS ? process.env : { ...process.env, AWS_PROFILE: "aws-anur" };
const SITE = "https://apps.heyanur.ai/plugins/";

function privateKey() {
  // In GitHub Actions: the repo's secret, the key's PEM text.
  if (process.env.PLUGIN_SIGNING_KEY) return createPrivateKey(process.env.PLUGIN_SIGNING_KEY);
  try {
    const pem = execFileSync(
      "security",
      ["find-generic-password", "-s", "anur-plugin-signing", "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    return createPrivateKey(Buffer.from(pem, "base64").toString("utf8"));
  } catch {
    const file = path.join(homedir(), ".anur-release", "plugin-signing.pem");
    if (!existsSync(file)) throw new Error("No plugin signing key: see scripts/feed.mjs.");
    return createPrivateKey(readFileSync(file, "utf8"));
  }
}

/** Takes every named release into `out` and writes the signed index beside them. */
export function buildFeed(out) {
  mkdirSync(out, { recursive: true });
  const { plugins: named } = JSON.parse(readFileSync(path.join(root, "plugins.json"), "utf8"));
  const plugins = [];
  for (const { repo, version } of named) {
    const dl = mkdtempSync(path.join(tmpdir(), "anur-plugin-release-"));
    execFileSync(
      "gh",
      [
        "release",
        "download",
        `v${version}`,
        "-R",
        repo,
        "-p",
        "*.mjs",
        "-p",
        "manifest.json",
        "-D",
        dl,
      ],
      { stdio: ["ignore", "ignore", "inherit"] },
    );
    const manifest = JSON.parse(readFileSync(path.join(dl, "manifest.json"), "utf8"));
    if (manifest.version !== version)
      throw new Error(`${repo} v${version}'s manifest says ${String(manifest.version)}.`);
    if (plugins.some((p) => p.id === manifest.id))
      throw new Error(`${manifest.id} is named twice in plugins.json.`);
    const file = `${manifest.id}-${manifest.version}.mjs`;
    copyFileSync(path.join(dl, file), path.join(out, file));
    const sha256 = createHash("sha256")
      .update(readFileSync(path.join(out, file)))
      .digest("hex");
    plugins.push({ ...manifest, file, sha256 });
  }
  const index = Buffer.from(`${JSON.stringify({ plugins }, null, 1)}\n`);
  writeFileSync(path.join(out, "index.json"), index);
  writeFileSync(
    path.join(out, "index.json.sig"),
    sign(null, index, privateKey()).toString("base64"),
  );
  return plugins;
}

const newer = (a, b) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
};

/**
 * What a publish would ship, against the live feed. A version whose file
 * changed is a problem: the site keeps each version's file for good, so Macs
 * would get the old file and refuse it, its hash no longer the one the index names.
 */
export async function plan(built, live = SITE) {
  let index = { plugins: [] };
  try {
    const r = await fetch(`${live}index.json?v=${String(Date.now())}`, { cache: "no-store" });
    if (r.ok) index = await r.json();
  } catch {
    // No feed yet: everything is new.
  }
  const out = { publish: [], same: [], problems: [], dropped: [] };
  for (const p of built) {
    const was = index.plugins.find((x) => x.id === p.id);
    if (!was || newer(p.version, was.version))
      out.publish.push(`${p.id} ${was ? `${was.version} → ` : ""}${p.version}`);
    else if (was.version === p.version && was.sha256 !== p.sha256)
      out.problems.push(
        `${p.id} ${p.version}'s release isn't the file that was published: release a new version.`,
      );
    else if (newer(was.version, p.version))
      out.problems.push(`${p.id} ${was.version} is live, newer than plugins.json's ${p.version}.`);
    else out.same.push(`${p.id} ${p.version}`);
  }
  // A plugin live but no longer named leaves the feed: say so, so it's never by accident.
  for (const was of index.plugins)
    if (!built.some((p) => p.id === was.id)) out.dropped.push(`${was.id} ${was.version}`);
  return out;
}

const sh = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();

const [cmd, arg] = process.argv.slice(2);
if (cmd === "feed") {
  const out = path.resolve(arg ?? path.join(root, ".feed"));
  const plugins = buildFeed(out);
  console.log(`Feed in ${out}: ${plugins.map((p) => `${p.id} ${p.version}`).join(", ")}`);
} else if (cmd === "check" || cmd === "release") {
  if (cmd === "release") {
    if (sh("status", "--porcelain")) throw new Error("Commit or drop your changes first.");
    sh("fetch", "-q", "origin", "main");
    if (sh("rev-parse", "HEAD") !== sh("rev-parse", "origin/main"))
      throw new Error("Publish from main as pushed: pull or push first.");
  }
  const out = mkdtempSync(path.join(tmpdir(), "anur-plugins-"));
  const plugins = buildFeed(out);
  const p = await plan(plugins);
  for (const x of p.problems) console.error(`✗ ${x}`);
  for (const x of p.dropped)
    console.log(`! ${x} is live but not in plugins.json: it leaves the feed.`);
  if (p.problems.length) process.exit(1);
  console.log(
    p.publish.length
      ? `Plugins to publish: ${p.publish.join(", ")}`
      : `Plugins up to date: ${p.same.join(", ")}`,
  );
  if (cmd === "check" || (p.publish.length === 0 && p.dropped.length === 0)) process.exit(0);
  const put = (name, type, cache) =>
    execFileSync(
      "aws",
      [
        "s3",
        "cp",
        path.join(out, name),
        `s3://${BUCKET}/plugins/${name}`,
        "--content-type",
        type,
        "--cache-control",
        cache,
      ],
      { env: AWS, stdio: "inherit" },
    );
  for (const x of plugins) put(x.file, "text/javascript", "public, max-age=31536000, immutable");
  // The index last, so no app hears of a version before its file is there.
  put("index.json.sig", "text/plain", "public, max-age=60");
  put("index.json", "application/json", "public, max-age=60");
  execFileSync(
    "aws",
    [
      "cloudfront",
      "create-invalidation",
      "--distribution-id",
      DISTRIBUTION,
      "--paths",
      "/plugins/index.json",
      "/plugins/index.json.sig",
    ],
    { env: AWS, stdio: "ignore" },
  );
  console.log(`✓ Published ${plugins.map((x) => `${x.id} ${x.version}`).join(", ")}`);
} else {
  console.log("Usage: pnpm feed <dir> | pnpm check | pnpm release");
}
