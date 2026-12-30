export interface ParsedFeedItem {
  id: string;
  title: string;
  link: string;
  summary: string;
  publishedAt: string | null;
  author: string | null;
  image: string | null;
  categories: string[];
}

export interface ParsedFeed {
  title: string;
  description: string;
  siteUrl: string | null;
  items: ParsedFeedItem[];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  aacute: "á",
  Aacute: "Á",
  agrave: "à",
  Agrave: "À",
  acirc: "â",
  Acirc: "Â",
  atilde: "ã",
  Atilde: "Ã",
  eacute: "é",
  Eacute: "É",
  ecirc: "ê",
  Ecirc: "Ê",
  iacute: "í",
  Iacute: "Í",
  oacute: "ó",
  Oacute: "Ó",
  ocirc: "ô",
  Ocirc: "Ô",
  otilde: "õ",
  Otilde: "Õ",
  uacute: "ú",
  Uacute: "Ú",
  uuml: "ü",
  Uuml: "Ü",
  ccedil: "ç",
  Ccedil: "Ç",
  ntilde: "ñ",
  Ntilde: "Ñ",
  ordm: "º",
  ordf: "ª",
};

export function decodeEntities(input: string): string {
  if (!input) return "";
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#([0-9]+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&([a-zA-Z]+);/g, (match, name: string) => NAMED_ENTITIES[name] ?? match);
}

function unwrapCdata(raw: string): string {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

function stripHtml(raw: string): string {
  const decodedFirst = decodeEntities(raw);
  const withoutScripts = decodedFirst
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>/gi, " ");
  const stripped = withoutScripts.replace(/<[^>]+>/g, " ");
  return decodeEntities(stripped).replace(/\s+/g, " ").trim();
}

function getTagContent(block: string, tagNames: string[]): string | null {
  for (const tag of tagNames) {
    const escaped = tag.replace(":", "\\:");
    const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
    const match = block.match(regex);
    if (match && match[1] !== undefined) {
      return unwrapCdata(match[1]).trim();
    }
  }
  return null;
}

