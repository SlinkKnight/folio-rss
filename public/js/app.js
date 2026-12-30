import {
  buildClusters,
  formatAgeShort,
  normalizeText,
  rankClusters,
} from "./algorithm.js";
import { exportProfileToOpml, parseOpml } from "./opml.js";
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
} from "./store.js";

// Application runtime state
let appState = loadState();
let feedCache = loadFeedCache();
let currentTab = "edition";
let currentMode = "for-you"; // "for-you" | "top" | "latest"
let currentCategory = "Todas";
let searchQuery = "";
let isLoading = false;
let lastFetchedAt = null;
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
  editionMetaLine: document.getElementById("edition-meta-line"),
  feedContainer: document.getElementById("feed-container"),
  // Views
  views: {
    edition: document.getElementById("view-edition"),
    sources: document.getElementById("view-sources"),
    saved: document.getElementById("view-saved"),
    profile: document.getElementById("view-profile"),
  },
  // Sources view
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
  // Saved view
  savedList: document.getElementById("saved-list"),
  // Profile view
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
  // Story sheet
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
  }, 2600);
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
    theme === "paper-black" ? "#0A0A09" : "#F6F4EE",
  );
}

function formatEditionDate() {
  const now = new Date();
  const formatted = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
  }).format(now);
  els.editionDate.textContent = formatted.replace(/\./g, "").replace(/\s+de\s+/i, " ");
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

  document.querySelectorAll(".nav-btn").forEach((btn) => {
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
// Feed Fetching & Ranking Pipeline
// --------------------------------------------------------------------------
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

  // Show cached feed immediately if available while refreshing in background
  recomputeRanking();
  if (rankedClusters.length === 0) {
    renderSkeletons();
  }

  setStatus(`Buscando ${activeSources.length} fontes RSS...`);

  try {
    const res = await fetch("/api/rss/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        urls: activeSources.map((s) => s.url),
        refresh: forceRefresh,
      }),
    });

    if (!res.ok) {
      throw new Error(`Erro HTTP ${res.status}`);
    }

    const data = await res.json();
    let okCount = 0;
    let failCount = 0;

    for (const item of data.results || []) {
      if (item.ok && item.feed) {
        okCount++;
        feedCache[item.url] = {
          fetchedAt: data.fetchedAt,
          title: item.feed.title,
          items: item.feed.items || [],
        };
      } else {
        failCount++;
      }
    }

    saveFeedCache(feedCache);
    lastFetchedAt = new Date();
    recomputeRanking();
    renderFeed();

    if (failCount > 0) {
      setStatus(
        `${okCount} fontes atualizadas · ${failCount} indisponíveis no momento`,
      );
      setTimeout(() => setStatus(""), 4500);
    } else {
      setStatus("");
      if (forceRefresh) showToast(`Edição atualizada (${okCount} fontes)`);
    }
  } catch (err) {
    console.error("Erro ao atualizar feeds:", err);
    setStatus("Sem conexão com o servidor RSS. Exibindo cache local.");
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
  const savedIds = new Set(profile.savedItems.map((s) => s.id));
  const hideRead = Boolean(appState.settings.hideRead);
  const q = normalizeText(searchQuery).trim();

  let visible = rankedClusters.filter((c) => {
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

  const multiSourceCount = visible.filter((c) => c.sourceCount > 1).length;
  const modeLabel =
    currentMode === "for-you"
      ? "Algoritmo Para Você"
      : currentMode === "top"
        ? "Mais Importantes"
        : "Ordem Cronológica";

  els.editionMetaLine.innerHTML = `
    <span>${modeLabel} · ${visible.length} histórias</span>
    <span>${multiSourceCount > 0 ? `${multiSourceCount} em múltiplas fontes` : lastFetchedAt ? `Atualizado ${lastFetchedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}</span>
  `;

  if (visible.length === 0) {
    els.feedContainer.innerHTML = `
      <div class="empty-state">
        <h3>Nenhuma notícia nesta seleção</h3>
        <p>${
          profile.sources.length === 0
            ? "Adicione fontes RSS na aba Fontes para montar sua edição."
            : "Tente limpar a busca, trocar de editoria ou tocar em ↻ para atualizar."
        }</p>
      </div>
    `;
    return;
  }

  const html = visible
    .slice(0, 60)
    .map((cluster, idx) => {
      const { lead, related, sourceCount, ageHours, score, isRead, isBreaking, matchedBoosts } =
        cluster;
      const isSaved = savedIds.has(lead.id);
      const fb = profile.feedback[lead.id];
      const rankStr = String(idx + 1).padStart(2, "0");

      if (idx === 0 && !q) {
        return `
          <article class="lead-story ${isRead ? "is-read" : ""}" data-cluster-id="${escapeHtml(cluster.id)}">
            <div class="lead-kicker-row">
              <span class="kicker ${isBreaking ? "kicker-breaking" : ""}">
                ${isBreaking ? "● Destaque agora · " : "Manchete · "}${escapeHtml(lead.sourceName)} · ${formatAgeShort(ageHours)}
              </span>
              <span class="score-tag" title="Pontuação do algoritmo">IDX ${score}</span>
            </div>

            <h2 class="lead-headline">${escapeHtml(lead.title)}</h2>

            ${
              lead.image
                ? `<div class="lead-image-wrap"><img class="lead-image" src="${escapeHtml(lead.image)}" alt="" loading="lazy" onerror="this.parentElement.remove()" /></div>`
                : ""
            }

            ${lead.summary ? `<p class="lead-summary">${escapeHtml(lead.summary)}</p>` : ""}

            <div class="story-footer">
              <div class="story-badges">
                ${
                  sourceCount > 1
                    ? `<span class="coverage-badge">▤ Coberto por ${sourceCount} fontes</span>`
                    : `<span class="mono-meta">${escapeHtml(lead.sourceCategory)}</span>`
                }
                ${
                  matchedBoosts.length > 0
                    ? `<span class="boost-badge">+ ${escapeHtml(matchedBoosts[0])}</span>`
                    : ""
                }
              </div>

              <div class="story-quick-actions">
                <button type="button" class="mini-btn ${fb === "up" ? "is-active" : ""}" data-action="up" data-id="${escapeHtml(cluster.id)}" title="Mais como isso">↑</button>
                <button type="button" class="mini-btn ${fb === "down" ? "is-active" : ""}" data-action="down" data-id="${escapeHtml(cluster.id)}" title="Menos como isso">↓</button>
                <button type="button" class="mini-btn ${isSaved ? "is-active" : ""}" data-action="save" data-id="${escapeHtml(cluster.id)}" title="Salvar">${isSaved ? "⚑" : "⚐"}</button>
              </div>
            </div>

            ${
              related.length > 0
                ? `<div class="related-inline">
                    ${related
                      .slice(0, 2)
                      .map(
                        (r) => `
                        <div class="related-inline-item">
                          <span class="related-inline-source">${escapeHtml(r.sourceName)}</span>
                          <span>${escapeHtml(r.title)}</span>
                        </div>
                      `,
                      )
                      .join("")}
                  </div>`
                : ""
            }
          </article>
        `;
      }

      return `
        <article class="story-row ${isRead ? "is-read" : ""}" data-cluster-id="${escapeHtml(cluster.id)}">
          <div class="story-grid">
            <div class="story-body">
              <div class="story-meta-top">
                <span class="rank-num">${rankStr}</span>
                <span class="source-label">${escapeHtml(lead.sourceName)}</span>
                <span>· ${formatAgeShort(ageHours)}</span>
                <span>· IDX ${score}</span>
              </div>
              <h3 class="story-headline">${escapeHtml(lead.title)}</h3>
              ${lead.summary ? `<p class="story-excerpt">${escapeHtml(lead.summary)}</p>` : ""}

              <div class="story-footer">
                <div class="story-badges">
                  ${
                    sourceCount > 1
                      ? `<span class="coverage-badge">▤ ${sourceCount} fontes</span>`
                      : `<span class="mono-meta">${escapeHtml(lead.sourceCategory)}</span>`
                  }
                  ${
                    matchedBoosts.length > 0
                      ? `<span class="boost-badge">+ ${escapeHtml(matchedBoosts[0])}</span>`
                      : ""
                  }
                </div>

                <div class="story-quick-actions">
                  <button type="button" class="mini-btn ${fb === "up" ? "is-active" : ""}" data-action="up" data-id="${escapeHtml(cluster.id)}" title="Mais como isso">↑</button>
                  <button type="button" class="mini-btn ${fb === "down" ? "is-active" : ""}" data-action="down" data-id="${escapeHtml(cluster.id)}" title="Menos como isso">↓</button>
                  <button type="button" class="mini-btn ${isSaved ? "is-active" : ""}" data-action="save" data-id="${escapeHtml(cluster.id)}" title="Salvar">${isSaved ? "⚑" : "⚐"}</button>
                </div>
              </div>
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

  els.feedContainer.innerHTML = html;
}

// --------------------------------------------------------------------------
// Story Sheet Modal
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

  els.sheetMeta.textContent = `${cluster.lead.sourceName} · ${cluster.lead.sourceCategory} · há ${formatAgeShort(cluster.ageHours)} · IDX ${cluster.score}`;
  els.sheetTitle.textContent = cluster.lead.title;
  els.sheetSummary.textContent =
    cluster.lead.summary || "Resumo não fornecido pelo feed RSS. Abra a matéria original para leitura completa.";
  els.sheetOpenLink.href = cluster.lead.link;

  els.sheetBtnSave.textContent = isSaved ? "Salvo ✓" : "Salvar";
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
  els.sourcesCountLabel.textContent = `${profile.sources.length} fontes em "${profile.name}"`;

  if (profile.sources.length === 0) {
    els.sourcesList.innerHTML = `
      <div class="empty-state">
        <h3>Nenhuma fonte cadastrada</h3>
        <p>Adicione um feed RSS acima ou importe um arquivo OPML.</p>
      </div>
    `;
    return;
  }

  const weightLabels = { 1: "Baixo", 2: "Normal", 3: "Alto" };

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
          <button type="button" class="weight-btn" data-src-action="weight" data-id="${escapeHtml(src.id)}" title="Mudar peso no algoritmo">
            Peso: ${weightLabels[src.weight || 2]}
          </button>
          <button type="button" class="ghost-btn" data-src-action="toggle" data-id="${escapeHtml(src.id)}">
            ${src.enabled ? "Ativa" : "Pausada"}
          </button>
          <button type="button" class="ghost-btn danger-text" data-src-action="delete" data-id="${escapeHtml(src.id)}" aria-label="Remover fonte">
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
    showToast("Digite o endereço de um site ou feed primeiro.");
    return;
  }

  els.btnDiscoverFeed.textContent = "Buscando...";
  els.btnDiscoverFeed.disabled = true;
  els.discoveredFeeds.classList.add("is-hidden");

  try {
    const res = await fetch(`/api/discover?url=${encodeURIComponent(raw)}`);
    const data = await res.json();
    if (!data.ok || !data.feeds || data.feeds.length === 0) {
      showToast(data.error || "Nenhum feed RSS encontrado neste endereço.");
      return;
    }

    if (data.feeds.length === 1) {
      els.inputSourceUrl.value = data.feeds[0].url;
      if (!els.inputSourceName.value.trim()) {
        els.inputSourceName.value = data.feeds[0].title;
      }
      showToast("Feed RSS detectado!");
      return;
    }

    els.discoveredFeeds.innerHTML = data.feeds
      .slice(0, 6)
      .map(
        (f) => `
        <div class="discovered-item">
          <span>${escapeHtml(f.title)}</span>
          <button type="button" class="ghost-btn" data-pick-url="${escapeHtml(f.url)}" data-pick-title="${escapeHtml(f.title)}">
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
        <p>Toque em ⚐ em qualquer notícia para guardar para ler depois.</p>
      </div>
    `;
    return;
  }

  els.savedList.innerHTML = profile.savedItems
    .map(
      (item) => `
      <article class="story-row">
        <div class="story-meta-top">
          <span class="source-label">${escapeHtml(item.sourceName)}</span>
          <span>· ${escapeHtml(item.category || "Geral")}</span>
        </div>
        <h3 class="story-headline">
          <a href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none;">
            ${escapeHtml(item.title)} ↗
          </a>
        </h3>
        ${item.summary ? `<p class="story-excerpt">${escapeHtml(item.summary)}</p>` : ""}
        <div class="story-footer">
          <span class="mono-meta">Salvo em ${new Date(item.savedAt).toLocaleDateString("pt-BR")}</span>
          <button type="button" class="ghost-btn danger-text" data-remove-saved="${escapeHtml(item.id)}">Remover</button>
        </div>
      </article>
    `,
    )
    .join("");
}

// --------------------------------------------------------------------------
// Profile & Algorithm View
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
          <div class="source-url">${p.sources.length} fontes · ${p.savedItems.length} salvos · ${Object.keys(p.affinities || {}).length} sinais aprendidos</div>
        </div>
        <div class="source-controls">
          ${
            p.id !== active.id
              ? `<button type="button" class="secondary-btn" data-prof-action="switch" data-id="${escapeHtml(p.id)}">Usar</button>`
              : ""
          }
          ${
            appState.profiles.length > 1
              ? `<button type="button" class="ghost-btn danger-text" data-prof-action="delete" data-id="${escapeHtml(p.id)}" aria-label="Excluir perfil">✕</button>`
              : ""
          }
        </div>
      </div>
    `,
    )
    .join("");

  // Tuning sliders
  const t = active.tuning;
  els.sliderCorroboration.value = t.corroboration;
  els.valCorroboration.textContent = `${Number(t.corroboration).toFixed(1)}×`;
  els.sliderRecency.value = t.recency;
  els.valRecency.textContent = `${Number(t.recency).toFixed(1)}×`;
  els.sliderPersonalization.value = t.personalization;
  els.valPersonalization.textContent = `${Number(t.personalization).toFixed(1)}×`;
  els.sliderHalflife.value = t.halfLifeHours;
  els.valHalflife.textContent = `${t.halfLifeHours}h`;

  // Keywords
  els.inputBoostKeywords.value = (active.boostKeywords || []).join(", ");
  els.inputMuteKeywords.value = (active.muteKeywords || []).join(", ");

  // Learned tokens
  const topTokens = Object.entries(active.affinities || {})
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 16);

  if (topTokens.length === 0) {
    els.learnedTokens.innerHTML = `<span class="mono-meta">Leia, salve ou avalie notícias (↑/↓) para o algoritmo aprender seu perfil.</span>`;
  } else {
    els.learnedTokens.innerHTML = topTokens
      .map(
        ([tok, val]) =>
          `<span class="token-chip">${escapeHtml(tok)} ${val > 0 ? `+${val}` : val}</span>`,
      )
      .join("");
  }

  // Settings toggles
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
// Event Wiring
// --------------------------------------------------------------------------
function bindEvents() {
  // Bottom Nav
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Quick Profile pill -> jump to profile tab
  els.btnProfilePill.addEventListener("click", () => switchTab("profile"));

  // Theme toggle (Paper White <-> Paper Black)
  els.btnThemeToggle.addEventListener("click", () => {
    appState.settings.theme =
      appState.settings.theme === "paper-white" ? "paper-black" : "paper-white";
    saveState(appState);
    applyAppearance();
    if (currentTab === "profile") renderProfileView();
    showToast(
      appState.settings.theme === "paper-black" ? "Tema Paper Black" : "Tema Paper White",
    );
  });

  // Refresh button
  els.btnRefresh.addEventListener("click", () => {
    if (!isLoading) refreshFeeds(true);
  });

  // Mode tabs (Para Você / Principais / Recentes)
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

  // Search toggle & input
  els.btnSearchToggle.addEventListener("click", () => {
    const open = els.searchDrawer.classList.toggle("is-hidden");
    els.btnSearchToggle.classList.toggle("is-active", !open);
    if (!open) els.inputSearch.focus();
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

  // Category strip
  els.categoryStrip.addEventListener("click", (e) => {
    const btn = e.target.closest(".cat-chip");
    if (!btn) return;
    currentCategory = btn.dataset.category;
    renderCategoryStrip();
    renderFeed();
  });

  // Feed item clicks & quick actions
  els.feedContainer.addEventListener("click", (e) => {
    const actionBtn = e.target.closest("[data-action]");
    if (actionBtn) {
      e.stopPropagation();
      const action = actionBtn.dataset.action;
      const cluster = rankedClusters.find((c) => c.id === actionBtn.dataset.id);
      if (!cluster) return;
      const profile = getActiveProfile(appState);

      if (action === "save") {
        const saved = toggleSaveItem(profile, cluster.lead, cluster.lead.allTokens);
        showToast(saved ? "Salvo para ler depois" : "Removido dos salvos");
      } else if (action === "up" || action === "down") {
        const next = setItemFeedback(
          profile,
          cluster.lead.id,
          action,
          cluster.lead.allTokens,
        );
        showToast(
          next === "up"
            ? "Algoritmo ajustado: mais notícias assim"
            : next === "down"
              ? "Algoritmo ajustado: menos notícias assim"
              : "Avaliação removida",
        );
      }

      saveState(appState);
      recomputeRanking();
      renderFeed();
      return;
    }

    const article = e.target.closest("[data-cluster-id]");
    if (article) {
      openStorySheet(article.dataset.clusterId);
    }
  });

  // Story Sheet events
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
    els.sheetBtnSave.textContent = saved ? "Salvo ✓" : "Salvar";
    renderFeed();
    showToast(saved ? "Salvo para ler depois" : "Removido dos salvos");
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
  });

  // Sources View events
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
      showToast("Essa fonte já está cadastrada neste perfil.");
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
    showToast(`Fonte "${name}" adicionada`);
    refreshFeeds(false);
  });

  els.sourcesList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-src-action]");
    if (!btn) return;
    const profile = getActiveProfile(appState);
    const src = profile.sources.find((s) => s.id === btn.dataset.id);
    if (!src) return;

    const action = btn.dataset.srcAction;
    if (action === "toggle") {
      src.enabled = !src.enabled;
    } else if (action === "weight") {
      src.weight = src.weight === 3 ? 1 : (src.weight || 2) + 1;
    } else if (action === "delete") {
      profile.sources = profile.sources.filter((s) => s.id !== src.id);
      showToast(`Fonte "${src.name}" removida`);
    }

    saveState(appState);
    renderSourcesView();
    renderCategoryStrip();
    recomputeRanking();
  });

  // OPML Import / Export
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
      const text = await file.text();
      const imported = parseOpml(text);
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
      showToast(`${added} fontes importadas via OPML`);
      if (added > 0) refreshFeeds(false);
    } catch (err) {
      showToast(err.message || "Falha ao ler arquivo OPML");
    } finally {
      e.target.value = "";
    }
  });

  // Saved View remove
  els.savedList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-saved]");
    if (!btn) return;
    const profile = getActiveProfile(appState);
    profile.savedItems = profile.savedItems.filter(
      (s) => s.id !== btn.dataset.removeSaved,
    );
    saveState(appState);
    renderSavedView();
    showToast("Removido dos salvos");
  });

  // Profile View: switch / delete / create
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
      showToast(`Perfil alterado para ${getActiveProfile(appState).name}`);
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
    showToast(`Perfil "${name}" criado e ativado`);
    refreshFeeds(false);
  });

  // Algorithm sliders
  const bindSlider = (el, key, labelEl, suffix) => {
    el.addEventListener("input", () => {
      const profile = getActiveProfile(appState);
      const val = Number(el.value);
      profile.tuning[key] = val;
      labelEl.textContent =
        suffix === "h" ? `${val}h` : `${val.toFixed(1)}×`;
      saveState(appState);
      recomputeRanking();
    });
  };
  bindSlider(els.sliderCorroboration, "corroboration", els.valCorroboration, "×");
  bindSlider(els.sliderRecency, "recency", els.valRecency, "×");
  bindSlider(els.sliderPersonalization, "personalization", els.valPersonalization, "×");
  bindSlider(els.sliderHalflife, "halfLifeHours", els.valHalflife, "h");

  // Boost / Mute keywords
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
    showToast("Palavras prioritárias atualizadas");
  });

  els.inputMuteKeywords.addEventListener("change", () => {
    const profile = getActiveProfile(appState);
    profile.muteKeywords = parseKeywords(els.inputMuteKeywords.value);
    saveState(appState);
    recomputeRanking();
    showToast("Palavras silenciadas atualizadas");
  });

  els.btnResetAffinity.addEventListener("click", () => {
    const profile = getActiveProfile(appState);
    profile.affinities = {};
    profile.feedback = {};
    saveState(appState);
    renderProfileView();
    recomputeRanking();
    showToast("Histórico de afinidade zerado");
  });

  // Reading & Appearance toggles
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

  // Full JSON Backup Export / Import
  els.btnExportJson.addEventListener("click", () => {
    downloadFile(
      `folio-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(appState, null, 2),
      "application/json",
    );
    showToast("Backup JSON exportado");
  });

  els.inputImportJson.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || !Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
        throw new Error("Arquivo de backup inválido.");
      }
      appState = parsed;
      saveState(appState);
      applyAppearance();
      renderHeaderProfile();
      renderCategoryStrip();
      renderProfileView();
      showToast("Backup restaurado com sucesso");
      refreshFeeds(false);
    } catch (err) {
      showToast(err.message || "Erro ao importar JSON");
    } finally {
      e.target.value = "";
    }
  });
}

// --------------------------------------------------------------------------
// Bootstrap
// --------------------------------------------------------------------------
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
