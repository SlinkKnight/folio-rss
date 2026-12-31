import {
  buildClusters,
  formatAgeShort,
  normalizeText,
  rankClusters,
} from "./algorithm.js?v=5";
import { exportProfileToOpml, parseOpml } from "./opml.js?v=5";
import {
  createProfile,
  DEFAULT_SOURCES_MAIN,
  getActiveProfile,
  loadFeedCache,
  loadState,
  markItemRead,
  saveFeedCache,
  saveState,
  setItemFeedback,
  toggleSaveItem,
} from "./store.js?v=5";

// Runtime state
let appState = loadState();
let feedCache = loadFeedCache();
let currentTab = "edition";
let currentMode = "for-you";
let currentCategory = "Todas";
let searchQuery = "";
let isLoading = false;
let rankedClusters = [];
let activeSheetCluster = null;

// DOM references
const els = {
  html: document.documentElement,
  metaThemeColor: document.getElementById("meta-theme-color"),
  editionDate: document.getElementById("edition-date"),
  headerProfileInitials: document.getElementById("header-profile-initials"),
  headerProfileName: document.getElementById("header-profile-name"),
  btnProfilePill: document.getElementById("btn-profile-pill"),
  btnThemeToggle: document.getElementById("btn-theme-toggle"),
  btnRefresh: document.getElementById("btn-refresh"),
  refreshIcon: document.getElementById("refresh-icon"),
  editionControls: document.getElementById("edition-controls"),
  btnSearchToggle: document.getElementById("btn-search-toggle"),
  searchDrawer: document.getElementById("search-drawer"),
  inputSearch: document.getElementById("input-search"),
  btnSearchClear: document.getElementById("btn-search-clear"),
  categoryStrip: document.getElementById("category-strip"),
  statusBar: document.getElementById("status-bar"),
  feedContainer: document.getElementById("feed-container"),
  views: {
    edition: document.getElementById("view-edition"),
    sources: document.getElementById("view-sources"),
    saved: document.getElementById("view-saved"),
    profile: document.getElementById("view-profile"),
  },
  formAddSource: document.getElementById("form-add-source"),
  inputSourceUrl: document.getElementById("input-source-url"),
  inputSourceName: document.getElementById("input-source-name"),
  inputSourceCategory: document.getElementById("input-source-category"),
  selectSourceWeight: document.getElementById("select-source-weight"),
  btnDiscoverFeed: document.getElementById("btn-discover-feed"),
  discoveredFeeds: document.getElementById("discovered-feeds"),
  sourcesCountLabel: document.getElementById("sources-count-label"),
  sourcesList: document.getElementById("sources-list"),
  inputImportOpml: document.getElementById("input-import-opml"),
  btnExportOpml: document.getElementById("btn-export-opml"),
  savedList: document.getElementById("saved-list"),
  profilesList: document.getElementById("profiles-list"),
  formNewProfile: document.getElementById("form-new-profile"),
  inputNewProfile: document.getElementById("input-new-profile"),
  sliderCorroboration: document.getElementById("slider-corroboration"),
  sliderRecency: document.getElementById("slider-recency"),
  sliderPersonalization: document.getElementById("slider-personalization"),
  sliderHalflife: document.getElementById("slider-halflife"),
  valCorroboration: document.getElementById("val-corroboration"),
  valRecency: document.getElementById("val-recency"),
  valPersonalization: document.getElementById("val-personalization"),
  valHalflife: document.getElementById("val-halflife"),
  inputBoostKeywords: document.getElementById("input-boost-keywords"),
  inputMuteKeywords: document.getElementById("input-mute-keywords"),
  learnedTokens: document.getElementById("learned-tokens"),
  btnResetAffinity: document.getElementById("btn-reset-affinity"),
  toggleDarkMode: document.getElementById("toggle-dark-mode"),
  toggleEinkMode: document.getElementById("toggle-eink-mode"),
  toggleHideRead: document.getElementById("toggle-hide-read"),
  toggleLargeFont: document.getElementById("toggle-large-font"),
  btnExportJson: document.getElementById("btn-export-json"),
  inputImportJson: document.getElementById("input-import-json"),
  sheetBackdrop: document.getElementById("story-sheet-backdrop"),
  btnCloseSheet: document.getElementById("btn-close-sheet"),
  sheetMeta: document.getElementById("sheet-meta"),
  sheetTitle: document.getElementById("sheet-title"),
  sheetSummary: document.getElementById("sheet-summary"),
  sheetOpenLink: document.getElementById("sheet-open-link"),
  sheetBtnSave: document.getElementById("sheet-btn-save"),
  sheetBtnUp: document.getElementById("sheet-btn-up"),
  sheetBtnDown: document.getElementById("sheet-btn-down"),
  sheetCoverageSection: document.getElementById("sheet-coverage-section"),
  sheetCoverageList: document.getElementById("sheet-coverage-list"),
  sheetScoreBreakdown: document.getElementById("sheet-score-breakdown"),
  toast: document.getElementById("toast"),
};

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove("is-hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add("is-hidden");
  }, 2400);
}

