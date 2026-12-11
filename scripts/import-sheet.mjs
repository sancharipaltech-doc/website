// Imports the reviewed content from the Google Sheet into data/*.json.
//
// Option A: straight from Google (the sheet must be shared as "Anyone with the link: Viewer"):
//   node scripts/import-sheet.mjs --sheet <google-sheet-id>
// Option B: from CSV files downloaded from the sheet (File → Download → CSV, one per tab),
// saved with the tab name, e.g. sheet-export/Treatments.csv:
//   node scripts/import-sheet.mjs --dir sheet-export
//
// Add --approved-only to take only rows whose Status is "Approved" (other rows keep their current value).
// Add --only <ids> to import only some pages: comma-separated treatment slugs, city-<slug>,
// hub-treatments, hub-online or shared. Example: --only high-risk-pregnancy,ivf-icsi,shared
// Add --mark-reviewed to mark the imported pages as reviewed (they can then be published).
// For every row, Dr. Sanchari's edit is used when filled in; otherwise the draft content.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const SHEET = arg("--sheet");
const DIR = arg("--dir");
const APPROVED_ONLY = args.includes("--approved-only");
const ONLY = arg("--only") ? new Set(arg("--only").split(",").map((x) => x.trim()).filter(Boolean)) : null;
const MARK_REVIEWED = args.includes("--mark-reviewed");
const wanted = (pageId) => !ONLY || ONLY.has(pageId);
const touched = new Set();
if (!SHEET && !DIR) {
  console.error("Usage: node scripts/import-sheet.mjs --sheet <id> | --dir <folder> [--approved-only]");
  process.exit(1);
}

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
    const url = `https://docs.google.com/spreadsheets/d/${SHEET}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(name)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not read tab "${name}" (${res.status}). Is the sheet shared as "Anyone with the link"?`);
    text = await res.text();
  }
  const [header, ...rows] = parseCSV(text);
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

// One content row → { id, value } using the edit column when filled in.
function cell(row) {
  const id = row["Field ID"];
  const editKey = Object.keys(row).find((k) => k.startsWith("Dr. Sanchari's edit"));
  const value = (editKey && row[editKey]) || row["Draft content"] || "";
  const status = row["Status"] || "";
  return { id, value, status };
}

const lines = (v) => v.split("\n").map((l) => l.replace(/^\s*(?:[•\-*]|\d+[.)])\s*/, "").trim()).filter(Boolean);
const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const save = (f, obj) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(obj, null, 2) + "\n");

const treatments = read("treatments.json");
const cities = read("cities.json");
const hubs = read("hubs.json");
const shared = read("shared.json");
const stats = { updated: 0, skipped: 0, unknown: [] };

const LIST_FIELDS = new Set(["signs", "approach_points", "expect", "keywords", "what_online", "how_it_works"]);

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
      const t = treatments.find((x) => x.name.toLowerCase() === name.toLowerCase() || x.slug === name);
      if (!t) stats.unknown.push(`${label}: related "${name}" not found`);
      return t?.slug;
    }).filter(Boolean);
  } else {
    target[key] = value;
  }
}

function importRows(rows, resolve) {
  for (const row of rows) {
    const { id, value, status } = cell(row);
    if (!id || !id.includes(".")) continue; // page header rows
    const [pageId, key] = [id.slice(0, id.indexOf(".")), id.slice(id.indexOf(".") + 1)];
    if (["url", "online_list", "shared"].includes(key)) continue; // fixed by the build
    if (!wanted(pageId)) continue;
    if (APPROVED_ONLY && status !== "Approved") { stats.skipped++; continue; }
    const target = resolve(pageId, key);
    if (!target) { stats.unknown.push(id); continue; }
    apply(target.obj, target.key ?? key, value, id);
    touched.add(pageId);
    stats.updated++;
  }
}

const CAT_KEYS = { cat_pregnancy: "pregnancy", cat_fertility: "fertility", cat_gynae: "gynae", cat_scans: "scans", cat_contraception: "contraception", cat_womens: "womens-health" };
const BADGES = { online_badge_yes: "Yes", online_badge_partly: "Partly", online_badge_clinic: "Clinic only" };

importRows(await loadTab("Treatments"), (pid) => {
  const t = treatments.find((x) => x.slug === pid);
  return t && { obj: t };
});
importRows(await loadTab("City pages"), (pid) => {
  const c = cities.find((x) => `city-${x.slug}` === pid);
  return c && { obj: c };
});
importRows(await loadTab("Hub pages"), (pid, key) => {
  if (pid === "hub-treatments") {
    if (CAT_KEYS[key]) { hubs.treatments.categories = hubs.treatments.categories || {}; return { obj: hubs.treatments.categories, key: CAT_KEYS[key] }; }
    return { obj: hubs.treatments };
  }
  if (pid === "hub-online") return { obj: hubs.online };
});
importRows(await loadTab("Shared blocks"), (pid, key) => {
  if (pid !== "shared") return;
  if (BADGES[key]) { shared.online_badge = shared.online_badge || {}; return { obj: shared.online_badge, key: BADGES[key] }; }
  return { obj: shared };
});

// Page index: the doctor's decision on whether each treatment can be done by phone.
for (const row of await loadTab("Page index")) {
  if (row["Page type"] !== "Treatment") continue;
  const t = treatments.find((x) => `/treatments/${x.slug}/` === row["URL"]);
  if (!t) { stats.unknown.push(row["URL"]); continue; }
  if (!wanted(t.slug)) continue;
  if (APPROVED_ONLY && row["Status"] !== "Approved") continue;
  const decision = row["Your decision"] || row["Can be done by phone? (my suggestion)"];
  if (["Yes", "Partly", "Clinic only"].includes(decision)) t.online = decision;
  if (row["Why"]) t.onlineNote = row["Why"];
}

if (MARK_REVIEWED) {
  for (const t of treatments) if (touched.has(t.slug)) t.reviewed = true;
  for (const c of cities) if (touched.has(`city-${c.slug}`)) c.reviewed = true;
  if (touched.has("hub-treatments")) hubs.treatments.reviewed = true;
  if (touched.has("hub-online")) hubs.online.reviewed = true;
  if (touched.has("shared")) shared.reviewed = true;
}

for (const c of cities) c.faqs = (c.faqs || []).filter((f) => f && f.q && f.a);
for (const t of treatments) t.faqs = (t.faqs || []).filter((f) => f && f.q && f.a);
if (hubs.online.faqs) hubs.online.faqs = hubs.online.faqs.filter((f) => f && f.q && f.a);

save("treatments.json", treatments);
save("cities.json", cities);
save("hubs.json", hubs);
save("shared.json", shared);
console.log(`Pages touched: ${[...touched].join(", ")}`);
console.log(`Imported ${stats.updated} fields${APPROVED_ONLY ? `, skipped ${stats.skipped} not yet approved` : ""}.`);
if (stats.unknown.length) console.warn("Not matched:\n  " + stats.unknown.join("\n  "));
console.log("Next: node scripts/build.mjs --check");
