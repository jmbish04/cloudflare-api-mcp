#!/usr/bin/env node
// colby-ecosystem: managed script — edit it in jmbish04/colby-ecosystem/templates/scripts/,
// never here. `pull-agents` overwrites this file.
/**
 * make-favicon.mjs — an icon that depicts WHAT THIS PROJECT IS, on a tile whose
 * colours are unique to THIS WORKER.
 *
 * Two halves, two jobs:
 *   - The pictogram says what the project does. A roofing-complaint tracker gets
 *     a hard hat, a budget guardian a shield, a job scout a binoculars. It is
 *     CHOSEN by the agent after reading the project. Never the project's initials
 *     — two letters on a square identify nothing, and the script no longer has a
 *     way to produce them.
 *   - The tile's gradient is DERIVED from the Worker name (hash → hue, second hue,
 *     radius, fill style), so thirty Workers that all picked "database" still
 *     look different, and nobody picks a colour.
 *
 * Pictograms come from Lucide — already the frontend's icon library
 * (components.json "iconLibrary": "lucide"), ISC licensed, pinned below so a
 * regeneration is byte-stable. Custom art is allowed via --icon-file.
 *
 * Usage:
 *   node scripts/make-favicon.mjs --search "roof complaint contractor"   # find candidates
 *   node scripts/make-favicon.mjs --icon hard-hat                        # generate
 *   node scripts/make-favicon.mjs --icon-file art/mark.svg               # custom art
 *   node scripts/make-favicon.mjs                                        # regenerate: reuses
 *                                                                        # the icon recorded in
 *                                                                        # public/favicon.svg
 *   node scripts/make-favicon.mjs --check [dir]                          # exit 1 when the app
 *                                                                        # has no icon of its own
 *   node scripts/make-favicon.mjs --self-check
 *
 * --check is the first line of an app's `build`: an app that a person cannot find in a
 * row of browser tabs is not ready to run. ui_review_gate.py asks it before the first UI
 * edit in an app, and pull-agents reports it in every frontend repo.
 *
 * Name resolution for the palette: --name, wrangler.jsonc, package.json, cwd.
 * --color "#hex" swaps the derived gradient for a flat brand colour.
 *
 * Writes into public/: favicon.svg .ico .png(32), icon-128.png,
 * apple-touch-icon.png(180), logo.svg, og.png. Where each must be wired:
 * "Every Worker ships an icon" in ~/AGENTS-cloudflare-workers.md.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const LUCIDE = "1.44.0"; // bump deliberately; regenerate every project that uses it
const CDN = `https://cdn.jsdelivr.net/npm/lucide-static@${LUCIDE}`;

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith("--")) acc.push([cur.slice(2), arr[i + 1]?.startsWith("--") ? true : (arr[i + 1] ?? true)]);
    return acc;
  }, []),
);

// ---- identity: palette derived from the Worker name -------------------------

function fromConfig(file, strip) {
  if (!existsSync(file)) return null;
  try {
    const raw = readFileSync(file, "utf8");
    // ponytail: wrangler.jsonc allows comments, so strip them before JSON.parse
    const text = strip ? raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1") : raw;
    return JSON.parse(text).name ?? null;
  } catch {
    return null;
  }
}

// FNV-1a. Deterministic, dependency-free, well-spread for short strings.
export function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Stable, distinct palette and geometry for a name. Normalised first, so
 * "Core Guardian", "core-guardian" and "core_guardian" are the same Worker.
 */
export function identity(name) {
  const h = hash(String(name).toLowerCase().replace(/[^a-z0-9]/g, ""));
  const hue = h % 360;
  const hue2 = (hue + 35 + ((h >>> 9) % 110)) % 360;
  return {
    hue,
    from: `hsl(${hue} 72% 56%)`,
    to: `hsl(${hue2} 68% 40%)`,
    radiusRatio: 0.16 + ((h >>> 17) % 20) / 100, // .16–.35
    variant: (h >>> 5) % 3, // 0 linear, 1 diagonal, 2 radial
    angle: (h >>> 21) % 4,
  };
}