function setStatus(message) {
  if (!message) {
    els.statusBar.classList.add("is-hidden");
    els.statusBar.textContent = "";
    return;
  }
  els.statusBar.textContent = message;
  els.statusBar.classList.remove("is-hidden");
}

function applyAppearance() {
  const { theme, einkMode, fontSize } = appState.settings;
  els.html.setAttribute("data-theme", theme);
  els.html.setAttribute("data-eink", String(Boolean(einkMode)));
  els.html.setAttribute("data-font-size", fontSize || "normal");
  els.metaThemeColor.setAttribute(
    "content",
    theme === "paper-black" ? "#000000" : "#F7F7F5",
  );
}

function formatEditionDate() {
  const now = new Date();
  const formatted = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
  }).format(now);
  els.editionDate.textContent = formatted
    .replace(/\./g, "")
    .replace(/\s+de\s+/i, " ");
}

function renderHeaderProfile() {
  const profile = getActiveProfile(appState);
  els.headerProfileInitials.textContent = profile.initials;
  els.headerProfileName.textContent = profile.name;
}

function switchTab(tab) {
  currentTab = tab;
  for (const [key, el] of Object.entries(els.views)) {
    el.classList.toggle("is-hidden", key !== tab);
  }
  els.editionControls.classList.toggle("is-hidden", tab !== "edition");

  document.querySelectorAll(".nav-btn, .desktop-nav-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.tab === tab);
  });

  if (tab === "sources") renderSourcesView();
  if (tab === "saved") renderSavedView();
  if (tab === "profile") renderProfileView();
  if (tab === "edition") renderFeed();
  window.scrollTo({ top: 0, behavior: "instant" });
}

function renderCategoryStrip() {
  const profile = getActiveProfile(appState);
  const categories = ["Todas"];
  for (const src of profile.sources) {
    if (src.enabled && src.category && !categories.includes(src.category)) {
      categories.push(src.category);
    }
  }
  if (!categories.includes(currentCategory)) {
    currentCategory = "Todas";
  }

  els.categoryStrip.innerHTML = categories
    .map(
      (cat) => `
      <button
        type="button"
        class="cat-chip ${cat === currentCategory ? "is-active" : ""}"
        data-category="${escapeHtml(cat)}"
      >${escapeHtml(cat)}</button>
    `,
    )
    .join("");
}

// --------------------------------------------------------------------------
// Feed Fetching & Ranking
// --------------------------------------------------------------------------
function parseFeedXmlClient(xmlText, feedUrl) {
  const doc = new DOMParser().parseFromString(xmlText, "text/xml");
  const isAtom = doc.querySelectorAll("entry").length > 0;
  const nodes = Array.from(doc.querySelectorAll(isAtom ? "entry" : "item")).slice(0, 30);
  const items = [];
  for (const el of nodes) {
    const title = (el.querySelector("title")?.textContent || "").trim();
    if (!title) continue;
    let link = feedUrl;
    if (isAtom) {
      const alt = el.querySelector('link[rel="alternate"]') || el.querySelector("link");
      link = alt?.getAttribute("href") || feedUrl;
    } else {
      link = (el.querySelector("link")?.textContent || "").trim() || feedUrl;
    }
    const rawDesc =
      el.querySelector("description, summary, content")?.textContent || "";
    const temp = document.createElement("div");
    temp.innerHTML = rawDesc;
    const summary = (temp.textContent || "").replace(/\s+/g, " ").trim().slice(0, 300);
    const imgEl = temp.querySelector("img");
    const mediaEl = el.querySelector("enclosure[url], content[url], thumbnail[url]");
    const image = mediaEl?.getAttribute("url") || imgEl?.getAttribute("src") || null;
    const rawDate =
      el.querySelector("pubDate, published, updated")?.textContent?.trim() || null;
    const parsedDate = rawDate && !Number.isNaN(Date.parse(rawDate))
      ? new Date(Date.parse(rawDate)).toISOString()
      : null;
    items.push({
      id: `${feedUrl}|${link}|${title}`.slice(0, 120),
      title,
      link,
      summary,
      publishedAt: parsedDate,
      author: null,
      image,
      categories: [],
    });
  }
  return { title: new URL(feedUrl).hostname, items };
}

async function fetchViaPublicFallback(sources) {
  let okCount = 0;
  await Promise.all(
    sources.map(async (src) => {
      try {
        const res = await fetch(
          `https://api.allorigins.win/raw?url=${encodeURIComponent(src.url)}`,
        );
        if (!res.ok) return;
        const xml = await res.text();
        const feed = parseFeedXmlClient(xml, src.url);
        if (feed.items.length > 0) {
          okCount++;
          feedCache[src.url] = {
            fetchedAt: new Date().toISOString(),
            title: feed.title,
            items: feed.items,
          };
        }
      } catch {
        // Ignore individual feed failure
      }
    }),
  );
  return okCount;
}

