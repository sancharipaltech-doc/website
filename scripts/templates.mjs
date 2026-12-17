// HTML templates for the generated pages. Each function returns a complete HTML document.
// Content comes from data/*.json; nothing here should contain medical wording.

export const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Escape text, then turn any email address into a mailto link.
const rich = (s = "") => esc(s).replace(/[\w.+-]+@[\w-]+\.[\w.]+[A-Za-z]/g, (m) => `<a href="mailto:${m}">${m}</a>`);
// Plain text → paragraphs (blank line or single newline starts a new paragraph).
const paras = (text = "") => String(text).split(/\n+/).filter((p) => p.trim()).map((p) => `<p>${rich(p.trim())}</p>`).join("\n");
const list = (items = []) => `<ul>\n${items.map((i) => `  <li>${rich(i)}</li>`).join("\n")}\n</ul>`;
const steps = (items = []) => `<ol class="steps">\n${items.map((i) => `  <li>${rich(i)}</li>`).join("\n")}\n</ol>`;
const badgeClass = { Yes: "yes", Partly: "partly", "Clinic only": "clinic" };

export const treatmentUrl = (t) => `/treatments/${t.slug}/`;
export const cityUrl = (c) => `/online-gynaecologist-consultation/${c.slug}/`;

function faqBlock(faqs = [], heading = "Frequently asked questions") {
  if (!faqs.length) return "";
  return `<section class="faq" aria-labelledby="faq-h">
  <h2 id="faq-h">${esc(heading)}</h2>
  ${faqs.map((f) => `<details><summary>${esc(f.q)}</summary><div>${paras(f.a)}</div></details>`).join("\n  ")}
</section>`;
}

function breadcrumbs(items) {
  return `<nav class="crumbs container" aria-label="Breadcrumb"><ol>${items
    .map((it, i) => (i < items.length - 1 ? `<li><a href="${it.url}">${esc(it.name)}</a></li>` : `<li aria-current="page">${esc(it.name)}</li>`))
    .join("")}</ol></nav>`;
}