// ---- pictogram -------------------------------------------------------------

/** Pull viewBox + inner markup out of an SVG document. */
export function parseSvg(svg) {
  const open = svg.match(/<svg\b[^>]*>/i)?.[0];
  if (!open) throw new Error("not an SVG");
  const viewBox = open.match(/viewBox="([^"]+)"/i)?.[1] ?? "0 0 24 24";
  const inner = svg.slice(svg.indexOf(open) + open.length, svg.lastIndexOf("</svg>")).trim();
  // ponytail: strips <script> and on* handlers from custom art, not a full
  // sanitiser. Icons come from Lucide or from the repo's own designer, never users.
  const clean = inner.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+="[^"]*"/gi, "");
  return { viewBox, inner: clean };
}

/** Compose the tile + pictogram. `stroked` = Lucide line art (recolour to white). */
export function compose({ size, id, name, icon, flat }) {
  const r = Math.round(size * id.radiusRatio);
  const pad = Math.round(size * 0.2);
  const box = size - pad * 2;
  const gid = `g${id.hue}`;
  const [x2, y2] = [["1", "1"], ["1", "0"], ["0", "1"], ["1", "1"]][id.angle];
  const defs = flat
    ? ""
    : id.variant === 2
      ? `<defs><radialGradient id="${gid}" cx="30%" cy="25%"><stop offset="0" stop-color="${id.from}"/><stop offset="1" stop-color="${id.to}"/></radialGradient></defs>`
      : `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${id.from}"/><stop offset="1" stop-color="${id.to}"/></linearGradient></defs>`;
  const art = icon.stroked
    ? `<svg x="${pad}" y="${pad}" width="${box}" height="${box}" viewBox="${icon.viewBox}" fill="none" stroke="#fff" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${icon.inner}</svg>`
    : `<svg x="${pad}" y="${pad}" width="${box}" height="${box}" viewBox="${icon.viewBox}">${icon.inner}</svg>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${name}" data-icon="${icon.ref}">
  ${defs}
  <rect width="${size}" height="${size}" rx="${r}" fill="${flat ?? `url(#${gid})`}"/>
  ${art}
</svg>`;
}

async function lucideTags() {
  const res = await fetch(`${CDN}/tags.json`);
  if (!res.ok) throw new Error(`lucide tags.json: HTTP ${res.status}`);
  return res.json();
}

/** Rank Lucide icons against free-text words describing the project. */
export function rank(tags, query, limit = 15) {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  return Object.entries(tags)
    .map(([name, t]) => {
      // Whole words only: substring matching ranks "baby" for "roof" via "childproof".
      const nameWords = new Set(name.split("-"));
      const tagWords = new Set(t.join(" ").toLowerCase().split(/[^a-z0-9]+/));
      const score = words.reduce((s, w) => s + (nameWords.has(w) ? 3 : tagWords.has(w) ? 1 : 0), 0);
      return { name, score, tags: t.slice(0, 6) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit);
}

async function resolveIcon(outDir) {
  if (typeof args["icon-file"] === "string") {
    const { viewBox, inner } = parseSvg(readFileSync(args["icon-file"], "utf8"));
    return { viewBox, inner, stroked: false, ref: `file:${basename(args["icon-file"])}` };
  }
  let name = typeof args.icon === "string" ? args.icon : null;
  if (!name) {
    // Regeneration: reuse the pictogram recorded in the last favicon.svg.
    const prev = join(outDir, "favicon.svg");
    const rec = existsSync(prev) ? readFileSync(prev, "utf8").match(/data-icon="lucide:([a-z0-9-]+)"/)?.[1] : null;
    if (rec) name = rec;
  }
  if (!name) {
    console.error(`make-favicon: choose a pictogram that depicts what this project DOES.

  Initials are not an icon — this script will not generate them. Read the
  project (README, wrangler.jsonc, what its routes do), then:

    node scripts/make-favicon.mjs --search "<words describing the project>"
    node scripts/make-favicon.mjs --icon <lucide-name>

  Or supply real art:  --icon-file path/to/mark.svg`);
    process.exit(1);
  }
  const res = await fetch(`${CDN}/icons/${name}.svg`);
  if (!res.ok) {
    console.error(`make-favicon: no Lucide icon "${name}" (HTTP ${res.status}). Try --search.`);
    process.exit(1);
  }
  return { ...parseSvg(await res.text()), stroked: true, ref: `lucide:${name}` };
}

// ---- check: does this app have an icon of its own? --------------------------

export const PROBLEMS = {
  "no-icon": "no favicon file. The browser tab shows a blank page",
  "stock-icon": "the favicon is the one the framework ships. Every new app has the same one",
  "inherited-icon": "the favicon was made for another app and copied here",
  "initials-icon": "the favicon is text. Initials do not identify an app; show what it does",
  "icon-not-linked": "no page links the icon, and there is no public/favicon.ico for the browser to find by itself",
  "icon-link-absolute": "the icon link is built from the site URL or from the page URL. It points at localhost, or at a folder with no icon. Write href=\"/favicon.svg\"",
  "no-logo": "no page shows the logo. Put /logo.svg in the header or the sidebar",
};

const ICON_DIRS = ["public", "src/frontend/public", "frontend/static", "static", "app", "src/app"];
const ICON_FILE = /^(favicon|icon)[\w.-]*\.(svg|ico|png)$/;
// Astro's rocket and Vite's lightning bolt, by a path that is in no other icon.
const STOCK = /M50\.4 78\.5a75\.1|M29\.884 6\.146l-13\.142/;
const PAGE_FILE = /\.(astro|tsx|jsx|ts|js|mjs|html|vue|svelte)$/;
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");

function repoName(root) {
  try {
    const url = execFileSync("git", ["-C", root, "remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return url.trim().match(/([^/:]+?)(\.git)?\/?$/)?.[1] ?? null;
  } catch {
    return null; // no git, or no remote: the config is all there is to go by
  }
}

export function appName(root) {
  const name =
    fromConfig(join(root, "wrangler.jsonc"), true) ||
    fromConfig(join(root, "wrangler.json"), true) ||
    fromConfig(join(root, "package.json"), false) ||
    basename(resolve(root));
  // An app that nobody renamed still says it is the template, and would keep its icon.
  return /^core-template/.test(name) ? (repoName(root) ?? name) : name;
}

function* pageFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (/^(node_modules|dist|backend|\..*)$/.test(e.name)) continue;
    if (e.isDirectory()) yield* pageFiles(join(dir, e.name));
    else if (PAGE_FILE.test(e.name)) yield join(dir, e.name);
  }
}

/** The ids in PROBLEMS that are true of the app at `root`. */
export function problems(root) {
  // A browser extension has no tab. Its icons are in the manifest.
  for (const m of ["manifest.json", "public/manifest.json", "src/manifest.json"]) {
    if (existsSync(join(root, m)) && /"manifest_version"/.test(readFileSync(join(root, m), "utf8"))) return [];
  }
  const found = new Set();
  let made = false; // drawn by this script, which records what it drew
  const icons = ICON_DIRS.flatMap((d) =>
    existsSync(join(root, d)) ? readdirSync(join(root, d)).filter((f) => ICON_FILE.test(f)).map((f) => `${d}/${f}`) : [],
  );
  if (!icons.length) return ["no-icon"];
  for (const svg of icons.filter((f) => f.endsWith(".svg"))) {
    const text = readFileSync(join(root, svg), "utf8");
    if (STOCK.test(text)) found.add("stock-icon");
    if (/<text\b[^>]*>\s*[A-Za-z0-9]/.test(text)) found.add("initials-icon"); // an emoji is a picture
    const label = text.match(/aria-label="([^"]*)" data-icon="lucide:/)?.[1];
    if (label === undefined) continue; // art from elsewhere: nothing is claimed about it
    made = true;
    const app = appName(root);
    // layout-template is the app template's own mark. In a new color it is still the template's.
    // A page folder in a bigger repo has a package.json that says "admin" or "client".
    // The repository name is then the name of the app.
    if (![app, repoName(root)].some((n) => n && norm(label) === norm(n)) || (text.includes('"lucide:layout-template"') && !/^core-template/.test(app))) found.add("inherited-icon");
  }

  const next = icons.some((f) => /^(src\/)?app\//.test(f)); // Next.js links these itself
  let linked = next || icons.some((f) => f.endsWith("/favicon.ico"));
  let shown = !made; // an app with its own branding can draw its logo in a component
  const sources = [
    ...["index.html"].map((f) => join(root, f)).filter(existsSync),
    ...["src", "app", "web", "frontend"].map((d) => join(root, d)).filter(existsSync).flatMap((d) => [...pageFiles(d)]),
  ];
  // An app with no build step writes its pages by hand in public/.
  const hand = join(root, "public");
  if (existsSync(hand)) sources.push(...[...pageFiles(hand)].filter((f) => statSync(f).size < 200_000));
  for (const file of sources) {
    const text = readFileSync(file, "utf8");
    if (/rel=["'{`]*(shortcut )?icon\b/.test(text)) linked = true;
    // `new URL("favicon.svg", canonicalURL)`: wrong host in a build with no SITE, wrong
    // folder on every page below the root.
    if (/new URL\(\s*["'`][^"'`]*(favicon|icon)[\w.-]*\.(svg|ico|png)["'`]/.test(text)) found.add("icon-link-absolute");
    if (/(src|icon|logo)\w*\s*[=:]\s*\{?["'`]\/(logo|favicon|icon-128)\.(svg|png)/i.test(text)) shown = true;
  }
  if (!linked) found.add("icon-not-linked");
  if (!shown) found.add("no-logo");
  return Object.keys(PROBLEMS).filter((p) => found.has(p));
}

