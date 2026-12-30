import {
  discoverFeedsFromHtml,
  parseFeedXml,
  type DiscoveredFeed,
  type ParsedFeed,
} from "./rss-parser";
import { STATIC_ASSETS } from "./static-assets";

const MAX_FEED_BYTES = 2 * 1024 * 1024; // 2 MB cap to prevent unbounded buffering
const MAX_HTML_BYTES = 512 * 1024; // 512 KB cap for feed discovery
const FETCH_TIMEOUT_MS = 8500;
const EDGE_CACHE_TTL_SECONDS = 600; // 10 minutes
const MAX_BATCH_URLS = 30;

const USER_AGENT =
  "FolioRSS/1.0 (+https://folio.local; Personal Editorial Reader)";

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return true;
  }

  // Block private IPv4 ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  // Block private IPv6 prefixes
  if (host.includes(":") && /^(fc|fd|fe80|::1)/i.test(host)) {
    return true;
  }

  return false;
}

function validateExternalUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (isBlockedHost(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          total += remaining;
        }
        await reader.cancel();
        break;
      }

      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  // Detect charset from content-type if ISO-8859-1 / windows-1252, fallback to UTF-8
  const contentType = response.headers.get("content-type") ?? "";
  const charsetMatch = contentType.match(/charset=([^\s;]+)/i);
  const charset = charsetMatch?.[1]?.replace(/["']/g, "").toLowerCase() ?? "utf-8";

  try {
    return new TextDecoder(charset).decode(merged);
  } catch {
    return new TextDecoder("utf-8").decode(merged);
  }
}

interface FeedFetchResult {
  url: string;
  ok: boolean;
  cached: boolean;
  latencyMs: number;
  feed?: ParsedFeed;
  error?: string;
}

async function fetchAndParseFeed(
  feedUrl: string,
  ctx: ExecutionContext,
  forceRefresh = false,
): Promise<FeedFetchResult> {
  const startedAt = Date.now();
  const validUrl = validateExternalUrl(feedUrl);
  if (!validUrl) {
    return {
      url: feedUrl,
      ok: false,
      cached: false,
      latencyMs: Date.now() - startedAt,
      error: "URL inválida ou bloqueada.",
    };
  }

  const cache = caches.default;
  const cacheKey = new Request(
    `https://folio-cache.internal/rss?url=${encodeURIComponent(validUrl.toString())}`,
  );

  if (!forceRefresh) {
    const cachedRes = await cache.match(cacheKey);
    if (cachedRes) {
      const feed = (await cachedRes.json()) as ParsedFeed;
      return {
        url: validUrl.toString(),
        ok: true,
        cached: true,
        latencyMs: Date.now() - startedAt,
        feed,
      };
    }
  }

  try {
    const upstream = await fetch(validUrl.toString(), {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent": USER_AGENT,
        Accept:
          "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5",
      },
    });

    if (!upstream.ok) {
      return {
        url: validUrl.toString(),
        ok: false,
        cached: false,
        latencyMs: Date.now() - startedAt,
        error: `HTTP ${upstream.status}`,
      };
    }

    const xml = await readBoundedText(upstream, MAX_FEED_BYTES);
    if (!/<(rss|feed|rdf:RDF|channel|item|entry)[\s>]/i.test(xml)) {
      return {
        url: validUrl.toString(),
        ok: false,
        cached: false,
        latencyMs: Date.now() - startedAt,
        error: "O endereço não retornou um feed RSS/Atom válido.",
      };
    }

    const feed = parseFeedXml(xml, validUrl.toString());
    const responseToCache = new Response(JSON.stringify(feed), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
      },
    });
    ctx.waitUntil(cache.put(cacheKey, responseToCache));

    return {
      url: validUrl.toString(),
      ok: true,
      cached: false,
      latencyMs: Date.now() - startedAt,
      feed,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao buscar feed";
    return {
      url: validUrl.toString(),
      ok: false,
      cached: false,
      latencyMs: Date.now() - startedAt,
      error: message.includes("Timeout") || message.includes("aborted")
        ? "Tempo esgotado"
        : message,
    };
  }
}

