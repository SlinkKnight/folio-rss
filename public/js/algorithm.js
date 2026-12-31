// Editorial Ranking & Story Clustering Engine (Google News style, 100% client-side)

const STOPWORDS = new Set([
  // PT-BR
  "a", "o", "as", "os", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das",
  "em", "no", "na", "nos", "nas", "por", "para", "pra", "com", "sem", "sob", "sobre",
  "entre", "ate", "apos", "antes", "contra", "desde", "durante", "que", "quem", "qual",
  "quais", "onde", "como", "quando", "porque", "mas", "mais", "menos", "muito", "muita",
  "muitos", "muitas", "pouco", "todo", "toda", "todos", "todas", "outro", "outra",
  "outros", "outras", "mesmo", "mesma", "este", "esta", "estes", "estas", "esse", "essa",
  "esses", "essas", "aquele", "aquela", "isso", "isto", "aquilo", "ele", "ela", "eles",
  "elas", "seu", "sua", "seus", "suas", "nosso", "nossa", "ser", "esta", "estao", "foi",
  "foram", "era", "eram", "sera", "serao", "ter", "tem", "tinha", "teve", "pode", "podem",
  "vai", "vao", "diz", "dizem", "disse", "afirma", "segundo", "apos", "ja", "ainda",
  "tambem", "so", "apenas", "nao", "sim", "ao", "aos", "pelo", "pela", "pelos", "pelas",
  "num", "numa", "se", "ou", "e", "eh", "ha", "sao", "fazer", "faz", "fez", "novo", "nova",
  "novos", "novas", "ano", "anos", "dia", "dias", "hoje", "ontem", "agora", "veja", "saiba",
  // EN
  "the", "and", "for", "that", "this", "with", "from", "are", "was", "were", "have",
  "has", "had", "not", "but", "you", "your", "can", "will", "just", "about", "into",
  "over", "after", "before", "more", "most", "some", "than", "then", "they", "their",
  "them", "what", "when", "where", "which", "who", "why", "how", "all", "any", "new",
  "out", "its", "it", "one", "two", "says", "said", "now", "via", "off", "get", "gets",
]);

