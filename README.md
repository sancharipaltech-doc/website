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

1. Make sure the Google Sheet "Dr Sanchari Pal – New website pages for review" is shared as **Anyone with the link: Viewer** (or download each tab as CSV into `sheet-export/`).
2. Run one of:
   ```
   node scripts/import-sheet.mjs --sheet <google-sheet-id> --approved-only
   node scripts/import-sheet.mjs --dir sheet-export --approved-only
   ```
   For each row, Dr. Sanchari's edit is used when filled in, otherwise the draft text. `--approved-only` takes only rows marked **Approved**.
   To import only some pages, add `--only` with their IDs (treatment slugs, `city-<slug>`, `hub-treatments`, `hub-online`, `shared`), and `--mark-reviewed` to mark them ready to publish:
   ```
   node scripts/import-sheet.mjs --sheet <id> --only high-risk-pregnancy,ivf-icsi --mark-reviewed
   ```
3. Check: `node scripts/build.mjs --check`
4. When everything is approved: set `"draft": false` and `"lastReviewed"` in `data/site.json`, fill in the clinic address, then build and commit.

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