function byline(ctx) {
  const { site, shared } = ctx;
  const date = site.lastReviewed ? new Date(site.lastReviewed + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";
  if (!shared.byline && !date) return "";
  return `<p class="byline">${esc(shared.byline || "")}${shared.byline && date ? " · " : ""}${date ? `Last reviewed ${esc(date)}` : ""}</p>`;
}

function bookingBand(ctx) {
  const { site, shared } = ctx;
  return `<section class="section">
  <div class="container consult-box">
    <div>
      <h2>${esc(shared.cta_heading)}</h2>
      <p>${esc(shared.cta_text)}</p>
    </div>
    <div class="btns">
      <a class="btn" href="${esc(site.topmateUrl)}" target="_blank" rel="noopener">Book on Topmate →</a>
      <a class="btn btn-ghost" href="/#clinic">Visit my clinic</a>
    </div>
  </div>
</section>`;
}

function asideCard(ctx, note) {
  const { site, shared } = ctx;
  return `<aside>
  <div class="aside-card">
    <h3>${esc(shared.cta_heading)}</h3>
    ${note ? `<p>${esc(note)}</p>` : ""}
    <a class="btn" href="${esc(site.topmateUrl)}" target="_blank" rel="noopener">Book a phone consultation</a>
    <a class="btn btn-ghost" href="/#clinic">Visit my clinic</a>
  </div>
</aside>`;
}

function physicianNode(site) {
  const node = {
    "@type": "Physician",
    "@id": `${site.domain}/#physician`,
    name: site.name,
    url: `${site.domain}/`,
    telephone: site.phone,
    medicalSpecialty: ["Obstetric", "Gynecologic"],
    address: { "@type": "PostalAddress", addressLocality: site.clinic.city, addressRegion: site.clinic.region, addressCountry: "IN" },
    sameAs: [site.instagramUrl, site.linkedinUrl, site.googleBusinessUrl].filter(Boolean),
  };
  if (site.email) node.email = site.email;
  if (site.clinic.address) node.address.streetAddress = site.clinic.address;
  if (site.clinic.openingHours) node.openingHours = site.clinic.openingHours;
  return node;
}

function jsonLd(ctx, { url, name, description, crumbs, faqs, about }) {
  const { site } = ctx;
  const page = {
    "@type": "MedicalWebPage",
    "@id": `${site.domain}${url}#webpage`,
    url: `${site.domain}${url}`,
    name,
    description,
    inLanguage: "en-IN",
    reviewedBy: { "@id": `${site.domain}/#physician` },
    breadcrumb: { "@id": `${site.domain}${url}#breadcrumb` },
  };
  if (site.lastReviewed) page.lastReviewed = site.lastReviewed;
  if (about) page.about = about;
  const graph = [
    page,
    physicianNode(site),
    {
      "@type": "BreadcrumbList",
      "@id": `${site.domain}${url}#breadcrumb`,
      itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: `${site.domain}${c.url}` })),
    },
  ];
  if (faqs && faqs.length) {
    graph.push({
      "@type": "FAQPage",
      "@id": `${site.domain}${url}#faq`,
      mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  // Escape "<" so text can never close the script tag.
  return `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>`;
}

export function layout(ctx, { url, title, meta, body, ld, nav, reviewed }) {
  const { site, shared, treatments, cities } = ctx;
  const banner = !site.draft ? "" : reviewed
    ? '<div class="draft-banner">Preview: reviewed content, not published yet.</div>'
    : '<div class="draft-banner">Draft preview with dummy content. Not for publishing.</div>';
  const canonical = `${site.domain}${url}`;
  const byCat = site.categories.map((c) => ({ ...c, items: treatments.filter((t) => t.category === c.id) }));
  return `<!doctype html>
<html lang="en-IN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(meta)}" />
  ${site.draft ? '<meta name="robots" content="noindex, nofollow" />' : '<meta name="robots" content="index, follow" />'}
  <link rel="canonical" href="${canonical}" />
  <meta name="theme-color" content="#fce8ec" />
  <link rel="icon" type="image/jpeg" href="/images/dr-sanchari-pal.jpg" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${esc(site.name)}" />
  <meta property="og:locale" content="en_IN" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(meta)}" />
  <meta property="og:image" content="${site.domain}/images/dr-sanchari-pal-og.webp" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=DM+Serif+Display&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/assets/pages.css" />
  ${ld}
</head>
<body>
  ${banner}
  <header class="site-header">
    <div class="container header-inner">
      <a href="/" class="brand">${esc(site.name)}</a>
      <nav class="nav" aria-label="Main">
        <a href="/#about">About</a>
        <a href="/treatments/"${nav === "treatments" ? ' aria-current="page"' : ""}>Treatments</a>
        ${ctx.publish.onlineHub ? `<a href="/online-gynaecologist-consultation/"${nav === "online" ? ' aria-current="page"' : ""}>Online consultation</a>` : ""}
        <a href="/#clinic">Clinic</a>
      </nav>
      <a class="btn btn-small header-book" href="${esc(site.topmateUrl)}" target="_blank" rel="noopener">Book a Phone Consultation</a>
    </div>
  </header>

  <main>
${body}
  </main>

  <footer class="site-footer">
    <div class="container">
      <div class="footer-cols">
        <div>
          <h3>Treatments</h3>
          <ul>${byCat.filter((c) => c.items.length).map((c) => `<li><a href="/treatments/#${c.id}">${esc(c.name)}</a></li>`).join("")}</ul>
        </div>
        ${cities.length ? `<div class="wide">
          <h3>Online consultation from</h3>
          <ul>${cities.map((c) => `<li><a href="${cityUrl(c)}">${esc(c.city)}</a></li>`).join("")}</ul>
        </div>` : ""}
        <div>
          <h3>${esc(site.name)}</h3>
          <ul>
            <li><a href="/">Home</a></li>
            <li><a href="/#about">About me</a></li>
            <li><a href="/#clinic">Visit my clinic</a></li>
            <li><a href="${esc(site.topmateUrl)}" target="_blank" rel="noopener">Book a phone consultation</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-base">
        <div class="socials">
          <a class="social" href="${esc(site.instagramUrl)}" target="_blank" rel="noopener">Instagram</a>
          <a class="social" href="${esc(site.linkedinUrl)}" target="_blank" rel="noopener">LinkedIn</a>
        </div>
        <p>© ${new Date().getFullYear()} ${esc(site.name)}</p>
        <p class="small">${esc(shared.disclaimer)}</p>
      </div>
    </div>
  </footer>

  <a class="sticky-cta" href="${esc(site.topmateUrl)}" target="_blank" rel="noopener">Book a phone consultation</a>
</body>
</html>
`;
}

// ---------- Treatment page ----------
export function treatmentPage(ctx, t) {
  const { site, shared, treatments } = ctx;
  const cat = site.categories.find((c) => c.id === t.category);
  const url = treatmentUrl(t);
  const crumbs = [
    { name: "Home", url: "/" },
    { name: "Treatments", url: "/treatments/" },
    { name: t.name, url },
  ];
  const related = t.related.map((s) => treatments.find((x) => x.slug === s)).filter(Boolean);
  const pcpndt = site.pcpndtCategories.includes(t.category) || site.pcpndtSlugs.includes(t.slug);
  const body = `${breadcrumbs(crumbs)}
<section class="page-hero">
  <div class="container">
    <p class="eyebrow">${esc(cat.name)}</p>
    <h1>${esc(t.h1)}</h1>
    <p class="lead">${esc(t.intro)}</p>
    <span class="badge ${badgeClass[t.online]}">${esc(shared.online_badge[t.online])}</span>
    <div class="hero-ctas">
      ${t.online !== "Clinic only" ? `<a class="btn" href="${esc(site.topmateUrl)}" target="_blank" rel="noopener">Book a phone consultation</a>` : ""}
      <a class="btn ${t.online !== "Clinic only" ? "btn-ghost" : ""}" href="/#clinic">Visit my clinic</a>
    </div>
    ${byline(ctx)}
  </div>
</section>

<section class="section section-tint">
  <div class="container layout">
    <article class="article">
      <h2>${esc(t.what_h)}</h2>
      ${paras(t.what)}
      <h2>${esc(t.signs_h)}</h2>
      ${list(t.signs)}
      <h2>${esc(t.approach_h)}</h2>
      ${paras(t.approach)}
      ${list(t.approach_points)}
      <h2>${esc(t.expect_h)}</h2>
      ${steps(t.expect)}
      <h2>${esc(t.online_h)}</h2>
      ${paras(t.online_text)}
      <p class="note">${esc(shared.emergency)}</p>
      ${pcpndt ? `<p class="note">${esc(shared.pcpndt)}</p>` : ""}
    </article>
    ${asideCard(ctx, t.onlineNote)}
  </div>
</section>

<section class="section">
  <div class="container">
    ${faqBlock(t.faqs)}
  </div>
</section>

${related.length ? `<section class="section section-tint">
  <div class="container">
    <h2>Related treatments</h2>
    <div class="grid three">
      ${related.map((r) => `<a class="tcard" href="${treatmentUrl(r)}"><strong>${esc(r.name)}</strong><span class="badge ${badgeClass[r.online]}">${esc(shared.online_badge[r.online])}</span><span class="more">Read more →</span></a>`).join("\n      ")}
    </div>
  </div>
</section>` : ""}

${bookingBand(ctx)}`;
  const ld = jsonLd(ctx, { url, name: t.title, description: t.meta, crumbs, faqs: t.faqs, about: { "@type": t.schemaType, name: t.name } });
  return layout(ctx, { url, title: t.title, meta: t.meta, body, ld, nav: "treatments", reviewed: t.reviewed });
}

// ---------- City page ----------
export function cityPage(ctx, c) {
  const { site, shared, treatments, cities, hubs } = ctx;
  const url = cityUrl(c);
  const crumbs = [
    { name: "Home", url: "/" },
    { name: "Online consultation", url: "/online-gynaecologist-consultation/" },
    { name: c.city, url },
  ];
  const online = treatments.filter((t) => t.online === "Yes" || t.online === "Partly");
  const nearby = cities.filter((x) => x.slug !== c.slug && x.region === c.region).slice(0, 8);
  const body = `${breadcrumbs(crumbs)}
<section class="page-hero">
  <div class="container">
    <p class="eyebrow">Phone consultation · ${esc(c.city)}, ${esc(c.state)}</p>
    <h1>${esc(c.h1)}</h1>
    <p class="lead">${esc(c.intro)}</p>
    <div class="hero-ctas">
      <a class="btn" href="${esc(site.topmateUrl)}" target="_blank" rel="noopener">Book a phone consultation</a>
      <a class="btn btn-ghost" href="/#clinic">Visit my clinic in Mumbai</a>
    </div>
    ${byline(ctx)}
  </div>
</section>

<section class="section section-tint">
  <div class="container">
    <h2>${esc(c.online_h)}</h2>
    ${site.categories
      .map((cat) => ({ cat, items: online.filter((t) => t.category === cat.id) }))
      .filter((g) => g.items.length)
      .map((g) => `<h3>${esc(g.cat.name)}</h3>\n    <ul class="chips">${g.items.map((t) => `<li><a href="${treatmentUrl(t)}">${esc(t.name)}</a></li>`).join("")}</ul>`)
      .join("\n    ")}
  </div>
</section>

<section class="section">
  <div class="container layout">
    <article class="article">
      <h2>${esc(shared.how_it_works_h)}</h2>
      ${steps(shared.how_it_works)}
      ${shared.languages ? `<p class="muted">${esc(shared.languages)}</p>` : ""}
      <h2>${esc(c.in_person_h)}</h2>
      ${paras(c.in_person)}
      <p class="note">${esc(shared.telemedicine_note)}</p>
      <p class="note warn">${esc(shared.emergency)}</p>
    </article>
    ${asideCard(ctx, shared.cta_text)}
  </div>
</section>

<section class="section section-tint">
  <div class="container">
    ${faqBlock(c.faqs)}
  </div>
</section>

${nearby.length ? `<section class="section">
  <div class="container">
    <h2>Also consulting women in</h2>
    <ul class="chips">${nearby.map((x) => `<li><a href="${cityUrl(x)}">${esc(x.city)}</a></li>`).join("")}</ul>
    <p class="small" style="margin-top:14px"><a href="/online-gynaecologist-consultation/">See all cities →</a></p>
  </div>
</section>` : ""}

${bookingBand(ctx)}`;
  const ld = jsonLd(ctx, { url, name: c.title, description: c.meta, crumbs, faqs: c.faqs });
  return layout(ctx, { url, title: c.title, meta: c.meta, body, ld, nav: "online", reviewed: c.reviewed });
}

// ---------- Treatments hub ----------
export function treatmentsHub(ctx) {
  const { site, shared, treatments, hubs } = ctx;
  const h = hubs.treatments;
  const url = "/treatments/";
  const crumbs = [{ name: "Home", url: "/" }, { name: "Treatments", url }];
  const body = `${breadcrumbs(crumbs)}
<section class="page-hero">
  <div class="container">
    <h1>${esc(h.h1)}</h1>
    <p class="lead">${esc(h.intro)}</p>
    <ul class="chips" style="margin-top:20px">${site.categories.filter((c) => treatments.some((t) => t.category === c.id)).map((c) => `<li><a href="#${c.id}">${esc(c.name)}</a></li>`).join("")}</ul>
  </div>
</section>

<section class="section section-tint" style="padding-top:8px">
  <div class="container">
    ${site.categories
      .filter((c) => treatments.some((t) => t.category === c.id))
      .map((c) => {
        const items = treatments.filter((t) => t.category === c.id);
        return `<div class="cat-block" id="${c.id}">
      <h2>${esc(c.name)}</h2>
      <p>${esc(h.categories[c.id] || "")}</p>
      <div class="grid three">
        ${items.map((t) => `<a class="tcard" href="${treatmentUrl(t)}"><strong>${esc(t.name)}</strong><span class="badge ${badgeClass[t.online]}">${esc(shared.online_badge[t.online])}</span><span class="more">Read more →</span></a>`).join("\n        ")}
      </div>
    </div>`;
      })
      .join("\n    ")}
    <p class="lead" style="margin-top:40px">${esc(h.cta)}</p>
  </div>
</section>

${bookingBand(ctx)}`;
  const ld = jsonLd(ctx, { url, name: h.title, description: h.meta, crumbs });
  return layout(ctx, { url, title: h.title, meta: h.meta, body, ld, nav: "treatments", reviewed: h.reviewed });
}

// ---------- Online consultation hub ----------
export function onlineHub(ctx) {
  const { site, shared, treatments, cities, hubs } = ctx;
  const h = hubs.online;
  const url = "/online-gynaecologist-consultation/";
  const crumbs = [{ name: "Home", url: "/" }, { name: "Online consultation", url }];
  const online = treatments.filter((t) => t.online === "Yes" || t.online === "Partly");
  const regions = [...new Set(cities.map((c) => c.region))];
  const body = `${breadcrumbs(crumbs)}
<section class="page-hero">
  <div class="container">
    <p class="eyebrow">Phone consultations across India</p>
    <h1>${esc(h.h1)}</h1>
    <p class="lead">${esc(h.intro)}</p>
    <div class="hero-ctas">
      <a class="btn" href="${esc(site.topmateUrl)}" target="_blank" rel="noopener">Book a phone consultation</a>
    </div>
    ${byline(ctx)}
  </div>
</section>

<section class="section section-tint">
  <div class="container layout">
    <article class="article">
      <h2>${esc(h.what_online_h)}</h2>
      ${list(h.what_online)}
      <h2>${esc(shared.how_it_works_h)}</h2>
      ${steps(shared.how_it_works)}
      <p class="note">${esc(shared.telemedicine_note)}</p>
      <p class="note warn">${esc(shared.emergency)}</p>
    </article>
    ${asideCard(ctx, shared.cta_text)}
  </div>
</section>

<section class="section">
  <div class="container">
    <h2>${esc(h.cities_h)}</h2>
    ${regions
      .map((r) => `<h3>${esc(r)}</h3>\n    <ul class="chips">${cities.filter((c) => c.region === r).map((c) => `<li><a href="${cityUrl(c)}">${esc(c.city)}</a></li>`).join("")}</ul>`)
      .join("\n    ")}
  </div>
</section>

<section class="section section-tint">
  <div class="container">
    <h2>Treatments you can start by phone</h2>
    <ul class="chips">${online.map((t) => `<li><a href="${treatmentUrl(t)}">${esc(t.name)}</a></li>`).join("")}</ul>
  </div>
</section>

<section class="section">
  <div class="container">
    ${faqBlock(h.faqs)}
  </div>
</section>

${bookingBand(ctx)}`;
  const ld = jsonLd(ctx, { url, name: h.title, description: h.meta, crumbs, faqs: h.faqs });
  return layout(ctx, { url, title: h.title, meta: h.meta, body, ld, nav: "online", reviewed: h.reviewed });
}
