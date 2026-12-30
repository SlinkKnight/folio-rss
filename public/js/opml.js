// Standard OPML 2.0 Import & Export for RSS Sources

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function exportProfileToOpml(profile) {
  const byCategory = new Map();
  for (const src of profile.sources || []) {
    const cat = src.category || "Geral";
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(src);
  }

  const lines = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<opml version="2.0">`,
    `  <head>`,
    `    <title>Folio RSS — ${escapeXml(profile.name)}</title>`,
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    `  </head>`,
    `  <body>`,
  ];

  for (const [category, sources] of byCategory.entries()) {
    lines.push(`    <outline text="${escapeXml(category)}" title="${escapeXml(category)}">`);
    for (const s of sources) {
      lines.push(
        `      <outline type="rss" text="${escapeXml(s.name)}" title="${escapeXml(s.name)}" xmlUrl="${escapeXml(s.url)}" />`,
      );
    }
    lines.push(`    </outline>`);
  }

  lines.push(`  </body>`, `</opml>`);
  return lines.join("\n");
}

export function parseOpml(xmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "text/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error("Arquivo OPML inválido.");
  }

  const sources = [];
  const seen = new Set();

  function walk(node, currentCategory) {
    const children = Array.from(node.children || []);
    for (const el of children) {
      if (el.tagName.toLowerCase() !== "outline") continue;
      const xmlUrl = el.getAttribute("xmlUrl") || el.getAttribute("xmlurl");
      const title =
        el.getAttribute("title") || el.getAttribute("text") || "Fonte RSS";

      if (xmlUrl) {
        const cleanUrl = xmlUrl.trim();
        if (!seen.has(cleanUrl)) {
          seen.add(cleanUrl);
          sources.push({
            id: `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            name: title.trim().slice(0, 60),
            url: cleanUrl,
            category: currentCategory || "Geral",
            weight: 2,
            enabled: true,
          });
        }
      } else {
        walk(el, title.trim().slice(0, 30) || currentCategory);
      }
    }
  }

  const body = doc.querySelector("body");
  if (body) walk(body, "Geral");
  return sources;
}
