// Builds the site into dist/: copies the hand-made files (index.html, images, prescription, …)
// and generates the treatment, city and hub pages from data/*.json.
//
//   node scripts/build.mjs          build into dist/
//   node scripts/build.mjs --check  only validate the data, write nothing
//
// No dependencies: needs Node 18 or newer.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { treatmentPage, cityPage, treatmentsHub, onlineHub, treatmentUrl, cityUrl } from "./templates.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "dist");
const CHECK_ONLY = process.argv.includes("--check");

// Files and folders in the repo that are NOT part of the website.
const NOT_PUBLIC = new Set([
  ".git", ".github", ".gitignore", ".vercel", "node_modules", "dist", "data", "scripts",
  "sheet-export", "package.json", "package-lock.json", "vercel.json", "README.md",
]);

const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, "data", f), "utf8"));
const ctx = {
  site: read("site.json"),
  treatments: read("treatments.json"),
  cities: read("cities.json"),
  hubs: read("hubs.json"),
  shared: read("shared.json"),
};

// ---------- Validation ----------
const errors = [];
const warnings = [];
const { site, treatments, cities, hubs, shared } = ctx;
const catIds = new Set(site.categories.map((c) => c.id));
const slugs = new Set();

const TREATMENT_FIELDS = ["slug", "name", "category", "online", "title", "meta", "h1", "intro", "what_h", "what", "signs_h", "signs", "approach_h", "approach", "approach_points", "expect_h", "expect", "online_h", "online_text", "faqs", "related"];
const CITY_FIELDS = ["slug", "city", "state", "region", "title", "meta", "h1", "intro", "online_h", "in_person_h", "in_person", "faqs"];

function checkSeo(label, title, meta) {
  if (title && title.length > 60) warnings.push(`${label}: SEO title is ${title.length} characters (aim for 60 or fewer)`);
  if (meta && meta.length > 160) warnings.push(`${label}: meta description is ${meta.length} characters (aim for 155 or fewer)`);
}

for (const t of treatments) {
  const label = `treatment "${t.slug}"`;
  for (const f of TREATMENT_FIELDS) {
    const v = t[f];
    if (v === undefined || v === "" || (Array.isArray(v) && !v.length && f !== "related")) errors.push(`${label}: missing "${f}"`);
  }
  if (slugs.has(t.slug)) errors.push(`${label}: duplicate slug`);
  slugs.add(t.slug);
  if (!catIds.has(t.category)) errors.push(`${label}: unknown category "${t.category}"`);
  if (!["Yes", "Partly", "Clinic only"].includes(t.online)) errors.push(`${label}: online must be Yes, Partly or Clinic only`);
  checkSeo(label, t.title, t.meta);
}
for (const t of treatments) {
  for (const r of t.related || []) if (!slugs.has(r)) errors.push(`treatment "${t.slug}": related page "${r}" does not exist`);
}
const citySlugs = new Set();
for (const c of cities) {
  const label = `city "${c.slug}"`;
  for (const f of CITY_FIELDS) if (!c[f] || (Array.isArray(c[f]) && !c[f].length)) errors.push(`${label}: missing "${f}"`);
  if (citySlugs.has(c.slug)) errors.push(`${label}: duplicate slug`);
  citySlugs.add(c.slug);
  checkSeo(label, c.title, c.meta);
}
checkSeo("treatments hub", hubs.treatments.title, hubs.treatments.meta);
checkSeo("online hub", hubs.online.title, hubs.online.meta);

// The merge gate: real (non-draft) builds may not contain placeholders.
if (!site.draft) {
  const all = JSON.stringify({ treatments, cities, hubs, shared });
  for (const marker of ["[Dummy", "[Please confirm", "[Automatic"]) {
    const n = all.split(marker).length - 1;
    if (n) errors.push(`draft is false but ${n} "${marker}" placeholder(s) are still in data/. Replace them before publishing.`);
  }
  if (!site.lastReviewed) warnings.push('site.json: set "lastReviewed" (YYYY-MM-DD) to the date Dr. Sanchari Pal approved the content');
}
if (!site.clinic.address) warnings.push("site.json: clinic address is empty");

for (const w of warnings) console.warn("warning:", w);
if (errors.length) {
  for (const e of errors) console.error("error:", e);
  console.error(`\n${errors.length} error(s). Build stopped.`);
  process.exit(1);
}
console.log(`Data OK: ${treatments.length} treatments, ${cities.length} cities, ${warnings.length} warning(s). Draft mode: ${site.draft}`);
if (CHECK_ONLY) process.exit(0);

// ---------- Build ----------
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const entry of fs.readdirSync(ROOT)) {
  if (NOT_PUBLIC.has(entry) || entry.startsWith(".")) continue;
  fs.cpSync(path.join(ROOT, entry), path.join(OUT, entry), { recursive: true });
}

const write = (urlPath, html) => {
  const file = path.join(OUT, urlPath, "index.html");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
};

write("/treatments/", treatmentsHub(ctx));
write("/online-gynaecologist-consultation/", onlineHub(ctx));
for (const t of treatments) write(treatmentUrl(t), treatmentPage(ctx, t));
for (const c of cities) write(cityUrl(c), cityPage(ctx, c));

// sitemap.xml: generated pages are only listed once draft is false.
const today = new Date().toISOString().slice(0, 10);
const urls = ["/"];
if (!site.draft) urls.push("/treatments/", ...treatments.map(treatmentUrl), "/online-gynaecologist-consultation/", ...cities.map(cityUrl));
fs.writeFileSync(
  path.join(OUT, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${site.domain}${u}</loc><lastmod>${today}</lastmod></url>`)
    .join("\n")}\n</urlset>\n`
);
// /prescription/ is kept out of search by its X-Robots-Tag header (vercel.json), so it is not blocked here:
// a robots.txt block would stop crawlers from seeing that noindex header.
fs.writeFileSync(path.join(OUT, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${site.domain}/sitemap.xml\n`);

console.log(`Built ${2 + treatments.length + cities.length} pages into dist/`);
