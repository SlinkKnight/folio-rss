// Multi-user local store (zero backend, 100% private on device)

const STORAGE_KEY = "folio_rss_state_v1";
const CACHE_KEY = "folio_rss_feed_cache_v1";

export const DEFAULT_SOURCES_MAIN = [
  {
    id: "src-g1",
    name: "G1",
    url: "https://g1.globo.com/rss/g1/",
    category: "Brasil",
    weight: 3,
    enabled: true,
  },
  {
    id: "src-agencia-brasil",
    name: "Agência Brasil",
    url: "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml",
    category: "Brasil",
    weight: 3,
    enabled: true,
  },
  {
    id: "src-bbc-br",
    name: "BBC News Brasil",
    url: "https://feeds.bbci.co.uk/portuguese/rss.xml",
    category: "Brasil",
    weight: 3,
    enabled: true,
  },
  {
    id: "src-infomoney",
    name: "InfoMoney",
    url: "https://www.infomoney.com.br/feed/",
    category: "Economia",
    weight: 2,
    enabled: true,
  },
  {
    id: "src-tecnoblog",
    name: "Tecnoblog",
    url: "https://tecnoblog.net/feed/",
    category: "Tecnologia",
    weight: 3,
    enabled: true,
  },
  {
    id: "src-hn",
    name: "Hacker News",
    url: "https://hnrss.org/frontpage",
    category: "Tecnologia",
    weight: 2,
    enabled: true,
  },
  {
    id: "src-verge",
    name: "The Verge",
    url: "https://www.theverge.com/rss/index.xml",
    category: "Tecnologia",
    weight: 2,
    enabled: true,
  },
  {
    id: "src-bbc-world",
    name: "BBC World",
    url: "https://feeds.bbci.co.uk/news/world/rss.xml",
    category: "Mundo",
    weight: 2,
    enabled: true,
  },
  {
    id: "src-guardian",
    name: "The Guardian",
    url: "https://www.theguardian.com/world/rss",
    category: "Mundo",
    weight: 2,
    enabled: true,
  },
];

export const DEFAULT_SOURCES_TECH = [
  {
    id: "src-t-tecnoblog",
    name: "Tecnoblog",
    url: "https://tecnoblog.net/feed/",
    category: "Tecnologia",
    weight: 3,
    enabled: true,
  },
  {
    id: "src-t-hn",
    name: "Hacker News",
    url: "https://hnrss.org/frontpage",
    category: "Engenharia",
    weight: 3,
    enabled: true,
  },
  {
    id: "src-t-ars",
    name: "Ars Technica",
    url: "https://feeds.arstechnica.com/arstechnica/index",
    category: "Tecnologia",
    weight: 3,
    enabled: true,
  },
  {
    id: "src-t-verge",
    name: "The Verge",
    url: "https://www.theverge.com/rss/index.xml",
    category: "Tecnologia",
    weight: 2,
    enabled: true,
  },
  {
    id: "src-t-mit",
    name: "MIT Tech Review",
    url: "https://www.technologyreview.com/feed/",
    category: "Ciência & IA",
    weight: 3,
    enabled: true,
  },
];