function getAttribute(tagStr: string, attrName: string): string | null {
  const regex = new RegExp(`${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const match = tagStr.match(regex);
  if (!match) return null;
  return decodeEntities(match[1] ?? match[2] ?? "").trim() || null;
}

function resolveUrl(candidate: string | null, baseUrl: string): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("javascript:")) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, baseUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractImageFromBlock(block: string, rawHtml: string, baseUrl: string): string | null {
  // 1. media:content / media:thumbnail
  const mediaMatches = block.match(/<media:(?:content|thumbnail)\b[^>]*>/gi) ?? [];
  for (const tag of mediaMatches) {
    const url = getAttribute(tag, "url");
    const type = getAttribute(tag, "type") ?? "";
    const medium = getAttribute(tag, "medium") ?? "";
    if (url && (!type || type.startsWith("image/") || medium === "image")) {
      const resolved = resolveUrl(url, baseUrl);
      if (resolved) return resolved;
    }
  }

  // 2. enclosure with image type
  const enclosureMatches = block.match(/<enclosure\b[^>]*>/gi) ?? [];
  for (const tag of enclosureMatches) {
    const url = getAttribute(tag, "url");
    const type = getAttribute(tag, "type") ?? "";
    if (url && (type.startsWith("image/") || /\.(jpg|jpeg|png|webp|avif)(\?|$)/i.test(url))) {
      const resolved = resolveUrl(url, baseUrl);
      if (resolved) return resolved;
    }
  }

  // 3. First <img> inside description/content (supports entity-encoded HTML too)
  const decodedHtml = decodeEntities(rawHtml);
  const imgMatch = decodedHtml.match(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/i);
  if (imgMatch) {
    const src = decodeEntities(imgMatch[1] ?? imgMatch[2] ?? "");
    // Skip tiny tracking pixels
    if (
      src &&
      !/feedburner|doubleclick|pixel|1x1|gravatar\.com\/avatar/i.test(src)
    ) {
      const resolved = resolveUrl(src, baseUrl);
      if (resolved) return resolved;
    }
  }

  return null;
}

function parseDate(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  const timestamp = Date.parse(cleaned);
  if (Number.isNaN(timestamp)) return null;
  return new Date(timestamp).toISOString();
}

function extractCategories(block: string): string[] {
  const categories = new Set<string>();
  const tagRegex = /<category\b([^>]*)>([\s\S]*?)<\/category>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(block)) !== null) {
    const text = stripHtml(unwrapCdata(match[2] ?? ""));
    if (text && text.length <= 40) categories.add(text);
  }
  const selfClosingRegex = /<category\b([^>]*)\/>/gi;
  while ((match = selfClosingRegex.exec(block)) !== null) {
    const term = getAttribute(match[1] ?? "", "label") ?? getAttribute(match[1] ?? "", "term");
    if (term && term.length <= 40) categories.add(term);
  }
  return Array.from(categories).slice(0, 5);
}

function extractAtomLink(block: string, baseUrl: string): string | null {
  const linkTags = block.match(/<link\b[^>]*>/gi) ?? [];
  let fallback: string | null = null;
  for (const tag of linkTags) {
    const href = getAttribute(tag, "href");
    if (!href) continue;
    const rel = (getAttribute(tag, "rel") ?? "alternate").toLowerCase();
    const resolved = resolveUrl(href, baseUrl);
    if (!resolved) continue;
    if (rel === "alternate") return resolved;
    if (!fallback && rel !== "self" && rel !== "hub") fallback = resolved;
  }
  return fallback;
}

function simpleHash(str: string): string {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function parseFeedXml(xml: string, feedUrl: string): ParsedFeed {
  const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);

  if (isAtom) {
    const headerEnd = xml.search(/<entry[\s>]/i);
    const header = headerEnd > 0 ? xml.slice(0, headerEnd) : xml;
    const title = stripHtml(getTagContent(header, ["title"]) ?? "") || new URL(feedUrl).hostname;
    const description = stripHtml(getTagContent(header, ["subtitle", "tagline"]) ?? "");
    const siteUrl = extractAtomLink(header, feedUrl);

    const items: ParsedFeedItem[] = [];
    const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
    let match: RegExpExecArray | null;
    while ((match = entryRegex.exec(xml)) !== null && items.length < 40) {
      const block = match[1] ?? "";
      const rawTitle = getTagContent(block, ["title"]);
      const itemTitle = stripHtml(rawTitle ?? "");
      if (!itemTitle) continue;

      const link = extractAtomLink(block, feedUrl) ?? feedUrl;
      const rawBody = getTagContent(block, ["summary", "content"]) ?? "";
      const summary = stripHtml(rawBody).slice(0, 320);
      const publishedAt = parseDate(
        getTagContent(block, ["published", "updated", "dc:date"]),
      );
      const authorBlock = getTagContent(block, ["author"]) ?? "";
      const author =
        stripHtml(getTagContent(authorBlock, ["name"]) ?? authorBlock) || null;
      const image = extractImageFromBlock(block, rawBody, link);
      const categories = extractCategories(block);
      const rawId = getTagContent(block, ["id"]) ?? link;

      items.push({
        id: simpleHash(`${feedUrl}|${rawId}|${itemTitle}`),
        title: itemTitle,
        link,
        summary,
        publishedAt,
        author: author ? author.slice(0, 80) : null,
        image,
        categories,
      });
    }

    return { title, description, siteUrl, items };
  }

  // RSS 2.0 / RDF 1.0
  const channelHeaderEnd = xml.search(/<item[\s>]/i);
  const header = channelHeaderEnd > 0 ? xml.slice(0, channelHeaderEnd) : xml;
  const title = stripHtml(getTagContent(header, ["title"]) ?? "") || new URL(feedUrl).hostname;
  const description = stripHtml(getTagContent(header, ["description"]) ?? "");
  const rawSiteLink = getTagContent(header, ["link"]);
  const siteUrl = resolveUrl(rawSiteLink ? stripHtml(rawSiteLink) : null, feedUrl);

  const items: ParsedFeedItem[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null && items.length < 40) {
    const block = match[1] ?? "";
    const itemTitle = stripHtml(getTagContent(block, ["title"]) ?? "");
    if (!itemTitle) continue;

    const rawLink = getTagContent(block, ["link", "guid"]);
    const link = resolveUrl(rawLink ? stripHtml(rawLink) : null, feedUrl) ?? feedUrl;
    const rawDesc = getTagContent(block, ["description"]) ?? "";
    const rawContent = getTagContent(block, ["content:encoded", "content"]) ?? "";
    const summarySource = rawDesc.length >= 40 ? rawDesc : rawContent || rawDesc;
    const summary = stripHtml(summarySource).slice(0, 320);
    const publishedAt = parseDate(
      getTagContent(block, ["pubDate", "dc:date", "published", "updated"]),
    );
    const author =
      stripHtml(getTagContent(block, ["dc:creator", "author", "creator"]) ?? "") || null;
    const image = extractImageFromBlock(block, `${rawDesc} ${rawContent}`, link);
    const categories = extractCategories(block);
    const rawId = getTagContent(block, ["guid"]) ?? link;

    items.push({
      id: simpleHash(`${feedUrl}|${rawId}|${itemTitle}`),
      title: itemTitle,
      link,
      summary,
      publishedAt,
      author: author ? author.slice(0, 80) : null,
      image,
      categories,
    });
  }

  return { title, description, siteUrl, items };
}

export interface DiscoveredFeed {
  url: string;
  title: string;
  type: string;
}

export function discoverFeedsFromHtml(html: string, pageUrl: string): DiscoveredFeed[] {
  const results: DiscoveredFeed[] = [];
  const seen = new Set<string>();
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];

  for (const tag of linkTags) {
    const rel = (getAttribute(tag, "rel") ?? "").toLowerCase();
    const type = (getAttribute(tag, "type") ?? "").toLowerCase();
    if (!rel.includes("alternate")) continue;
    if (
      !type.includes("rss") &&
      !type.includes("atom") &&
      !type.includes("xml")
    ) {
      continue;
    }
    const href = getAttribute(tag, "href");
    const resolved = resolveUrl(href, pageUrl);
    if (!resolved || seen.has(resolved)) continue;
    seen.add(resolved);
    results.push({
      url: resolved,
      title: getAttribute(tag, "title") ?? new URL(resolved).hostname,
      type,
    });
  }
  return results;
}