function report(root) {
  const bad = problems(root);
  if (!bad.length) {
    console.log(`make-favicon: "${appName(root)}" has an icon of its own`);
    return 0;
  }
  console.error(`make-favicon: "${appName(root)}" cannot be told apart from other browser tabs.
${bad.map((p) => `  ${p}: ${PROBLEMS[p]}`).join("\n")}

  Do this before any other work on the app. Do not ask first:
    node scripts/make-favicon.mjs --search "<words for what the app does>"
    node scripts/make-favicon.mjs --icon <lucide-name>
  Already chosen, and only the app's name changed:  node scripts/make-favicon.mjs
  Then link /favicon.ico and /favicon.svg in the page head, and show /logo.svg in the app.`);
  return 1;
}

// ---- self-check (offline) --------------------------------------------------

function selfCheck() {
  const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: ${a} !== ${b}`); };
  const ne = (a, b, m) => { if (a === b) throw new Error(`${m}: both ${a}`); };
  eq(identity("core-guardian").hue, identity("core-guardian").hue, "stable");
  eq(identity("Core Guardian").hue, identity("core-guardian").hue, "case/separator insensitive");
  ne(identity("core-guardian").hue, identity("core-bridge").hue, "distinct per worker");
  ne(identity("9to5").hue, identity("9to5-scout").hue, "sibling workers differ");

  const fixture = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke="currentColor"><path d="M4 15v-3a6 6 0 0 1 6-6"/></svg>';
  const icon = { ...parseSvg(fixture), stroked: true, ref: "lucide:hard-hat" };
  const out = compose({ size: 64, id: identity("roof"), name: "roof", icon, flat: null });
  if (!out.includes('d="M4 15v-3a6 6 0 0 1 6-6"')) throw new Error("pictogram path missing from output");
  if (!out.includes('data-icon="lucide:hard-hat"')) throw new Error("icon choice not recorded");
  if (/<text\b/.test(out)) throw new Error("output contains text — initials are forbidden");
  eq(parseSvg('<svg viewBox="0 0 10 10"><script>x()</script><g onclick="y()"/></svg>').inner, "<g/>", "custom art sanitised");

  const r = rank({ "hard-hat": ["construction", "roof"], "shield": ["security"], "baby": ["childproof"] }, "roof construction");
  eq(r[0].name, "hard-hat", "search ranks a tag match");
  eq(r.some((x) => x.name === "baby"), false, "no substring matches");
  // --check: a complete app passes, and each fault alone is found.
  const svg = compose({ size: 64, id: identity("roof"), name: "roof", icon, flat: null });
  const good = {
    "package.json": '{"name":"roof"}',
    "public/favicon.svg": svg,
    "public/logo.svg": svg,
    "src/head.astro": '<link rel="icon" href="/favicon.svg" type="image/svg+xml" />',
    "src/logo.tsx": '<img src="/logo.svg" alt="" />',
  };
  const check = (change) => {
    const dir = mkdtempSync(join(tmpdir(), "make-favicon-"));
    try {
      for (const [file, text] of Object.entries({ ...good, ...change })) {
        if (text === null) continue;
        mkdirSync(join(dir, file, ".."), { recursive: true });
        writeFileSync(join(dir, file), text);
      }
      return problems(dir).join();
    } finally {
      rmSync(dir, { recursive: true });
    }
  };
  eq(check({}), "", "a complete app");
  eq(check({ "public/favicon.svg": null }), "no-icon", "a logo is not a favicon");
  eq(check({ "public/favicon.svg": '<svg><path d="M50.4 78.5a75.1 75.1 0 0 0-28.5 6.9"/></svg>' }), "stock-icon", "Astro's icon");
  eq(check({ "public/favicon.svg": "<svg><text>RF</text></svg>" }), "initials-icon", "initials");
  eq(check({ "package.json": '{"name":"roof-two"}' }), "inherited-icon", "copied from another app");
  const template = { "package.json": '{"name":"core-template-x"}', "public/favicon.svg": svg.replace('"roof"', '"core-template-x"') };
  const origin = (repo) => ({ ".git/HEAD": "ref: refs/heads/main\n", ".git/objects/x": "", ".git/refs/x": "", ".git/config": `[remote "origin"]\n\turl = git@github.com:me/${repo}.git\n` });
  eq(check({ ...template, ...origin("core-template-x") }), "", "the template has its own icon");
  eq(check({ "public/favicon.svg": svg.replace("lucide:hard-hat", "lucide:layout-template") }), "inherited-icon", "the template's mark in a new color");
  eq(check({ ...template, ...origin("roof") }), "inherited-icon", "an app that still has the template's name");
  eq(check({ "wrangler.jsonc": '{"name":"Roof", // the Worker\n}'.replace(",", ""), "package.json": '{"name":"x"}' }), "", "the Worker's name wins");
  eq(check({ "public/favicon.svg": "<svg><text y='1em'>🪵</text></svg>" }), "", "an emoji is a picture");
  eq(check({ "public/favicon.svg": null, "public/manifest.json": '{"manifest_version":3}' }), "", "an extension has no tab");
  eq(check({ "public/favicon.svg": "<svg><path/></svg>", "src/logo.tsx": "<svg/>", "package.json": '{"name":"x"}' }), "", "real branding is left alone");
  eq(check({ "src/head.astro": "<title>x</title>" }), "icon-not-linked", "no link");
  eq(check({ "src/head.astro": "<title>x</title>", "public/favicon.ico": "x" }), "", "a browser finds /favicon.ico by itself");
  eq(check({ "src/head.astro": '<link rel="icon" href={new URL("favicon.svg", canonicalURL)} />' }), "icon-link-absolute", "the localhost link");
  eq(check({ "src/logo.tsx": "<b>Roof</b>" }), "no-logo", "the logo is in no page");
  const bare = { "src/head.astro": null, "src/logo.tsx": null };
  eq(check({ ...bare, "public/index.html": `${good["src/head.astro"]}${good["src/logo.tsx"]}` }), "", "a page written by hand in public/");
  eq(check({ ...bare, "public/index.html": "<title>x</title>" }), "icon-not-linked,no-logo", "a page in public/ with no icon link");
  eq(check({ "package.json": '{"name":"admin"}', ...origin("roof") }), "", "an icon named after the repository");
  eq(check({ "package.json": '{"name":"admin"}', ...origin("other") }), "inherited-icon", "an icon of another repository");

  console.log("self-check ok");
}

// ---- CLI -------------------------------------------------------------------

const isCli = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (isCli) {
  if (args["self-check"]) {
    selfCheck();
    process.exit(0);
  }
  if (args.check) process.exit(report(typeof args.check === "string" ? args.check : "."));
  if (typeof args.search === "string") {
    const hits = rank(await lucideTags(), args.search);
    if (!hits.length) console.log("no matches — try broader words (what the project does, not its name)");
    for (const h of hits) console.log(`${h.name.padEnd(28)} ${h.tags.join(", ")}`);
    console.log(`\nPreview: https://lucide.dev/icons/<name>   Then: --icon <name>`);
    process.exit(0);
  }

  const name = (typeof args.name === "string" && args.name) || appName(process.cwd());
  const id = identity(name);
  const flat = typeof args.color === "string" ? args.color : null;
  const outDir = join(process.cwd(), "public");
  mkdirSync(outDir, { recursive: true });

  const icon = await resolveIcon(outDir);
  writeFileSync(join(outDir, "favicon.svg"), compose({ size: 64, id, name, icon, flat }));
  writeFileSync(join(outDir, "logo.svg"), compose({ size: 256, id, name, icon, flat }));
  console.log(`✅ public/favicon.svg, public/logo.svg — "${name}": ${icon.ref} on hue ${id.hue}${flat ? ` (flat ${flat})` : ""}`);

  // Raster versions. Required: older browsers need favicon.ico, and the MCP
  // `icons` spec only makes image/png and image/jpeg mandatory for clients.
  // ponytail: shells out to sharp-cli rather than embedding a rasterizer. Needs
  // network on first run; on failure you get the commands to run yourself.
  const raster = [
    ["favicon.png", 32],
    ["icon-128.png", 128], // MCP icons[] — same-origin https, served unauthenticated
    ["apple-touch-icon.png", 180],
    ["og.png", 1200],
  ];
  try {
    for (const [file, size] of raster) {
      execFileSync(
        "npx",
        ["-y", "sharp-cli", "-i", join(outDir, "logo.svg"), "-o", join(outDir, file), "resize", String(size), String(size)],
        { stdio: "ignore" },
      );
    }
    const ico = execFileSync("npx", ["-y", "png-to-ico", join(outDir, "favicon.png")], { maxBuffer: 8 * 1024 * 1024 });
    writeFileSync(join(outDir, "favicon.ico"), ico);
    console.log(`✅ ${raster.map(([f]) => f).join(", ")}, favicon.ico`);
  } catch (err) {
    console.error(`\n⚠️  Raster generation failed (${err.message.split("\n")[0]}). Run by hand:
  npx -y sharp-cli -i public/logo.svg -o public/favicon.png resize 32 32
  npx -y sharp-cli -i public/logo.svg -o public/icon-128.png resize 128 128
  npx -y sharp-cli -i public/logo.svg -o public/apple-touch-icon.png resize 180 180
  npx -y png-to-ico public/favicon.png > public/favicon.ico
An app with no favicon.ico and no PNG icon is not finished.`);
    process.exitCode = 1;
  }
}