export function makeInitials(name) {
  const parts = String(name || "U").trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function createProfile(name, sources = [], boostKeywords = []) {
  return {
    id: `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || "Novo Perfil",
    initials: makeInitials(name),
    sources: structuredClone(sources),
    boostKeywords: [...boostKeywords],
    muteKeywords: [],
    tuning: {
      corroboration: 1.0,
      recency: 1.0,
      personalization: 1.0,
      halfLifeHours: 14,
    },
    affinities: {},
    readIds: [],
    savedItems: [],
    feedback: {},
  };
}

export const DEFAULT_MUTE_KEYWORDS = [
  "mega da virada",
  "mega-sena",
  "mega sena",
  "lotofácil",
  "lotomania",
  "quina",
  "timemania",
  "dupla sena",
  "loteca",
  "dia de sorte",
  "super sete",
  "loteria",
  "loterias",
  "lotérica",
  "lotéricas",
  "bolão",
  "bolões",
];

function createInitialState() {
  const localProfile = createProfile(
    "Meu Perfil",
    DEFAULT_SOURCES_MAIN,
    ["inteligência artificial", "economia", "brasil"],
  );
  localProfile.id = "prof-local";
  localProfile.muteKeywords = [...DEFAULT_MUTE_KEYWORDS];

  return {
    version: 3,
    activeProfileId: localProfile.id,
    settings: {
      theme: "paper-white",
      einkMode: false,
      hideRead: false,
      fontSize: "normal",
    },
    profiles: [localProfile],
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialState();
      saveState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
      const initial = createInitialState();
      saveState(initial);
      return initial;
    }
    let dirty = false;
    // Enforce single profile per machine: keep only the active profile
    if (parsed.profiles.length > 1) {
      const active =
        parsed.profiles.find((p) => p.id === parsed.activeProfileId) ||
        parsed.profiles[0];
      parsed.profiles = [active];
      parsed.activeProfileId = active.id;
      dirty = true;
    }
    // Migrate v1/v2 -> v3: add default lottery mute keywords once
    if ((parsed.version || 1) < 3) {
      const profile = parsed.profiles[0];
      const existing = new Set((profile.muteKeywords || []).map((k) => k.toLowerCase()));
      profile.muteKeywords = [...(profile.muteKeywords || [])];
      for (const kw of DEFAULT_MUTE_KEYWORDS) {
        if (!existing.has(kw.toLowerCase())) {
          profile.muteKeywords.push(kw);
        }
      }
      parsed.version = 3;
      dirty = true;
    }
    if (dirty) saveState(parsed);
    return parsed;
  } catch {
    return createInitialState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn("Falha ao salvar estado local:", err);
  }
}

export function getActiveProfile(state) {
  return (
    state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0]
  );
}

export function loadFeedCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export function saveFeedCache(cache) {
  try {
    // Keep cache compact (max 35 feeds, max 35 items each)
    const entries = Object.entries(cache).slice(-35);
    const trimmed = {};
    for (const [url, data] of entries) {
      trimmed[url] = {
        ...data,
        items: Array.isArray(data.items) ? data.items.slice(0, 35) : [],
      };
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors on cache
  }
}

function decayAffinityMap(map, factor = 0.94) {
  if (!map) return;
  for (const key of Object.keys(map)) {
    const next = map[key] * factor;
    if (Math.abs(next) < 0.08) delete map[key];
    else map[key] = Number(next.toFixed(2));
  }
}

export function updateProfileAffinities(profile, tokens, delta, meta = {}) {
  if (!profile.affinities) profile.affinities = {};
  if (!profile.categoryAffinities) profile.categoryAffinities = {};
  if (!profile.sourceAffinities) profile.sourceAffinities = {};

  // Volatile decay: older tastes fade slightly on every new interaction
  decayAffinityMap(profile.affinities, 0.94);
  decayAffinityMap(profile.categoryAffinities, 0.95);
  decayAffinityMap(profile.sourceAffinities, 0.95);

  for (const token of tokens) {
    if (!token || token.length < 3) continue;
    const prev = profile.affinities[token] || 0;
    const next = Math.max(-28, Math.min(36, prev + delta));
    if (Math.abs(next) < 0.08) {
      delete profile.affinities[token];
    } else {
      profile.affinities[token] = Number(next.toFixed(2));
    }
  }

  // Bigrams carry higher topic precision
  if (Array.isArray(meta.bigrams)) {
    for (const bg of meta.bigrams.slice(0, 6)) {
      const prev = profile.affinities[bg] || 0;
      const next = Math.max(-30, Math.min(40, prev + delta * 1.35));
      if (Math.abs(next) < 0.08) delete profile.affinities[bg];
      else profile.affinities[bg] = Number(next.toFixed(2));
    }
  }

  if (meta.category) {
    const catKey = String(meta.category).trim().toLowerCase();
    if (catKey && catKey !== "geral") {
      const prev = profile.categoryAffinities[catKey] || 0;
      const next = Math.max(-22, Math.min(28, prev + delta * 0.72));
      if (Math.abs(next) < 0.08) delete profile.categoryAffinities[catKey];
      else profile.categoryAffinities[catKey] = Number(next.toFixed(2));
    }
  }

  if (meta.sourceId) {
    const prev = profile.sourceAffinities[meta.sourceId] || 0;
    const next = Math.max(-20, Math.min(24, prev + delta * 0.6));
    if (Math.abs(next) < 0.08) delete profile.sourceAffinities[meta.sourceId];
    else profile.sourceAffinities[meta.sourceId] = Number(next.toFixed(2));
  }

  // Cap to top 220 strongest affinity tokens
  const keys = Object.keys(profile.affinities);
  if (keys.length > 220) {
    const sorted = keys.sort(
      (a, b) => Math.abs(profile.affinities[b]) - Math.abs(profile.affinities[a]),
    );
    const kept = {};
    for (const k of sorted.slice(0, 180)) {
      kept[k] = profile.affinities[k];
    }
    profile.affinities = kept;
  }
}

export function markItemRead(profile, itemId, tokens = [], meta = {}) {
  if (!profile.readIds.includes(itemId)) {
    profile.readIds.push(itemId);
    if (profile.readIds.length > 800) {
      profile.readIds = profile.readIds.slice(-650);
    }
    updateProfileAffinities(profile, tokens.slice(0, 10), 2.4, meta);
  }
}

export function toggleSaveItem(profile, item, tokens = [], meta = {}) {
  const idx = profile.savedItems.findIndex((s) => s.id === item.id);
  if (idx >= 0) {
    profile.savedItems.splice(idx, 1);
    return false;
  }
  profile.savedItems.unshift({
    id: item.id,
    title: item.title,
    link: item.link,
    summary: item.summary,
    sourceName: item.sourceName,
    category: item.sourceCategory || item.category,
    publishedAt: item.publishedAt,
    savedAt: new Date().toISOString(),
  });
  updateProfileAffinities(profile, tokens.slice(0, 12), 4.8, meta);
  return true;
}

export function setItemFeedback(profile, itemId, direction, tokens = [], meta = {}) {
  const prev = profile.feedback[itemId];
  if (prev === direction) {
    delete profile.feedback[itemId];
    updateProfileAffinities(
      profile,
      tokens.slice(0, 12),
      direction === "up" ? -5.0 : 5.0,
      meta,
    );
    return null;
  }
  profile.feedback[itemId] = direction;
  const delta = direction === "up" ? 7.0 : -8.5;
  updateProfileAffinities(profile, tokens.slice(0, 12), delta, meta);
  return direction;
}