export function normalizeText(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function extractTokens(text) {
  const clean = normalizeText(text).replace(/[^a-z0-9\s]/g, " ");
  const raw = clean.split(/\s+/).filter(Boolean);
  const tokens = [];
  for (const word of raw) {
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    if (/^\d+$/.test(word) && word.length < 4) continue;
    tokens.push(word);
  }
  return tokens;
}

function extractBigrams(tokens) {
  const bigrams = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

// Extract capitalized proper nouns / entities from original title (e.g. "Petrobras", "Trump", "OpenAI")
function extractEntities(rawTitle) {
  const words = String(rawTitle || "")
    .replace(/[“”"'()[\]:;,.!?—–]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const entities = new Set();
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // Skip first word unless all-caps acronym or clearly proper noun length >= 4
    const isAcronym = /^[A-Z0-9]{2,6}$/.test(w);
    const isCapitalized = /^[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][a-záàâãéêíóôõúç]{2,}/.test(w);
    if (isAcronym || (isCapitalized && i > 0)) {
      const norm = normalizeText(w);
      if (norm.length >= 2 && !STOPWORDS.has(norm)) {
        entities.add(norm);
      }
    }
  }
  return entities;
}

export function normalizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const stripParams = [
      "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
      "fbclid", "gclid", "ref", "source", "rss", "ocid",
    ];
    for (const p of stripParams) u.searchParams.delete(p);
    u.hash = "";
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}${u.search}`;
  } catch {
    return String(rawUrl || "").trim().toLowerCase();
  }
}

function setIntersectionSize(a, b) {
  let count = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of smaller) {
    if (larger.has(item)) count++;
  }
  return count;
}

function computeStorySimilarity(itemA, itemB) {
  // Never cluster articles from the exact same source into "multi-source coverage"
  if (itemA.sourceId === itemB.sourceId) return 0;

  // Must be within 48 hours of each other
  const timeDiffHours = Math.abs(itemA.publishedMs - itemB.publishedMs) / 3_600_000;
  if (timeDiffHours > 48) return 0;

  const titleOverlap = setIntersectionSize(itemA.titleTokenSet, itemB.titleTokenSet);
  if (titleOverlap < 2) return 0;

  const titleUnion = itemA.titleTokenSet.size + itemB.titleTokenSet.size - titleOverlap;
  const titleJaccard = titleUnion > 0 ? titleOverlap / titleUnion : 0;

  const bigramOverlap = setIntersectionSize(itemA.bigramSet, itemB.bigramSet);
  const entityOverlap = setIntersectionSize(itemA.entitySet, itemB.entitySet);

  // Combined similarity heuristic tuned for PT-BR & EN news headlines
  let sim = titleJaccard;
  if (bigramOverlap >= 1) sim += 0.16;
  if (bigramOverlap >= 2) sim += 0.14;
  if (entityOverlap >= 1 && titleOverlap >= 2) sim += 0.12;
  if (entityOverlap >= 2) sim += 0.16;

  return Math.min(1, sim);
}

/**
 * Prepares raw items, deduplicates exact links, and clusters multi-source stories.
 */
export function buildClusters(rawItems) {
  const seenUrls = new Set();
  const seenTitles = new Set();
  const now = Date.now();
  const prepared = [];

  for (const item of rawItems) {
    const normLink = normalizeUrl(item.link);
    const normTitle = normalizeText(item.title).replace(/[^a-z0-9]/g, "");
    if (!normTitle || seenUrls.has(normLink) || seenTitles.has(normTitle)) {
      continue;
    }
    seenUrls.add(normLink);
    seenTitles.add(normTitle);

    const parsedMs = item.publishedAt ? Date.parse(item.publishedAt) : NaN;
    // Clamp future dates to now; missing dates default to 18h ago
    const publishedMs = Number.isNaN(parsedMs)
      ? now - 18 * 3_600_000
      : Math.min(now, parsedMs);

    const titleTokens = extractTokens(item.title);
    const summaryTokens = extractTokens(item.summary || "").slice(0, 24);
    const allTokens = Array.from(new Set([...titleTokens, ...summaryTokens]));

    prepared.push({
      ...item,
      publishedMs,
      titleTokens,
      allTokens,
      titleTokenSet: new Set(titleTokens),
      bigramSet: new Set(extractBigrams(titleTokens)),
      entitySet: extractEntities(item.title),
    });
  }

  // Sort newest first before greedy clustering
  prepared.sort((a, b) => b.publishedMs - a.publishedMs);

  const clusters = [];
  for (const item of prepared) {
    let bestCluster = null;
    let bestSim = 0;

    for (const cluster of clusters) {
      // Compare against lead and first related item
      const sim = computeStorySimilarity(item, cluster.lead);
      if (sim >= 0.34 && sim > bestSim) {
        bestSim = sim;
        bestCluster = cluster;
      }
    }

    if (bestCluster) {
      // Avoid adding duplicate source to same cluster
      const hasSource =
        bestCluster.lead.sourceId === item.sourceId ||
        bestCluster.related.some((r) => r.sourceId === item.sourceId);
      if (!hasSource) {
        bestCluster.related.push(item);
        // Promote better lead if higher source weight or has image + summary
        const currentLeadQuality =
          bestCluster.lead.sourceWeight * 10 +
          (bestCluster.lead.image ? 4 : 0) +
          (bestCluster.lead.summary ? 3 : 0);
        const candidateQuality =
          item.sourceWeight * 10 + (item.image ? 4 : 0) + (item.summary ? 3 : 0);
        if (candidateQuality > currentLeadQuality + 2) {
          bestCluster.related.push(bestCluster.lead);
          bestCluster.lead = item;
          bestCluster.related = bestCluster.related.filter((r) => r.id !== item.id);
        }
      }
    } else {
      clusters.push({
        id: item.id,
        lead: item,
        related: [],
      });
    }
  }

  return clusters;
}

function matchesKeyword(normalizedText, normalizedKw) {
  if (!normalizedKw) return false;
  const escaped = normalizedKw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`);
  return re.test(normalizedText);
}

