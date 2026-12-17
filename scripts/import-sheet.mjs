// Imports reviewed content from the Google review sheet into data/*.json.
//
// Run by hand when reviewed pages are ready. Either name the pages, or take those marked "Approved":
//   node scripts/import-sheet.mjs --dir sheet-export --only ivf-icsi,pcos-management --mark-reviewed
//   node scripts/import-sheet.mjs --dir sheet-export --approved-pages
// --dir is a folder with one CSV per tab (File → Download → CSV), named after the tab, e.g. Treatments.csv.
// --sheet <google-sheet-id> reads the sheet directly instead, if it is shared as "Anyone with the link: Viewer".
//
// How a page counts as approved:
//   • Treatment, city and hub pages: Status = "Approved" on the page's row in the Page index tab.
//   • Shared blocks: every row in the Shared blocks tab has Status = "Approved".
// Approved pages are imported in full and marked "reviewed": true, so the next build publishes them.
// Pages that are not approved are left exactly as they are in data/.
//
// Cell text: Dr. Sanchari's edit column is used when filled in, otherwise the Draft content column
// (where she has been editing directly). data/corrections.json holds typo fixes made after her
// review; a fix is applied only while the sheet cell still has the exact text it was made for,
// so any later edit of hers wins.
//
// Other options:
//   --only <ids>      import only these pages (treatment slugs, city-<slug>, hub-treatments, hub-online, shared)
//   --mark-reviewed   with --only: also mark those pages reviewed
//   --report <file>   write a Markdown summary (for a pull request description)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const SHEET = arg("--sheet");
const DIR = arg("--dir");
const APPROVED_PAGES = args.includes("--approved-pages");
const ONLY_ARG = arg("--only");
const REPORT = arg("--report");
let MARK_REVIEWED = args.includes("--mark-reviewed") || APPROVED_PAGES;
if (!SHEET && !DIR) {
  console.error("Usage: node scripts/import-sheet.mjs (--sheet <id> | --dir <folder>) (--approved-pages | --only <ids> [--mark-reviewed]) [--report <file>]");
  process.exit(1);
}
if (!APPROVED_PAGES && !ONLY_ARG) {
  console.error("Say which pages to import: --approved-pages, or --only <ids>.");
  process.exit(1);
}

// ---------- Reading the sheet ----------
function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function loadTab(name) {
  let text;
  if (DIR) {
    const file = path.join(DIR, `${name}.csv`);
    if (!fs.existsSync(file)) { console.warn(`skip: ${file} not found`); return []; }
    text = fs.readFileSync(file, "utf8");
  } else {
    const url = `https://docs.google.com/spreadsheets/d/${SHEET}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(name)}`;
    const res = await fetch(url);
    const body = await res.text();
    if (!res.ok || body.trimStart().startsWith("<")) throw new Error(`Could not read tab "${name}". Is the sheet shared as "Anyone with the link: Viewer"?`);
    text = body;
  }
  const [header = [], ...rows] = parseCSV(text);
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const save = (f, obj) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(obj, null, 2) + "\n");
const treatments = read("treatments.json");
const cities = read("cities.json");
const hubs = read("hubs.json");
const shared = read("shared.json");
const corrections = fs.existsSync(path.join(DATA, "corrections.json")) ? read("corrections.json") : {};

const tabs = {
  index: await loadTab("Page index"),
  treatments: await loadTab("Treatments"),
  cities: await loadTab("City pages"),
  hubs: await loadTab("Hub pages"),
  shared: await loadTab("Shared blocks"),
};

// ---------- Which pages to import ----------
function pageIdFromUrl(url) {
  let m;
  if ((m = url.match(/^\/treatments\/([^/]+)\/$/))) return m[1];
  if ((m = url.match(/^\/online-gynaecologist-consultation\/([^/]+)\/$/))) return `city-${m[1]}`;
  if (url === "/treatments/") return "hub-treatments";
  if (url === "/online-gynaecologist-consultation/") return "hub-online";
  return null;
}