async function refreshFeeds(forceRefresh = false) {
  const profile = getActiveProfile(appState);
  const activeSources = profile.sources.filter((s) => s.enabled);

  if (activeSources.length === 0) {
    rankedClusters = [];
    renderFeed();
    return;
  }

  isLoading = true;
  els.refreshIcon.classList.add("is-spinning");

  recomputeRanking();
  if (rankedClusters.length === 0) {
    renderSkeletons();
  }

  try {
    const res = await fetch("/api/rss/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        urls: activeSources.map((s) => s.url),
        refresh: forceRefresh,
      }),
    });

    const ct = res.headers.get("content-type") || "";
    if (!res.ok || !ct.includes("application/json")) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    let okCount = 0;

    for (const item of data.results || []) {
      if (item.ok && item.feed) {
        okCount++;
        feedCache[item.url] = {
          fetchedAt: data.fetchedAt,
          title: item.feed.title,
          items: item.feed.items || [],
        };
      }
    }

    saveFeedCache(feedCache);
    recomputeRanking();
    renderFeed();
    setStatus("");
    if (forceRefresh) showToast(`Atualizado (${okCount} fontes)`);
  } catch {
    // Fallback 1: individual GET /api/rss
    try {
      const settled = await Promise.all(
        activeSources.map(async (src) => {
          const r = await fetch(
            `/api/rss?url=${encodeURIComponent(src.url)}${forceRefresh ? "&refresh=1" : ""}`,
          );
          const ct = r.headers.get("content-type") || "";
          if (!r.ok || !ct.includes("application/json")) return null;
          return r.json();
        }),
      );
      let okCount = 0;
      for (const item of settled) {
        if (item && item.ok && item.feed) {
          okCount++;
          feedCache[item.url] = {
            fetchedAt: new Date().toISOString(),
            title: item.feed.title,
            items: item.feed.items || [],
          };
        }
      }
      if (okCount > 0) {
        saveFeedCache(feedCache);
        recomputeRanking();
        renderFeed();
        setStatus("");
        if (forceRefresh) showToast(`Atualizado (${okCount} fontes)`);
        return;
      }
    } catch {
      // Proceed to Fallback 2
    }

    // Fallback 2: free public CORS proxy + client XML parser (works even on static Pages)
    const fallbackOk = await fetchViaPublicFallback(activeSources);
    if (fallbackOk > 0) {
      saveFeedCache(feedCache);
      if (forceRefresh) showToast(`Atualizado (${fallbackOk} fontes)`);
    }
    recomputeRanking();
    renderFeed();
  } finally {
    isLoading = false;
    els.refreshIcon.classList.remove("is-spinning");
  }
}

function recomputeRanking() {
  const profile = getActiveProfile(appState);
  const activeSources = profile.sources.filter((s) => s.enabled);
  const rawItems = [];

  for (const src of activeSources) {
    const cached = feedCache[src.url];
    if (!cached || !Array.isArray(cached.items)) continue;
    for (const item of cached.items) {
      rawItems.push({
        ...item,
        sourceId: src.id,
        sourceName: src.name,
        sourceCategory: src.category || "Geral",
        sourceWeight: src.weight || 2,
      });
    }
  }

  const clusters = buildClusters(rawItems);
  rankedClusters = rankClusters(clusters, profile, currentMode);
}

function renderSkeletons() {
  els.feedContainer.innerHTML = Array.from({ length: 6 })
    .map(
      () => `
      <div class="skeleton-row">
        <div class="skeleton-line short"></div>
        <div class="skeleton-line title"></div>
        <div class="skeleton-line"></div>
      </div>
    `,
    )
    .join("");
}