async function handleDiscover(rawUrl: string): Promise<Response> {
  const normalized = /^https?:\/\//i.test(rawUrl.trim())
    ? rawUrl.trim()
    : `https://${rawUrl.trim()}`;
  const validUrl = validateExternalUrl(normalized);
  if (!validUrl) {
    return jsonResponse({ ok: false, error: "URL inválida." }, 400);
  }

  try {
    const upstream = await fetch(validUrl.toString(), {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent": USER_AGENT,
        Accept:
          "application/rss+xml, application/atom+xml, text/html, application/xml;q=0.9, */*;q=0.5",
      },
    });

    if (!upstream.ok) {
      return jsonResponse(
        { ok: false, error: `Site retornou HTTP ${upstream.status}` },
        502,
      );
    }

    const body = await readBoundedText(upstream, MAX_HTML_BYTES);

    // Already a direct RSS/Atom feed?
    if (/<(rss|feed|rdf:RDF)[\s>]/i.test(body.slice(0, 2000))) {
      const parsed = parseFeedXml(body, validUrl.toString());
      const feeds: DiscoveredFeed[] = [
        {
          url: validUrl.toString(),
          title: parsed.title,
          type: "application/rss+xml",
        },
      ];
      return jsonResponse({ ok: true, feeds });
    }

    const discovered = discoverFeedsFromHtml(body, upstream.url || validUrl.toString());
    return jsonResponse({ ok: true, feeds: discovered });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao inspecionar site";
    return jsonResponse({ ok: false, error: message }, 502);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Health check
    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse({ ok: true, service: "folio-rss", time: new Date().toISOString() });
    }

    // Single RSS feed fetch
    if (url.pathname === "/api/rss" && request.method === "GET") {
      const target = url.searchParams.get("url");
      if (!target) {
        return jsonResponse({ ok: false, error: "Parâmetro 'url' é obrigatório." }, 400);
      }
      const forceRefresh = url.searchParams.get("refresh") === "1";
      const result = await fetchAndParseFeed(target, ctx, forceRefresh);
      console.log(
        JSON.stringify({
          event: "rss_fetch",
          ok: result.ok,
          cached: result.cached,
          latencyMs: result.latencyMs,
          items: result.feed?.items.length ?? 0,
        }),
      );
      return jsonResponse(result, result.ok ? 200 : 502, {
        "Cache-Control": forceRefresh
          ? "no-store"
          : `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
      });
    }

    // Batch RSS feed fetch
    if (url.pathname === "/api/rss/batch" && request.method === "POST") {
      let payload: { urls?: unknown; refresh?: unknown };
      try {
        payload = (await request.json()) as { urls?: unknown; refresh?: unknown };
      } catch {
        return jsonResponse({ ok: false, error: "JSON inválido." }, 400);
      }

      if (!Array.isArray(payload.urls) || payload.urls.length === 0) {
        return jsonResponse({ ok: false, error: "Lista 'urls' vazia." }, 400);
      }

      const uniqueUrls = Array.from(
        new Set(
          payload.urls
            .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
            .slice(0, MAX_BATCH_URLS),
        ),
      );

      const forceRefresh = payload.refresh === true;
      const startedAt = Date.now();
      const results = await Promise.all(
        uniqueUrls.map((feedUrl) => fetchAndParseFeed(feedUrl, ctx, forceRefresh)),
      );

      console.log(
        JSON.stringify({
          event: "rss_batch",
          count: uniqueUrls.length,
          succeeded: results.filter((r) => r.ok).length,
          cached: results.filter((r) => r.cached).length,
          latencyMs: Date.now() - startedAt,
        }),
      );

      return jsonResponse({
        ok: true,
        fetchedAt: new Date().toISOString(),
        results,
      });
    }

    // Auto-discover RSS feeds from a website URL
    if (url.pathname === "/api/discover" && request.method === "GET") {
      const target = url.searchParams.get("url");
      if (!target) {
        return jsonResponse({ ok: false, error: "Parâmetro 'url' é obrigatório." }, 400);
      }
      return handleDiscover(target);
    }

    // Serve inlined PWA static assets
    if (request.method === "GET" || request.method === "HEAD") {
      const asset = STATIC_ASSETS[url.pathname] ?? STATIC_ASSETS["/"];
      if (asset) {
        const isHtml = asset.contentType.startsWith("text/html");
        return new Response(request.method === "HEAD" ? null : asset.body, {
          status: 200,
          headers: {
            "Content-Type": asset.contentType,
            "Cache-Control": isHtml
              ? "public, max-age=60"
              : "public, max-age=3600",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
    }

    return new Response("Not Found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
