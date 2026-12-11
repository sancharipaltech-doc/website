# drsancharipal.com

The website of Dr. Sanchari Pal: a hand-made homepage plus generated pages for each treatment and for phone consultations by city.

## What's where

| Path | What it is |
|---|---|
| `index.html` | Homepage (edited by hand, as before) |
| `prescription/` | Prescription page (kept out of search by `vercel.json`) |
| `images/` | Photos |
| `data/` | Content of the generated pages (JSON) |
| `scripts/templates.mjs` | Layout of the generated pages |
| `assets/pages.css` | Styles of the generated pages |
| `scripts/build.mjs` | Builds the whole site into `dist/` |
| `scripts/import-sheet.mjs` | Copies reviewed content from the Google Sheet into `data/` |

## Generated pages

- `/treatments/`: hub listing all treatments by category
- `/treatments/<slug>/`: 36 treatment pages
- `/online-gynaecologist-consultation/`: hub for phone consultations
- `/online-gynaecologist-consultation/<city>/`: 30 city pages
- `sitemap.xml` and `robots.txt`

Vercel runs `node scripts/build.mjs` on every push (see `vercel.json`) and serves `dist/`. There are no dependencies to install.

## Publishing page by page

Each page in `data/` can carry `"reviewed": true`. With `"draft": false`, the build publishes **only reviewed pages**: the hubs, footer, related links and sitemap list only those, and the rest are left out. So reviewed pages can go live while others are still being written.

Before anything goes live, `data/shared.json` (text used on every page) and the treatments hub in `data/hubs.json` must also be `"reviewed": true`.

## Draft mode (the safety switch)

`data/site.json` has `"draft": true`. While it is true:

- every generated page has `noindex` and a dark "Draft preview" banner;
- the generated pages are left out of `sitemap.xml`.

When `"draft"` is set to `false`, the build **fails** if any page being published still contains placeholder text such as `[Dummy]` or `[Please confirm]`. The same check runs on every pull request (`.github/workflows/check.yml`).

## Updating content from the review sheet

The Google Sheet "Dr Sanchari Pal – New website pages for review" is the source of the page text. Updates are done by hand, when asked; nothing syncs automatically.

**Dr. Sanchari's part, for each page:** edit the text in the Treatments (or City pages) tab, directly in column C or in the yellow edit column. Marking the page's **Status** as **Approved** in the **Page index** tab is optional but helps keep track of what is done.

**To bring reviewed pages into the site:**
1. Download the sheet as .xlsx (or each tab as CSV) into `sheet-export/`, one CSV per tab named after the tab, e.g. `sheet-export/Treatments.csv`.
2. Import the pages that are ready, either by name or by their Approved status:
   ```
   node scripts/import-sheet.mjs --dir sheet-export --only ivf-icsi,pcos-management --mark-reviewed
   node scripts/import-sheet.mjs --dir sheet-export --approved-pages
   ```
   The import prints the pages it updated and any likely typos (missing spaces, stray characters, long titles).
3. `node scripts/build.mjs --check`, then commit and open a pull request. Merging publishes the pages.

**Typo fixes:** fixes made in the repo after her review are kept in `data/corrections.json`. Each is applied only while the sheet cell still has the exact text it was made for; if she edits that cell again, her new text wins and the import says so. The tidier option is to correct the sheet itself.

## Preview locally

```
node scripts/build.mjs
python3 -m http.server 8080 --directory dist
```
Then open http://localhost:8080/treatments/.

## Adding a page

- **Treatment:** add an entry to `data/treatments.json` (copy an existing one, give it a new `slug`), and add its rows to the review sheet.
- **City:** add an entry to `data/cities.json`.

The footer, hubs, related links and sitemap update automatically.