function renderFeed() {
  const profile = getActiveProfile(appState);
  const hideRead = Boolean(appState.settings.hideRead);
  const q = normalizeText(searchQuery).trim();

  const visible = rankedClusters.filter((c) => {
    if (hideRead && c.isRead) return false;
    if (currentCategory !== "Todas") {
      const hasCat =
        c.lead.sourceCategory === currentCategory ||
        c.related.some((r) => r.sourceCategory === currentCategory);
      if (!hasCat) return false;
    }
    if (q) {
      const hay = normalizeText(
        `${c.lead.title} ${c.lead.summary} ${c.lead.sourceName} ${c.related.map((r) => r.title).join(" ")}`,
      );
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (visible.length === 0) {
    els.feedContainer.innerHTML = `
      <div class="empty-state">
        <h3>Nada por aqui</h3>
        <p>${
          profile.sources.length === 0
            ? "Adicione suas fontes RSS na aba Fontes."
            : "Tente outra editoria ou limpe a busca."
        }</p>
      </div>
    `;
    return;
  }

  els.feedContainer.innerHTML = visible
    .slice(0, 60)
    .map((cluster, idx) => {
      const { lead, related, sourceCount, ageHours, isRead } = cluster;

      if (idx === 0 && !q) {
        return `
          <article class="lead-story ${lead.image ? "has-image" : ""} ${isRead ? "is-read" : ""}" data-cluster-id="${escapeHtml(cluster.id)}">
            <div class="lead-text">
              <div class="story-meta">
                <span class="source-label">${escapeHtml(lead.sourceName)}</span>
                <span>·</span>
                <span>${formatAgeShort(ageHours)}</span>
              </div>

              <h2 class="lead-headline">${escapeHtml(lead.title)}</h2>

              ${lead.summary ? `<p class="lead-summary">${escapeHtml(lead.summary)}</p>` : ""}

              ${
                sourceCount > 1
                  ? `<span class="coverage-pill">${sourceCount} fontes</span>`
                  : ""
              }

              ${
                related.length > 0
                  ? `<div class="related-inline">
                      ${related
                        .slice(0, 2)
                        .map(
                          (r) => `
                          <div class="related-inline-item">
                            <span class="related-inline-source">${escapeHtml(r.sourceName)}</span>${escapeHtml(r.title)}
                          </div>
                        `,
                        )
                        .join("")}
                    </div>`
                  : ""
              }
            </div>

            ${
              lead.image
                ? `<div class="lead-image-wrap"><img class="lead-image" src="${escapeHtml(lead.image)}" alt="" loading="lazy" onerror="this.parentElement.remove()" /></div>`
                : ""
            }
          </article>
        `;
      }

      return `
        <article class="story-row ${isRead ? "is-read" : ""}" data-cluster-id="${escapeHtml(cluster.id)}">
          <div class="story-grid">
            <div class="story-body">
              <div class="story-meta">
                <span class="source-label">${escapeHtml(lead.sourceName)}</span>
                <span>·</span>
                <span>${formatAgeShort(ageHours)}</span>
              </div>
              <h3 class="story-headline">${escapeHtml(lead.title)}</h3>
              ${lead.summary ? `<p class="story-excerpt">${escapeHtml(lead.summary)}</p>` : ""}
              ${
                sourceCount > 1
                  ? `<span class="coverage-pill">${sourceCount} fontes</span>`
                  : ""
              }
            </div>

            ${
              lead.image
                ? `<img class="story-thumb" src="${escapeHtml(lead.image)}" alt="" loading="lazy" onerror="this.remove()" />`
                : ""
            }
          </div>
        </article>
      `;
    })
    .join("");
}

// --------------------------------------------------------------------------
// Liquid Glass Reader Sheet
// --------------------------------------------------------------------------
function openStorySheet(clusterId) {
  const cluster = rankedClusters.find((c) => c.id === clusterId);
  if (!cluster) return;

  activeSheetCluster = cluster;
  const profile = getActiveProfile(appState);

  markItemRead(profile, cluster.lead.id, cluster.lead.allTokens);
  saveState(appState);
  cluster.isRead = true;

  const isSaved = profile.savedItems.some((s) => s.id === cluster.lead.id);
  const fb = profile.feedback[cluster.lead.id];

  els.sheetMeta.textContent = `${cluster.lead.sourceName} · há ${formatAgeShort(cluster.ageHours)}`;
  els.sheetTitle.textContent = cluster.lead.title;
  els.sheetSummary.textContent =
    cluster.lead.summary || "Toque em Ler matéria para abrir o texto completo.";
  els.sheetOpenLink.href = cluster.lead.link;

  els.sheetBtnSave.textContent = isSaved ? "Salvo" : "Salvar";
  els.sheetBtnUp.classList.toggle("is-active", fb === "up");
  els.sheetBtnDown.classList.toggle("is-active", fb === "down");

  if (cluster.related.length > 0) {
    els.sheetCoverageSection.classList.remove("is-hidden");
    els.sheetCoverageList.innerHTML = cluster.related
      .map(
        (r) => `
        <a class="coverage-link" href="${escapeHtml(r.link)}" target="_blank" rel="noopener noreferrer">
          <span class="coverage-link-source">${escapeHtml(r.sourceName)} · há ${formatAgeShort(Math.max(0.05, (Date.now() - r.publishedMs) / 3600000))}</span>
          <span class="coverage-link-title">${escapeHtml(r.title)} ↗</span>
        </a>
      `,
      )
      .join("");
  } else {
    els.sheetCoverageSection.classList.add("is-hidden");
  }

  els.sheetScoreBreakdown.innerHTML = cluster.breakdown
    .map(
      (b) => `
      <div class="score-row">
        <span>${escapeHtml(b.label)}</span>
        <strong>${escapeHtml(b.pts)}</strong>
      </div>
    `,
    )
    .join("");

  els.sheetBackdrop.classList.remove("is-hidden");
  renderFeed();
}

function closeStorySheet() {
  els.sheetBackdrop.classList.add("is-hidden");
  activeSheetCluster = null;
}

// --------------------------------------------------------------------------
// Sources View
// --------------------------------------------------------------------------
function renderSourcesView() {
  const profile = getActiveProfile(appState);
  els.sourcesCountLabel.textContent = `${profile.sources.length} fontes`;

  if (profile.sources.length === 0) {
    els.sourcesList.innerHTML = `
      <div class="empty-state">
        <h3>Nenhuma fonte</h3>
        <p>Adicione um feed RSS acima ou importe um arquivo OPML.</p>
      </div>
    `;
    return;
  }

  const weightLabels = { 1: "Baixa", 2: "Normal", 3: "Alta" };

  els.sourcesList.innerHTML = profile.sources
    .map(
      (src) => `
      <div class="source-item" data-source-id="${escapeHtml(src.id)}">
        <div class="source-info">
          <div class="source-name-row">
            <span class="source-name" style="opacity: ${src.enabled ? 1 : 0.45}">${escapeHtml(src.name)}</span>
            <span class="source-cat-tag">${escapeHtml(src.category)}</span>
          </div>
          <div class="source-url">${escapeHtml(src.url)}</div>
        </div>
        <div class="source-controls">
          <button type="button" class="glass-btn small" data-src-action="weight" data-id="${escapeHtml(src.id)}">
            ${weightLabels[src.weight || 2]}
          </button>
          <button type="button" class="glass-btn small" data-src-action="toggle" data-id="${escapeHtml(src.id)}">
            ${src.enabled ? "Ativa" : "Off"}
          </button>
          <button type="button" class="text-btn danger-text" data-src-action="delete" data-id="${escapeHtml(src.id)}" aria-label="Remover">
            ✕
          </button>
        </div>
      </div>
    `,
    )
    .join("");
}

async function handleDiscoverFeed() {
  const raw = els.inputSourceUrl.value.trim();
  if (!raw) {
    showToast("Digite o endereço de um site ou feed.");
    return;
  }

  els.btnDiscoverFeed.textContent = "...";
  els.btnDiscoverFeed.disabled = true;
  els.discoveredFeeds.classList.add("is-hidden");

  try {
    const res = await fetch(`/api/discover?url=${encodeURIComponent(raw)}`);
    const data = await res.json();
    if (!data.ok || !data.feeds || data.feeds.length === 0) {
      showToast(data.error || "Nenhum feed encontrado.");
      return;
    }

    if (data.feeds.length === 1) {
      els.inputSourceUrl.value = data.feeds[0].url;
      if (!els.inputSourceName.value.trim()) {
        els.inputSourceName.value = data.feeds[0].title;
      }
      showToast("Feed detectado");
      return;
    }

    els.discoveredFeeds.innerHTML = data.feeds
      .slice(0, 6)
      .map(
        (f) => `
        <div class="discovered-item">
          <span>${escapeHtml(f.title)}</span>
          <button type="button" class="glass-btn small" data-pick-url="${escapeHtml(f.url)}" data-pick-title="${escapeHtml(f.title)}">
            Usar
          </button>
        </div>
      `,
      )
      .join("");
    els.discoveredFeeds.classList.remove("is-hidden");
  } catch {
    showToast("Não foi possível inspecionar este endereço.");
  } finally {
    els.btnDiscoverFeed.textContent = "Detectar";
    els.btnDiscoverFeed.disabled = false;
  }
}

// --------------------------------------------------------------------------
// Saved View
// --------------------------------------------------------------------------
function renderSavedView() {
  const profile = getActiveProfile(appState);
  if (profile.savedItems.length === 0) {
    els.savedList.innerHTML = `
      <div class="empty-state">
        <h3>Nenhum artigo salvo</h3>
        <p>Abra qualquer notícia e toque em Salvar.</p>
      </div>
    `;
    return;
  }

  els.savedList.innerHTML = profile.savedItems
    .map(
      (item) => `
      <article class="story-row">
        <div class="story-meta">
          <span class="source-label">${escapeHtml(item.sourceName)}</span>
          <span>·</span>
          <span>${new Date(item.savedAt).toLocaleDateString("pt-BR")}</span>
        </div>
        <h3 class="story-headline">
          <a href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none;">
            ${escapeHtml(item.title)} ↗
          </a>
        </h3>
        ${item.summary ? `<p class="story-excerpt">${escapeHtml(item.summary)}</p>` : ""}
        <button type="button" class="text-btn danger-text" style="padding-left:0;" data-remove-saved="${escapeHtml(item.id)}">Remover</button>
      </article>
    `,
    )
    .join("");
}

// --------------------------------------------------------------------------
// Profile View
// --------------------------------------------------------------------------
function renderProfileView() {
  const active = getActiveProfile(appState);

  els.profilesList.innerHTML = appState.profiles
    .map(
      (p) => `
      <div class="profile-item">
        <div class="source-info">
          <div class="source-name-row">
            <span class="profile-avatar">${escapeHtml(p.initials)}</span>
            <span class="source-name">${escapeHtml(p.name)}</span>
            ${p.id === active.id ? `<span class="source-cat-tag">Ativo</span>` : ""}
          </div>
          <div class="source-url">${p.sources.length} fontes · ${p.savedItems.length} salvos</div>
        </div>
        <div class="source-controls">
          ${
            p.id !== active.id
              ? `<button type="button" class="glass-btn small" data-prof-action="switch" data-id="${escapeHtml(p.id)}">Usar</button>`
              : ""
          }
          ${
            appState.profiles.length > 1
              ? `<button type="button" class="text-btn danger-text" data-prof-action="delete" data-id="${escapeHtml(p.id)}" aria-label="Excluir">✕</button>`
              : ""
          }
        </div>
      </div>
    `,
    )
    .join("");

  const t = active.tuning;
  els.sliderCorroboration.value = t.corroboration;
  els.valCorroboration.textContent = `${Number(t.corroboration).toFixed(1)}×`;
  els.sliderRecency.value = t.recency;
  els.valRecency.textContent = `${Number(t.recency).toFixed(1)}×`;
  els.sliderPersonalization.value = t.personalization;
  els.valPersonalization.textContent = `${Number(t.personalization).toFixed(1)}×`;
  els.sliderHalflife.value = t.halfLifeHours;
  els.valHalflife.textContent = `${t.halfLifeHours}h`;

  els.inputBoostKeywords.value = (active.boostKeywords || []).join(", ");
  els.inputMuteKeywords.value = (active.muteKeywords || []).join(", ");

  const topTokens = Object.entries(active.affinities || {})
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 14);

  if (topTokens.length === 0) {
    els.learnedTokens.innerHTML = `<span class="subtle-meta">Aprende conforme você lê e salva notícias.</span>`;
  } else {
    els.learnedTokens.innerHTML = topTokens
      .map(([tok]) => `<span class="token-chip">${escapeHtml(tok)}</span>`)
      .join("");
  }

  els.toggleDarkMode.checked = appState.settings.theme === "paper-black";
  els.toggleEinkMode.checked = Boolean(appState.settings.einkMode);
  els.toggleHideRead.checked = Boolean(appState.settings.hideRead);
  els.toggleLargeFont.checked = appState.settings.fontSize === "large";
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// --------------------------------------------------------------------------
// Events
// --------------------------------------------------------------------------
function bindEvents() {
  document.querySelectorAll(".nav-btn, .desktop-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  els.btnProfilePill.addEventListener("click", () => switchTab("profile"));

  els.btnThemeToggle.addEventListener("click", () => {
    appState.settings.theme =
      appState.settings.theme === "paper-white" ? "paper-black" : "paper-white";
    saveState(appState);
    applyAppearance();
    if (currentTab === "profile") renderProfileView();
    showToast(
      appState.settings.theme === "paper-black" ? "Paper Black" : "Paper White",
    );
  });

  els.btnRefresh.addEventListener("click", () => {
    if (!isLoading) refreshFeeds(true);
  });

  document.querySelectorAll(".mode-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      currentMode = tab.dataset.mode;
      document.querySelectorAll(".mode-tab").forEach((t) => {
        const active = t === tab;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", String(active));
      });
      recomputeRanking();
      renderFeed();
    });
  });

  els.btnSearchToggle.addEventListener("click", () => {
    if (currentTab !== "edition") switchTab("edition");
    const hidden = els.searchDrawer.classList.toggle("is-hidden");
    els.btnSearchToggle.classList.toggle("is-active", !hidden);
    if (!hidden) els.inputSearch.focus();
  });

  els.inputSearch.addEventListener("input", () => {
    searchQuery = els.inputSearch.value;
    renderFeed();
  });

  els.btnSearchClear.addEventListener("click", () => {
    searchQuery = "";
    els.inputSearch.value = "";
    renderFeed();
  });

  els.categoryStrip.addEventListener("click", (e) => {
    const btn = e.target.closest(".cat-chip");
    if (!btn) return;
    currentCategory = btn.dataset.category;
    renderCategoryStrip();
    renderFeed();
  });

  els.feedContainer.addEventListener("click", (e) => {
    const article = e.target.closest("[data-cluster-id]");
    if (article) openStorySheet(article.dataset.clusterId);
  });

  els.btnCloseSheet.addEventListener("click", closeStorySheet);
  els.sheetBackdrop.addEventListener("click", (e) => {
    if (e.target === els.sheetBackdrop) closeStorySheet();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.sheetBackdrop.classList.contains("is-hidden")) {
      closeStorySheet();
    }
  });

  els.sheetBtnSave.addEventListener("click", () => {
    if (!activeSheetCluster) return;
    const profile = getActiveProfile(appState);
    const saved = toggleSaveItem(
      profile,
      activeSheetCluster.lead,
      activeSheetCluster.lead.allTokens,
    );
    saveState(appState);
    els.sheetBtnSave.textContent = saved ? "Salvo" : "Salvar";
    showToast(saved ? "Salvo" : "Removido dos salvos");
  });

  els.sheetBtnUp.addEventListener("click", () => {
    if (!activeSheetCluster) return;
    const profile = getActiveProfile(appState);
    const next = setItemFeedback(
      profile,
      activeSheetCluster.lead.id,
      "up",
      activeSheetCluster.lead.allTokens,
    );
    saveState(appState);
    els.sheetBtnUp.classList.toggle("is-active", next === "up");
    els.sheetBtnDown.classList.remove("is-active");
    recomputeRanking();
    renderFeed();
    if (next === "up") showToast("Mais notícias como esta");
  });

  els.sheetBtnDown.addEventListener("click", () => {
    if (!activeSheetCluster) return;
    const profile = getActiveProfile(appState);
    const next = setItemFeedback(
      profile,
      activeSheetCluster.lead.id,
      "down",
      activeSheetCluster.lead.allTokens,
    );
    saveState(appState);
    els.sheetBtnDown.classList.toggle("is-active", next === "down");
    els.sheetBtnUp.classList.remove("is-active");
    recomputeRanking();
    renderFeed();
    if (next === "down") showToast("Menos notícias como esta");
  });

  els.btnDiscoverFeed.addEventListener("click", handleDiscoverFeed);

  els.discoveredFeeds.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pick-url]");
    if (!btn) return;
    els.inputSourceUrl.value = btn.dataset.pickUrl;
    els.inputSourceName.value = btn.dataset.pickTitle;
    els.discoveredFeeds.classList.add("is-hidden");
  });

  els.formAddSource.addEventListener("submit", (e) => {
    e.preventDefault();
    const profile = getActiveProfile(appState);
    const url = els.inputSourceUrl.value.trim();
    const name = els.inputSourceName.value.trim();
    const category = els.inputSourceCategory.value.trim() || "Geral";
    const weight = Number(els.selectSourceWeight.value) || 2;

    if (profile.sources.some((s) => s.url === url)) {
      showToast("Fonte já cadastrada.");
      return;
    }

    profile.sources.unshift({
      id: `src-${Date.now().toString(36)}`,
      name,
      url,
      category,
      weight,
      enabled: true,
    });
    saveState(appState);
    els.formAddSource.reset();
    els.inputSourceCategory.value = "Geral";
    els.discoveredFeeds.classList.add("is-hidden");
    renderSourcesView();
    renderCategoryStrip();
    showToast(`Fonte ${name} adicionada`);
    refreshFeeds(false);
  });

  els.sourcesList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-src-action]");
    if (!btn) return;
    const profile = getActiveProfile(appState);
    const src = profile.sources.find((s) => s.id === btn.dataset.id);
    if (!src) return;

    const action = btn.dataset.srcAction;
    if (action === "toggle") src.enabled = !src.enabled;
    else if (action === "weight") src.weight = src.weight === 3 ? 1 : (src.weight || 2) + 1;
    else if (action === "delete") {
      profile.sources = profile.sources.filter((s) => s.id !== src.id);
      showToast(`Removida: ${src.name}`);
    }

    saveState(appState);
    renderSourcesView();
    renderCategoryStrip();
    recomputeRanking();
  });

  els.btnExportOpml.addEventListener("click", () => {
    const profile = getActiveProfile(appState);
    const xml = exportProfileToOpml(profile);
    downloadFile(
      `folio-${normalizeText(profile.name).replace(/\s+/g, "-")}.opml`,
      xml,
      "application/xml",
    );
    showToast("OPML exportado");
  });

  els.inputImportOpml.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = parseOpml(await file.text());
      const profile = getActiveProfile(appState);
      const existingUrls = new Set(profile.sources.map((s) => s.url));
      let added = 0;
      for (const s of imported) {
        if (!existingUrls.has(s.url)) {
          profile.sources.push(s);
          existingUrls.add(s.url);
          added++;
        }
      }
      saveState(appState);
      renderSourcesView();
      renderCategoryStrip();
      showToast(`${added} fontes importadas`);
      if (added > 0) refreshFeeds(false);
    } catch (err) {
      showToast(err.message || "OPML inválido");
    } finally {
      e.target.value = "";
    }
  });

  els.savedList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-saved]");
    if (!btn) return;
    const profile = getActiveProfile(appState);
    profile.savedItems = profile.savedItems.filter(
      (s) => s.id !== btn.dataset.removeSaved,
    );
    saveState(appState);
    renderSavedView();
    showToast("Removido");
  });

  els.profilesList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-prof-action]");
    if (!btn) return;
    const action = btn.dataset.profAction;
    const id = btn.dataset.id;

    if (action === "switch") {
      appState.activeProfileId = id;
      currentCategory = "Todas";
      saveState(appState);
      renderHeaderProfile();
      renderCategoryStrip();
      renderProfileView();
      showToast(getActiveProfile(appState).name);
      refreshFeeds(false);
    } else if (action === "delete" && appState.profiles.length > 1) {
      appState.profiles = appState.profiles.filter((p) => p.id !== id);
      if (appState.activeProfileId === id) {
        appState.activeProfileId = appState.profiles[0].id;
      }
      saveState(appState);
      renderHeaderProfile();
      renderCategoryStrip();
      renderProfileView();
      recomputeRanking();
      showToast("Perfil removido");
    }
  });

  els.formNewProfile.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = els.inputNewProfile.value.trim();
    if (!name) return;
    const newProf = createProfile(name, DEFAULT_SOURCES_MAIN.slice(0, 4), []);
    appState.profiles.push(newProf);
    appState.activeProfileId = newProf.id;
    saveState(appState);
    els.inputNewProfile.value = "";
    renderHeaderProfile();
    renderCategoryStrip();
    renderProfileView();
    showToast(`Perfil ${name}`);
    refreshFeeds(false);
  });

  const bindSlider = (el, key, labelEl, suffix) => {
    el.addEventListener("input", () => {
      const profile = getActiveProfile(appState);
      const val = Number(el.value);
      profile.tuning[key] = val;
      labelEl.textContent = suffix === "h" ? `${val}h` : `${val.toFixed(1)}×`;
      saveState(appState);
      recomputeRanking();
    });
  };
  bindSlider(els.sliderCorroboration, "corroboration", els.valCorroboration, "×");
  bindSlider(els.sliderRecency, "recency", els.valRecency, "×");
  bindSlider(els.sliderPersonalization, "personalization", els.valPersonalization, "×");
  bindSlider(els.sliderHalflife, "halfLifeHours", els.valHalflife, "h");

  const parseKeywords = (raw) =>
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  els.inputBoostKeywords.addEventListener("change", () => {
    const profile = getActiveProfile(appState);
    profile.boostKeywords = parseKeywords(els.inputBoostKeywords.value);
    saveState(appState);
    recomputeRanking();
  });

  els.inputMuteKeywords.addEventListener("change", () => {
    const profile = getActiveProfile(appState);
    profile.muteKeywords = parseKeywords(els.inputMuteKeywords.value);
    saveState(appState);
    recomputeRanking();
  });

  els.btnResetAffinity.addEventListener("click", () => {
    const profile = getActiveProfile(appState);
    profile.affinities = {};
    profile.feedback = {};
    saveState(appState);
    renderProfileView();
    recomputeRanking();
    showToast("Histórico limpo");
  });

  els.toggleDarkMode.addEventListener("change", () => {
    appState.settings.theme = els.toggleDarkMode.checked ? "paper-black" : "paper-white";
    saveState(appState);
    applyAppearance();
  });

  els.toggleEinkMode.addEventListener("change", () => {
    appState.settings.einkMode = els.toggleEinkMode.checked;
    saveState(appState);
    applyAppearance();
  });

  els.toggleHideRead.addEventListener("change", () => {
    appState.settings.hideRead = els.toggleHideRead.checked;
    saveState(appState);
    renderFeed();
  });

  els.toggleLargeFont.addEventListener("change", () => {
    appState.settings.fontSize = els.toggleLargeFont.checked ? "large" : "normal";
    saveState(appState);
    applyAppearance();
  });

  els.btnExportJson.addEventListener("click", () => {
    downloadFile(
      `folio-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(appState, null, 2),
      "application/json",
    );
    showToast("Backup exportado");
  });

  els.inputImportJson.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || !Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
        throw new Error("Backup inválido.");
      }
      appState = parsed;
      saveState(appState);
      applyAppearance();
      renderHeaderProfile();
      renderCategoryStrip();
      renderProfileView();
      showToast("Backup restaurado");
      refreshFeeds(false);
    } catch (err) {
      showToast(err.message || "Erro ao importar");
    } finally {
      e.target.value = "";
    }
  });
}

function init() {
  formatEditionDate();
  applyAppearance();
  renderHeaderProfile();
  renderCategoryStrip();
  bindEvents();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  refreshFeeds(false);
}

init();