/**
 * Ranks clusters for a specific user profile.
 * mode: "for-you" (personalized) | "top" (editorial importance) | "latest" (chronological)
 */
export function rankClusters(clusters, profile, mode = "for-you") {
  const now = Date.now();
  const tuning = profile.tuning || {
    corroboration: 1.0,
    recency: 1.0,
    personalization: 1.0,
    halfLifeHours: 14,
  };
  const boostList = (profile.boostKeywords || [])
    .map((k) => normalizeText(k).trim())
    .filter(Boolean);
  const muteList = (profile.muteKeywords || [])
    .map((k) => normalizeText(k).trim())
    .filter(Boolean);
  const readSet = new Set(profile.readIds || []);
  const affinities = profile.affinities || {};
  const categoryAffinities = profile.categoryAffinities || {};
  const sourceAffinities = profile.sourceAffinities || {};
  const feedback = profile.feedback || {};

  const ranked = [];

  for (const cluster of clusters) {
    const lead = cluster.lead;
    const allClusterItems = [lead, ...cluster.related];
    const combinedText = normalizeText(
      allClusterItems.map((i) => `${i.title} ${i.summary || ""}`).join(" "),
    );

    // Check muted keywords
    const matchedMute = muteList.find((kw) => matchesKeyword(combinedText, kw));
    if (matchedMute) {
      continue; // Hard-filter muted topics for this user
    }

    const sourceCount = allClusterItems.length;
    const newestMs = Math.max(...allClusterItems.map((i) => i.publishedMs));
    const ageHours = Math.max(0.05, (now - newestMs) / 3_600_000);

    // 1. Corroboration score (multi-source importance, 0..38)
    const rawCorroboration =
      sourceCount <= 1
        ? 0
        : sourceCount === 2
          ? 22
          : sourceCount === 3
            ? 32
            : 38;
    const corroborationPts = rawCorroboration * (tuning.corroboration ?? 1.0);

    // 2. Recency score (exponential gravity decay, 0..32)
    const halfLife = Math.max(3, tuning.halfLifeHours || 14);
    const breakingBonus = ageHours < 1.5 ? 4 : 0;
    const recencyPts =
      (28 * Math.pow(0.5, ageHours / halfLife) + breakingBonus) *
      (tuning.recency ?? 1.0);

    // 3. Source priority weight (4..14)
    const maxWeight = Math.max(...allClusterItems.map((i) => i.sourceWeight || 2));
    const sourcePts = maxWeight === 3 ? 14 : maxWeight === 2 ? 9 : 4;

    // 4. Personalization (volatile: explicit boost + tokens + bigrams + category + source)
    let boostPts = 0;
    const matchedBoosts = [];
    for (const kw of boostList) {
      if (matchesKeyword(combinedText, kw)) {
        matchedBoosts.push(kw);
        boostPts += 18;
      }
    }
    boostPts = Math.min(36, boostPts);

    let tokenAffinityRaw = 0;
    for (const token of lead.allTokens) {
      if (affinities[token]) {
        tokenAffinityRaw += affinities[token];
      }
    }
    if (lead.bigramSet) {
      for (const bg of lead.bigramSet) {
        if (affinities[bg]) {
          tokenAffinityRaw += affinities[bg] * 1.6;
        }
      }
    }

    const catKey = String(lead.sourceCategory || "").trim().toLowerCase();
    const catAff = categoryAffinities[catKey] || 0;
    const srcAff = sourceAffinities[lead.sourceId] || 0;

    const combinedAffinity = tokenAffinityRaw * 1.7 + catAff * 1.15 + srcAff * 1.0;
    const affinityPts = Math.max(-42, Math.min(48, combinedAffinity));

    const directFeedback = feedback[lead.id];
    const feedbackPts = directFeedback === "up" ? 22 : directFeedback === "down" ? -42 : 0;

    const persMult = tuning.personalization ?? 1.2;
    const personalizationPts =
      mode === "for-you"
        ? (boostPts + affinityPts + feedbackPts) * persMult
        : feedbackPts * 0.5;

    // 5. Read state penalty
    const isRead = allClusterItems.some((i) => readSet.has(i.id));
    const readPenalty = isRead ? -24 : 0;

    const rawTotal =
      corroborationPts + recencyPts + sourcePts + personalizationPts + readPenalty;
    const score = Math.max(1, Math.min(99, Math.round(rawTotal)));

    const breakdown = [];
    if (sourceCount > 1) {
      breakdown.push({
        label: `Cobertura em ${sourceCount} fontes`,
        pts: `+${Math.round(corroborationPts)}`,
      });
    }
    breakdown.push({
      label: ageHours < 2 ? "Recente (últimas 2h)" : `Publicada há ${formatAgeShort(ageHours)}`,
      pts: `+${Math.round(recencyPts)}`,
    });
    breakdown.push({
      label: `Peso da fonte (${maxWeight === 3 ? "Alto" : maxWeight === 2 ? "Normal" : "Baixo"})`,
      pts: `+${Math.round(sourcePts)}`,
    });
    if (mode === "for-you" && matchedBoosts.length > 0) {
      breakdown.push({
        label: `Interesse: ${matchedBoosts.slice(0, 2).join(", ")}`,
        pts: `+${Math.round(boostPts * persMult)}`,
      });
    }
    if (mode === "for-you" && Math.abs(affinityPts) >= 1.5) {
      const val = Math.round(affinityPts * persMult);
      breakdown.push({
        label: val > 0 ? "Afinidade do seu perfil" : "Menor afinidade no perfil",
        pts: val > 0 ? `+${val}` : `${val}`,
      });
    }
    if (isRead) {
      breakdown.push({ label: "Já lida", pts: `${readPenalty}` });
    }

    ranked.push({
      ...cluster,
      sourceCount,
      newestMs,
      ageHours,
      isRead,
      isBreaking: ageHours < 2 && (sourceCount >= 2 || maxWeight === 3),
      score,
      rawTotal,
      breakdown,
      matchedBoosts,
    });
  }

  if (mode === "latest") {
    ranked.sort((a, b) => b.newestMs - a.newestMs);
    return ranked;
  }

  // Initial sort by score
  ranked.sort((a, b) => b.rawTotal - a.rawTotal || b.newestMs - a.newestMs);

  // Source diversity / anti-flood pass so high-volume outlets don't bury specialized sources
  const distinctSources = new Set(ranked.map((r) => r.lead.sourceId)).size;
  if (distinctSources > 2) {
    const seenBySource = new Map();
    for (const item of ranked) {
      const srcId = item.lead.sourceId;
      const count = seenBySource.get(srcId) || 0;
      seenBySource.set(srcId, count + 1);
      if (count > 0) {
        const penalty = count === 1 ? -6 : count === 2 ? -14 : -22;
        item.rawTotal += penalty;
        item.score = Math.max(1, Math.min(99, Math.round(item.rawTotal)));
        item.breakdown.push({ label: "Diversidade de fontes", pts: `${penalty}` });
      }
    }
    ranked.sort((a, b) => b.rawTotal - a.rawTotal || b.newestMs - a.newestMs);
  }

  return ranked;
}

export function formatAgeShort(ageHours) {
  if (ageHours < 1 / 60) return "agora";
  if (ageHours < 1) return `${Math.max(1, Math.round(ageHours * 60))} min`;
  if (ageHours < 24) return `${Math.round(ageHours)}h`;
  const days = Math.floor(ageHours / 24);
  return `${days}d`;
}