let wanted;
if (APPROVED_PAGES) {
  wanted = new Set(tabs.index.filter((r) => r["Status"] === "Approved").map((r) => pageIdFromUrl(r["URL"])).filter(Boolean));
  const sharedRows = tabs.shared.filter((r) => (r["Field ID"] || "").startsWith("shared."));
  if (sharedRows.length && sharedRows.every((r) => r["Status"] === "Approved")) wanted.add("shared");
} else {
  wanted = new Set(ONLY_ARG.split(",").map((x) => x.trim()).filter(Boolean));
}

// ---------- Applying cells ----------
const stats = { fields: 0, corrected: 0, unknown: [], notes: [] };
const touched = new Set();
const LIST_FIELDS = new Set(["signs", "approach_points", "expect", "keywords", "what_online", "how_it_works"]);
const lines = (v) => v.split("\n").map((l) => l.replace(/^\s*(?:[•\-*]|\d+[.)])\s*/, "").trim()).filter(Boolean);
const norm = (s) => String(s).replace(/\r/g, "").trim();

function cellValue(row) {
  const id = row["Field ID"];
  const editKey = Object.keys(row).find((k) => k.startsWith("Dr. Sanchari's edit"));
  let value = (editKey && row[editKey]) || row["Draft content"] || "";
  const fix = corrections[id];
  if (fix && norm(fix.from) === norm(value)) { value = fix.to; stats.corrected++; }
  else if (fix) stats.notes.push(`${id}: the sheet text changed after a typo fix was saved, so the sheet's new text is used. Check it.`);
  return value;
}

function apply(target, key, value, label) {
  const faq = key.match(/^faq(\d+)_(q|a)$/);
  if (faq) {
    target.faqs = target.faqs || [];
    const i = Number(faq[1]) - 1;
    target.faqs[i] = target.faqs[i] || { q: "", a: "" };
    target.faqs[i][faq[2]] = value;
  } else if (LIST_FIELDS.has(key)) {
    target[key] = lines(value);
  } else if (key === "related") {
    target.related = lines(value).map((name) => {
      const key = name.toLowerCase().trim();
      const t = treatments.find((x) => x.name.toLowerCase() === key || x.slug === key || (x.aliases || []).some((a) => a.toLowerCase() === key));
      if (!t) stats.notes.push(`${label}: related topic "${name}" has no page, so it is not linked.`);
      return t?.slug;
    }).filter(Boolean);
  } else {
    target[key] = value;
  }
}

function importRows(rows, resolve) {
  // Start each wanted page's FAQs fresh, so FAQs removed in the sheet disappear from the page too.
  const cleared = new Set();
  for (const row of rows) {
    const id = row["Field ID"];
    if (!id || !id.includes(".")) continue; // page header rows
    const pageId = id.slice(0, id.indexOf("."));
    const key = id.slice(id.indexOf(".") + 1);
    if (!wanted.has(pageId) || ["url", "online_list", "shared"].includes(key)) continue;
    const target = resolve(pageId, key);
    if (!target) { stats.unknown.push(id); continue; }
    if (/^faq\d+_/.test(key) && !cleared.has(pageId)) { target.obj.faqs = []; cleared.add(pageId); }
    apply(target.obj, target.key ?? key, cellValue(row), id);
    touched.add(pageId);
    stats.fields++;
  }
}

const CAT_KEYS = { cat_pregnancy: "pregnancy", cat_fertility: "fertility", cat_gynae: "gynae", cat_scans: "scans", cat_contraception: "contraception", cat_womens: "womens-health" };
const BADGES = { online_badge_yes: "Yes", online_badge_partly: "Partly", online_badge_clinic: "Clinic only" };

importRows(tabs.treatments, (pid) => { const t = treatments.find((x) => x.slug === pid); return t && { obj: t }; });
importRows(tabs.cities, (pid) => { const c = cities.find((x) => `city-${x.slug}` === pid); return c && { obj: c }; });
importRows(tabs.hubs, (pid, key) => {
  if (pid === "hub-treatments") {
    if (CAT_KEYS[key]) { hubs.treatments.categories = hubs.treatments.categories || {}; return { obj: hubs.treatments.categories, key: CAT_KEYS[key] }; }
    return { obj: hubs.treatments };
  }
  if (pid === "hub-online") return { obj: hubs.online };
});
importRows(tabs.shared, (pid, key) => {
  if (pid !== "shared") return;
  if (BADGES[key]) { shared.online_badge = shared.online_badge || {}; return { obj: shared.online_badge, key: BADGES[key] }; }
  return { obj: shared };
});

// Page index: her decision on whether each treatment can be done by phone.
for (const row of tabs.index) {
  if (row["Page type"] !== "Treatment") continue;
  const slug = pageIdFromUrl(row["URL"]);
  const t = treatments.find((x) => x.slug === slug);
  if (!t || !wanted.has(slug)) continue;
  const decision = row["Your decision"] || row["Can be done by phone? (my suggestion)"];
  if (["Yes", "Partly", "Clinic only"].includes(decision)) t.online = decision;
  if (row["Why"]) t.onlineNote = row["Why"];
}

// Mark imported pages reviewed. Pages already reviewed stay reviewed.
const newlyReviewed = [];
if (MARK_REVIEWED) {
  const mark = (obj, id) => { if (touched.has(id)) { if (obj.reviewed !== true) newlyReviewed.push(id); obj.reviewed = true; } };
  treatments.forEach((t) => mark(t, t.slug));
  cities.forEach((c) => mark(c, `city-${c.slug}`));
  mark(hubs.treatments, "hub-treatments");
  mark(hubs.online, "hub-online");
  mark(shared, "shared");
}

for (const x of [...treatments, ...cities, hubs.online]) if (x.faqs) x.faqs = x.faqs.filter((f) => f && f.q && f.a);

// ---------- Simple proofreading checks on imported text ----------
const issues = [];
function proofread(label, text) {
  if (typeof text !== "string") return;
  if (/[a-z]\.[A-Z][a-z]/.test(text)) issues.push(`${label}: missing space after a full stop`);
  if (/ {2,}/.test(text)) issues.push(`${label}: double space`);
  if (/\s[,.;:]/.test(text)) issues.push(`${label}: space before punctuation`);
  if (/`|�/.test(text)) issues.push(`${label}: stray character`);
  if (text.trim().length < 3) issues.push(`${label}: nearly empty`);
}
function walk(label, v) {
  if (Array.isArray(v)) v.forEach((x, i) => walk(`${label}[${i + 1}]`, x));
  else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => walk(`${label}.${k}`, x));
  else proofread(label, v);
}
for (const t of treatments) if (touched.has(t.slug)) {
  walk(t.slug, { intro: t.intro, what: t.what, signs: t.signs, approach: t.approach, approach_points: t.approach_points, expect: t.expect, online_text: t.online_text, faqs: t.faqs });
  if (t.title.length > 60) issues.push(`${t.slug}: SEO title is ${t.title.length} characters (max 60)`);
  if (t.meta.length > 160) issues.push(`${t.slug}: meta description is ${t.meta.length} characters (max 155)`);
}

save("treatments.json", treatments);
save("cities.json", cities);
save("hubs.json", hubs);
save("shared.json", shared);

// ---------- Summary ----------
const summary = [
  `Pages imported: ${touched.size ? [...touched].join(", ") : "none"}`,
  `Newly approved: ${newlyReviewed.length ? newlyReviewed.join(", ") : "none"}`,
  `Fields: ${stats.fields}, typo fixes applied: ${stats.corrected}`,
];
console.log(summary.join("\n"));
for (const n of [...stats.notes, ...issues]) console.warn("check:", n);
if (stats.unknown.length) console.warn("not matched:", stats.unknown.join(", "));

if (REPORT) {
  const md = [
    "## Content imported from the review sheet",
    "",
    newlyReviewed.length ? `**Newly approved pages (will be published when this is merged):**\n${newlyReviewed.map((p) => `- ${p}`).join("\n")}` : "No newly approved pages; text of already-approved pages was updated.",
    "",
    `Pages imported: ${[...touched].join(", ") || "none"}`,
    "",
    stats.notes.length || issues.length ? `### Please check\n${[...stats.notes, ...issues].map((x) => `- ${x}`).join("\n")}` : "No proofreading issues found.",
    "",
    "Fix anything listed above in the Google Sheet (column C or the edit column), then import again.",
  ].join("\n");
  fs.writeFileSync(REPORT, md + "\n");
}
