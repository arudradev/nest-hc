const LOCAL_API_URL = './api/events';
const UPSTREAM_API_URL = 'https://hackclub.com/api/v1/events';
const FALLBACK_URL = './data/events.json';
const THEME_STORAGE_KEY = 'hc-hub-theme';
const SAVED_STORAGE_KEY = 'hc-hub-saved';
const WELCOME_STORAGE_KEY = 'hc-hub-welcome-ack';
const PAGE_SIZE = 48;
const DAY_MS = 86_400_000;

function loadSavedSet() {
  try {
    const raw = localStorage.getItem(SAVED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

const state = {
  events: [],
  meta: null,
  source: 'loading',
  status: 'all',
  sourceFilter: 'all',
  format: 'all',
  topic: 'all',
  sort: 'featured',
  search: '',
  view: 'grid',
  visibleLimit: PAGE_SIZE,
  timelineMode: 'all',
  timelineCollapsed: false,
  savedIds: loadSavedSet(),
};

let fetchController = null;

const els = {
  syncStatus: document.getElementById('sync-status'),
  syncText: document.getElementById('sync-text'),
  themeToggle: document.getElementById('theme-toggle'),
  themeIcon: document.getElementById('theme-icon'),
  statTotal: document.getElementById('stat-total'),
  statOngoing: document.getElementById('stat-ongoing'),
  statUpcoming: document.getElementById('stat-upcoming'),
  statEnded: document.getElementById('stat-ended'),
  statUnlisted: document.getElementById('stat-unlisted'),
  countAll: document.getElementById('count-all'),
  countOngoing: document.getElementById('count-ongoing'),
  countUpcoming: document.getElementById('count-upcoming'),
  countEnded: document.getElementById('count-ended'),
  countUnlisted: document.getElementById('count-unlisted'),
  countSaved: document.getElementById('count-saved'),
  searchInput: document.getElementById('search-input'),
  clearSearch: document.getElementById('clear-search'),
  sourceSelect: document.getElementById('source-select'),
  formatSelect: document.getElementById('format-select'),
  sortSelect: document.getElementById('sort-select'),
  topicChips: document.getElementById('topic-chips'),
  resultsSummary: document.getElementById('results-summary'),
  resetFilters: document.getElementById('reset-filters'),
  refreshBtn: document.getElementById('refresh-btn'),
  errorBanner: document.getElementById('error-banner'),
  errorMessage: document.getElementById('error-message'),
  retryBtn: document.getElementById('retry-btn'),
  loadingSkeleton: document.getElementById('loading-skeleton'),
  timelineSection: document.getElementById('timeline-section'),
  timelineSubtitle: document.getElementById('timeline-subtitle'),
  timelineScroll: document.getElementById('timeline-scroll'),
  timelineChart: document.getElementById('timeline-chart'),
  timelineEmpty: document.getElementById('timeline-empty'),
  timelineToggle: document.getElementById('timeline-toggle'),
  tlCountAll: document.getElementById('tl-count-all'),
  tlCountUrgent: document.getElementById('tl-count-urgent'),
  tlCountTimed: document.getElementById('tl-count-timed'),
  tlCountIndef: document.getElementById('tl-count-indef'),
  tlTooltip: document.getElementById('tl-tooltip'),
  eventsGrid: document.getElementById('events-grid'),
  eventsTableWrap: document.getElementById('events-table-wrap'),
  eventsTableBody: document.getElementById('events-table-body'),
  paginationBar: document.getElementById('pagination-bar'),
  paginationInfo: document.getElementById('pagination-info'),
  loadMoreBtn: document.getElementById('load-more-btn'),
  showAllBtn: document.getElementById('show-all-btn'),
  emptyState: document.getElementById('empty-state'),
  emptyMessage: document.getElementById('empty-message'),
  emptyPullBtn: document.getElementById('empty-pull-btn'),
  emptyPullStatus: document.getElementById('empty-pull-status'),
  emptyResetBtn: document.getElementById('empty-reset-btn'),
  footerMeta: document.getElementById('footer-meta'),
  toastContainer: document.getElementById('toast-container'),
  modal: document.getElementById('event-modal'),
  modalBackdrop: document.getElementById('modal-backdrop'),
  modalClose: document.getElementById('modal-close'),
  modalBanner: document.getElementById('modal-banner'),
  modalBadges: document.getElementById('modal-badges'),
  modalTitle: document.getElementById('modal-title'),
  modalDescription: document.getElementById('modal-description'),
  modalDetails: document.getElementById('modal-details'),
  modalLinks: document.getElementById('modal-links'),
  openPullModalBtn: document.getElementById('open-pull-modal'),
  pullModal: document.getElementById('pull-modal'),
  pullModalBackdrop: document.getElementById('pull-modal-backdrop'),
  pullModalClose: document.getElementById('pull-modal-close'),
  pullForm: document.getElementById('pull-form'),
  pullTargetInput: document.getElementById('pull-target-input'),
  pullStartInput: document.getElementById('pull-start-input'),
  pullEndInput: document.getElementById('pull-end-input'),
  pullStatusSelect: document.getElementById('pull-status-select'),
  pullFormatSelect: document.getElementById('pull-format-select'),
  pullFormFeedback: document.getElementById('pull-form-feedback'),
  pullSubmitBtn: document.getElementById('pull-submit-btn'),
  pullCancelBtn: document.getElementById('pull-cancel-btn'),
  openApiModalBtn: document.getElementById('open-api-modal'),
  apiModal: document.getElementById('api-modal'),
  apiModalBackdrop: document.getElementById('api-modal-backdrop'),
  apiModalClose: document.getElementById('api-modal-close'),
  apiPresets: document.getElementById('api-presets'),
  apiPathInput: document.getElementById('api-path-input'),
  apiRunBtn: document.getElementById('api-run-btn'),
  apiCopyCurlBtn: document.getElementById('api-copy-curl-btn'),
  apiOutput: document.getElementById('api-output'),
  openFilteredRssBtn: document.getElementById('open-filtered-rss'),
  timelineRssBtn: document.getElementById('timeline-rss-btn'),
  openRssModalBtn: document.getElementById('open-rss-modal'),
  rssModal: document.getElementById('rss-modal'),
  rssModalBackdrop: document.getElementById('rss-modal-backdrop'),
  rssModalClose: document.getElementById('rss-modal-close'),
  rssPresets: document.getElementById('rss-presets'),
  rssSearchInput: document.getElementById('rss-search-input'),
  rssClearSearch: document.getElementById('rss-clear-search'),
  rssFeedSummary: document.getElementById('rss-feed-summary'),
  rssCopySlackBtn: document.getElementById('rss-copy-slack-btn'),
  rssCopyUrlBtn: document.getElementById('rss-copy-url-btn'),
  rssOpenRawLink: document.getElementById('rss-open-raw-link'),
  rssCaptchaGate: document.getElementById('rss-captcha-gate'),
  rssCaptchaPrompt: document.getElementById('rss-captcha-prompt'),
  rssCaptchaSvg: document.getElementById('rss-captcha-svg'),
  rssCaptchaRefresh: document.getElementById('rss-captcha-refresh'),
  rssCaptchaAnswer: document.getElementById('rss-captcha-answer'),
  rssCaptchaSubmit: document.getElementById('rss-captcha-submit'),
  rssCaptchaFeedback: document.getElementById('rss-captcha-feedback'),
  rssFeedList: document.getElementById('rss-feed-list'),
  welcomeGate: document.getElementById('welcome-gate'),
  welcomeHoldBtn: document.getElementById('welcome-hold-btn'),
  welcomeHoldFill: document.getElementById('welcome-hold-fill'),
  welcomeHoldLabel: document.getElementById('welcome-hold-label'),
  welcomeHoldHint: document.getElementById('welcome-hold-hint'),
};

function showToast(message, isError = false) {
  const toast = document.createElement('div');
  toast.className = `toast${isError ? ' is-error' : ''}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3400);
}

function updateThemeIcon() {
  const isDark = document.documentElement.classList.contains('dark');
  els.themeIcon.textContent = isDark ? '☀' : '☾';
}

function toggleTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  try {
    localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
  } catch {
    // ignore storage quota errors
  }
  updateThemeIcon();
}

function saveBookmarksToStorage() {
  try {
    localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify([...state.savedIds]));
  } catch {
    // ignore storage quota errors
  }
}

function toggleBookmark(event) {
  const key = event.slug || event.id;
  if (state.savedIds.has(key)) {
    state.savedIds.delete(key);
    showToast(`Removed "${event.name}" from saved`);
  } else {
    state.savedIds.add(key);
    showToast(`Saved "${event.name}"`);
  }
  saveBookmarksToStorage();
  updateStats();
  render();
}

function isBookmarked(event) {
  return state.savedIds.has(event.slug || event.id);
}

function safeHttpUrl(url) {
  if (!url || typeof url !== 'string') return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

function normalizeEvent(raw) {
  return {
    id: String(raw.id || raw.slug || ''),
    slug: String(raw.slug || ''),
    name: String(raw.name || 'Untitled Event').trim(),
    description: raw.description ? String(raw.description).trim() : '',
    url: safeHttpUrl(raw.url),
    status: raw.status || 'ended',
    startDate: raw.startDate || null,
    endDate: raw.endDate || null,
    announcedAt: raw.announcedAt || null,
    format: raw.format || null,
    inPerson: raw.inPerson || null,
    projectTypes: Array.isArray(raw.projectTypes) ? raw.projectTypes : [],
    slackChannel: raw.slackChannel ? String(raw.slackChannel).trim() : null,
    slackUrl: safeHttpUrl(raw.slackUrl),
    requirements: raw.requirements ? String(raw.requirements).trim() : null,
    pinned: Boolean(raw.pinned),
    logoUrl: safeHttpUrl(raw.logoUrl),
    background: raw.background || null,
    theme: raw.theme || null,
    unlisted: Boolean(raw.unlisted),
    source: raw.source || 'official',
  };
}

function parseUtcDay(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function getTodayUtcMs() {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

function formatDate(dateStr) {
  if (!dateStr) return null;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function formatDateRange(start, end) {
  const s = formatDate(start);
  const e = formatDate(end);
  if (s && e) return `${s} – ${e}`;
  if (s) return `Starts ${s}`;
  if (e) return `Ends ${e}`;
  return 'Dates TBA';
}

function formatDurationDays(days) {
  if (days <= 0) return 'Ends today';
  if (days === 1) return '1 day left';
  if (days < 45) return `${days} days left`;
  const months = Math.floor(days / 30);
  const remDays = days % 30;
  return remDays > 0 ? `${months}mo ${remDays}d left` : `${months}mo left`;
}

function getCountdownInfo(event) {
  if (event.status !== 'ongoing' && event.status !== 'upcoming') return null;
  const todayMs = getTodayUtcMs();
  const startMs = parseUtcDay(event.startDate);
  const endMs = parseUtcDay(event.endDate);

  if (endMs === null) {
    if (event.status === 'upcoming' && startMs && startMs > todayMs) {
      const startsIn = Math.ceil((startMs - todayMs) / DAY_MS);
      return { text: `Starts in ${startsIn}d · ∞`, urgent: false };
    }
    return { text: '∞ Indefinite', urgent: false };
  }

  const daysLeft = Math.ceil((endMs - todayMs) / DAY_MS);
  if (event.status === 'upcoming' && startMs && startMs > todayMs) {
    const startsIn = Math.ceil((startMs - todayMs) / DAY_MS);
    return { text: `Starts in ${startsIn}d`, urgent: false };
  }
  return { text: formatDurationDays(daysLeft), urgent: daysLeft <= 14 };
}

function formatLabel(format) {
  if (format === 'online') return 'Online';
  if (format === 'in-person') return 'In-person';
  if (format === 'both') return 'Hybrid';
  return null;
}

function statusLabel(status) {
  if (status === 'ongoing') return 'Ongoing';
  if (status === 'upcoming') return 'Upcoming';
  if (status === 'ended') return 'Ended';
  if (status === 'unlisted') return 'Site Programs';
  return status;
}

function isLightSolidColor(color) {
  if (!color || typeof color !== 'string') return false;
  const c = color.trim().toLowerCase();
  return c === '#fff' || c === '#ffffff' || c === 'white' || c === '#f5f5f5';
}

function applyBannerStyle(bannerEl, event) {
  bannerEl.style.background = '';
  bannerEl.style.backgroundImage = '';
  bannerEl.classList.remove('solid-light');

  const bg = event.background;
  const accent = event.theme?.accent || '#ec3750';
  const baseColor = bg?.color || accent || '#1f2430';

  if (bg?.type === 'image' && safeHttpUrl(bg.imageUrl)) {
    bannerEl.style.background = baseColor;
    bannerEl.style.backgroundImage = `url("${safeHttpUrl(bg.imageUrl)}")`;
    bannerEl.style.backgroundSize = 'cover';
    bannerEl.style.backgroundPosition = 'center';
  } else if (bg?.color) {
    bannerEl.style.background = bg.color;
    if (isLightSolidColor(bg.color)) {
      bannerEl.classList.add('solid-light');
    }
  } else {
    bannerEl.style.background = `linear-gradient(135deg, ${accent}, #1f2430)`;
  }
}

function createMonogram(event) {
  const mono = document.createElement('div');
  mono.className = 'event-monogram';
  mono.textContent = (event.name[0] || 'H').toUpperCase();
  const isLight =
    event.background?.type !== 'image' && isLightSolidColor(event.background?.color);
  mono.style.color = isLight ? '#17171d' : '#ffffff';
  if (isLight) {
    mono.style.background = 'rgba(23, 23, 29, 0.08)';
    mono.style.borderColor = 'rgba(23, 23, 29, 0.14)';
  }
  return mono;
}

function createBannerVisual(event) {
  if (event.logoUrl) {
    const img = document.createElement('img');
    img.className = 'event-logo';
    img.src = event.logoUrl;
    img.alt = `${event.name} logo`;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => {
      img.replaceWith(createMonogram(event));
    });
    return img;
  }
  return createMonogram(event);
}

function createBadge(text, className) {
  const span = document.createElement('span');
  span.className = `badge ${className}`;
  span.textContent = text;
  return span;
}

function statusRank(status) {
  if (status === 'ongoing') return 0;
  if (status === 'upcoming') return 1;
  if (status === 'unlisted') return 2;
  return 3;
}

function sortEvents(list, mode) {
  const copy = [...list];
  copy.sort((a, b) => {
    if (mode === 'name-asc') {
      return a.name.localeCompare(b.name);
    }
    if (mode === 'deadline-asc') {
      const endA = parseUtcDay(a.endDate) ?? Number.MAX_SAFE_INTEGER;
      const endB = parseUtcDay(b.endDate) ?? Number.MAX_SAFE_INTEGER;
      const activeA = a.status === 'ongoing' || a.status === 'upcoming' ? 0 : 1;
      const activeB = b.status === 'ongoing' || b.status === 'upcoming' ? 0 : 1;
      if (activeA !== activeB) return activeA - activeB;
      if (endA !== endB) return endA - endB;
      return a.name.localeCompare(b.name);
    }
    if (mode === 'start-desc') {
      return (b.startDate || '').localeCompare(a.startDate || '');
    }
    if (mode === 'announced-desc') {
      return (b.announcedAt || '').localeCompare(a.announcedAt || '');
    }
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const rankDiff = statusRank(a.status) - statusRank(b.status);
    if (rankDiff !== 0) return rankDiff;
    return (b.startDate || b.announcedAt || '').localeCompare(
      a.startDate || a.announcedAt || ''
    );
  });
  return copy;
}

function matchesSearchAndFacetFilters(ev, { ignoreStatus = false } = {}) {
  if (!ignoreStatus) {
    if (state.status === 'unlisted') {
      if (!ev.unlisted) return false;
    } else if (state.status === 'saved') {
      if (!isBookmarked(ev)) return false;
    } else if (state.status !== 'all' && ev.status !== state.status) {
      return false;
    }
  }

  if (state.sourceFilter === 'official' && ev.unlisted) return false;
  if (
    state.sourceFilter === 'site-programs' &&
    ev.source !== 'site-programs' &&
    ev.source !== 'site-programs+pulled'
  ) {
    return false;
  }
  if (
    state.sourceFilter === 'pulled' &&
    ev.source !== 'pulled' &&
    ev.source !== 'site-programs+pulled'
  ) {
    return false;
  }

  if (state.format !== 'all' && ev.format !== state.format) return false;
  if (state.topic !== 'all' && !ev.projectTypes.includes(state.topic)) return false;

  const q = state.search.trim().toLowerCase();
  if (q) {
    const haystack = [
      ev.name,
      ev.slug,
      ev.description,
      ev.requirements,
      ev.slackChannel,
      ev.inPerson?.location,
      ev.url,
      ...ev.projectTypes,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

function getFilteredEvents() {
  return sortEvents(
    state.events.filter((ev) => matchesSearchAndFacetFilters(ev)),
    state.sort
  );
}

function renderTopicChips() {
  const counts = new Map();
  for (const ev of state.events) {
    for (const topic of ev.projectTypes) {
      counts.set(topic, (counts.get(topic) || 0) + 1);
    }
  }

  const topics = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  els.topicChips.replaceChildren();

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = `chip ${state.topic === 'all' ? 'active' : ''}`;
  allBtn.dataset.topic = 'all';
  allBtn.textContent = 'All Topics';
  els.topicChips.appendChild(allBtn);

  for (const [topic, count] of topics) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip ${state.topic === topic ? 'active' : ''}`;
    btn.dataset.topic = topic;
    btn.textContent = `${topic} (${count})`;
    els.topicChips.appendChild(btn);
  }
}

function updateStats() {
  const total = state.events.length;
  const ongoing = state.events.filter((e) => e.status === 'ongoing').length;
  const upcoming = state.events.filter((e) => e.status === 'upcoming').length;
  const ended = state.events.filter((e) => e.status === 'ended').length;
  const unlisted = state.events.filter((e) => e.unlisted).length;
  const saved = state.events.filter((e) => isBookmarked(e)).length;

  els.statTotal.textContent = total;
  els.statOngoing.textContent = ongoing;
  els.statUpcoming.textContent = upcoming;
  els.statEnded.textContent = ended;
  els.statUnlisted.textContent = unlisted;

  els.countAll.textContent = total;
  els.countOngoing.textContent = ongoing;
  els.countUpcoming.textContent = upcoming;
  els.countEnded.textContent = ended;
  els.countUnlisted.textContent = unlisted;
  els.countSaved.textContent = saved;
}

function appendCardBadges(container, event) {
  if (event.source === 'site-programs+pulled') {
    container.appendChild(createBadge('Site Programs', 'badge-unlisted'));
    container.appendChild(createBadge('Pulled', 'badge-unlisted'));
  } else if (event.source === 'pulled') {
    container.appendChild(createBadge('Pulled', 'badge-unlisted'));
  } else if (event.unlisted && event.status !== 'unlisted') {
    container.appendChild(createBadge('Site Programs', 'badge-unlisted'));
  }
  if (event.pinned) {
    container.appendChild(createBadge('Pinned', 'badge-pinned'));
  }
  container.appendChild(createBadge(statusLabel(event.status), `badge-${event.status}`));
}

function createEventCard(event) {
  const card = document.createElement('article');
  card.className = `event-card${event.pinned ? ' is-pinned' : ''}`;

  const banner = document.createElement('div');
  banner.className = 'card-banner';
  applyBannerStyle(banner, event);

  const bannerContent = document.createElement('div');
  bannerContent.className = 'banner-content';
  bannerContent.appendChild(createBannerVisual(event));

  const bannerRight = document.createElement('div');
  bannerRight.className = 'banner-right';

  const badges = document.createElement('div');
  badges.className = 'banner-badges';
  appendCardBadges(badges, event);

  const starBtn = document.createElement('button');
  starBtn.type = 'button';
  const saved = isBookmarked(event);
  starBtn.className = `bookmark-btn${saved ? ' is-saved' : ''}`;
  starBtn.textContent = saved ? '★' : '☆';
  starBtn.title = saved ? 'Remove bookmark' : 'Save program';
  starBtn.setAttribute('aria-label', starBtn.title);
  starBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleBookmark(event);
  });

  bannerRight.append(badges, starBtn);
  banner.append(bannerContent, bannerRight);

  const body = document.createElement('div');
  body.className = 'card-body';

  const titleRow = document.createElement('div');
  titleRow.className = 'card-title-row';
  const title = document.createElement('h2');
  title.className = 'card-title';
  title.textContent = event.name;
  titleRow.appendChild(title);

  const desc = document.createElement('p');
  desc.className = `card-description${event.description ? '' : ' is-missing'}`;
  desc.textContent = event.description || 'No description provided in the API.';

  const meta = document.createElement('div');
  meta.className = 'card-meta';

  const dateLine = document.createElement('div');
  dateLine.className = 'meta-line';
  const dateText = document.createElement('span');
  dateText.textContent = formatDateRange(event.startDate, event.endDate);
  dateLine.appendChild(dateText);

  const countdown = getCountdownInfo(event);
  if (countdown) {
    const cdPill = document.createElement('span');
    cdPill.className = `countdown-pill${countdown.urgent ? ' is-urgent' : ''}`;
    cdPill.textContent = countdown.text;
    dateLine.appendChild(cdPill);
  }

  const fmt = formatLabel(event.format);
  if (fmt) {
    const fmtPill = document.createElement('span');
    fmtPill.className = 'meta-pill';
    fmtPill.textContent = fmt;
    dateLine.appendChild(fmtPill);
  }
  meta.appendChild(dateLine);

  if (event.inPerson?.location) {
    const locLine = document.createElement('div');
    locLine.className = 'meta-line';
    locLine.textContent = `Location: ${event.inPerson.location}`;
    meta.appendChild(locLine);
  }

  if (event.requirements) {
    const reqLine = document.createElement('div');
    reqLine.className = 'meta-line';
    reqLine.textContent = `Note: ${event.requirements}`;
    meta.appendChild(reqLine);
  }

  if (event.projectTypes.length > 0) {
    const topicList = document.createElement('div');
    topicList.className = 'topic-list';
    for (const t of event.projectTypes) {
      const tag = document.createElement('span');
      tag.className = 'topic-tag';
      tag.textContent = t;
      topicList.appendChild(tag);
    }
    meta.appendChild(topicList);
  }

  const actions = document.createElement('div');
  actions.className = 'card-actions';

  if (event.url) {
    const visit = document.createElement('a');
    visit.className = 'btn-primary';
    visit.href = event.url;
    visit.target = '_blank';
    visit.rel = 'noopener noreferrer';
    visit.textContent = 'Visit Site';
    actions.appendChild(visit);
  } else if (event.source === 'site-programs') {
    const pullBtn = document.createElement('button');
    pullBtn.type = 'button';
    pullBtn.className = 'btn-primary';
    pullBtn.textContent = 'Pull Live Site';
    pullBtn.addEventListener('click', async () => {
      pullBtn.disabled = true;
      pullBtn.textContent = 'Pulling...';
      try {
        const updated = await pullUnlistedProgram({ target: event.slug });
        showToast(`Pulled live info for "${updated.name}"`);
        await fetchEvents(false);
      } catch (err) {
        showToast(`Auto-pull failed: ${err.message} — enter custom URL`, true);
        openPullModal(event.slug);
      } finally {
        pullBtn.disabled = false;
      }
    });
    actions.appendChild(pullBtn);
  }

  const detailsBtn = document.createElement('button');
  detailsBtn.type = 'button';
  detailsBtn.className =
    event.url || event.source === 'site-programs' ? 'btn-secondary' : 'btn-primary';
  detailsBtn.textContent = 'Details';
  detailsBtn.addEventListener('click', () => openModal(event));
  actions.appendChild(detailsBtn);

  if (event.slackUrl) {
    const slack = document.createElement('a');
    slack.className = 'btn-secondary slack-btn';
    slack.href = event.slackUrl;
    slack.target = '_blank';
    slack.rel = 'noopener noreferrer';
    slack.textContent = event.slackChannel ? `#${event.slackChannel}` : 'Slack';
    actions.appendChild(slack);
  }

  body.append(titleRow, desc, meta, actions);
  card.append(banner, body);
  return card;
}

function createTableRow(event) {
  const tr = document.createElement('tr');

  // Program cell
  const tdName = document.createElement('td');
  const wrap = document.createElement('div');
  wrap.className = 'table-name-cell';

  const star = document.createElement('button');
  star.type = 'button';
  const saved = isBookmarked(event);
  star.className = 'text-btn';
  star.textContent = saved ? '★' : '☆';
  star.title = saved ? 'Remove bookmark' : 'Save program';
  star.addEventListener('click', () => toggleBookmark(event));

  const nameBtn = document.createElement('button');
  nameBtn.type = 'button';
  nameBtn.className = 'table-name-btn';
  nameBtn.textContent = event.name;
  nameBtn.addEventListener('click', () => openModal(event));

  wrap.append(star, nameBtn);
  tdName.appendChild(wrap);

  // Status cell
  const tdStatus = document.createElement('td');
  tdStatus.appendChild(
    createBadge(statusLabel(event.status), `badge-${event.status}`)
  );

  // Schedule / Time left
  const tdSched = document.createElement('td');
  const cd = getCountdownInfo(event);
  tdSched.textContent = cd
    ? `${formatDateRange(event.startDate, event.endDate)} (${cd.text})`
    : formatDateRange(event.startDate, event.endDate);

  // Format
  const tdFmt = document.createElement('td');
  tdFmt.textContent = formatLabel(event.format) || '—';

  // Topics
  const tdTopics = document.createElement('td');
  tdTopics.textContent = event.projectTypes.length
    ? event.projectTypes.join(', ')
    : '—';

  // Actions
  const tdAct = document.createElement('td');
  const actWrap = document.createElement('div');
  actWrap.className = 'table-actions';

  if (event.url) {
    const a = document.createElement('a');
    a.className = 'btn-primary';
    a.href = event.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = 'Site';
    actWrap.appendChild(a);
  }
  const det = document.createElement('button');
  det.type = 'button';
  det.className = 'btn-secondary';
  det.textContent = 'Details';
  det.addEventListener('click', () => openModal(event));
  actWrap.appendChild(det);

  tdAct.appendChild(actWrap);
  tr.append(tdName, tdStatus, tdSched, tdFmt, tdTopics, tdAct);
  return tr;
}

function addDetailRow(dl, label, value) {
  if (!value) return;
  const wrap = document.createElement('div');
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  wrap.append(dt, dd);
  dl.appendChild(wrap);
}

function openModal(event) {
  applyBannerStyle(els.modalBanner, event);
  els.modalBanner.replaceChildren(createBannerVisual(event));

  els.modalBadges.replaceChildren();
  if (event.source === 'site-programs+pulled') {
    els.modalBadges.appendChild(createBadge('Site Programs + Pulled', 'badge-unlisted'));
  } else if (event.unlisted) {
    els.modalBadges.appendChild(createBadge('Site Programs / Unlisted', 'badge-unlisted'));
  }
  if (event.pinned) {
    els.modalBadges.appendChild(createBadge('Pinned', 'badge-pinned'));
  }
  els.modalBadges.appendChild(
    createBadge(statusLabel(event.status), `badge-${event.status}`)
  );
  const fmt = formatLabel(event.format);
  if (fmt) {
    els.modalBadges.appendChild(createBadge(fmt, 'badge-ended'));
  }

  els.modalTitle.textContent = event.name;
  els.modalDescription.textContent =
    event.description || 'No description was provided for this event.';

  els.modalDetails.replaceChildren();
  addDetailRow(els.modalDetails, 'Schedule', formatDateRange(event.startDate, event.endDate));
  const cd = getCountdownInfo(event);
  addDetailRow(els.modalDetails, 'Time remaining', cd ? cd.text : null);
  addDetailRow(els.modalDetails, 'Announced', formatDate(event.announcedAt));
  addDetailRow(els.modalDetails, 'In-person location', event.inPerson?.location);
  if (event.inPerson?.start || event.inPerson?.end) {
    addDetailRow(
      els.modalDetails,
      'In-person dates',
      formatDateRange(event.inPerson.start, event.inPerson.end)
    );
  }
  addDetailRow(els.modalDetails, 'Requirements', event.requirements);
  addDetailRow(
    els.modalDetails,
    'Project types',
    event.projectTypes.length ? event.projectTypes.join(', ') : null
  );
  addDetailRow(
    els.modalDetails,
    'Slack channel',
    event.slackChannel ? `#${event.slackChannel}` : null
  );
  addDetailRow(els.modalDetails, 'API slug', event.slug);
  addDetailRow(els.modalDetails, 'Source', event.source);

  els.modalLinks.replaceChildren();
  if (event.url) {
    const link = document.createElement('a');
    link.className = 'btn-primary';
    link.href = event.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Open Event Website';
    els.modalLinks.appendChild(link);
  } else if (event.source === 'site-programs') {
    const pullBtn = document.createElement('button');
    pullBtn.type = 'button';
    pullBtn.className = 'btn-primary';
    pullBtn.textContent = `Pull from ${event.slug}.hackclub.com`;
    pullBtn.addEventListener('click', async () => {
      pullBtn.disabled = true;
      pullBtn.textContent = 'Pulling...';
      try {
        const updated = await pullUnlistedProgram({ target: event.slug });
        showToast(`Pulled "${updated.name}"`);
        await fetchEvents(false);
        const refreshed =
          state.events.find((x) => x.slug === updated.slug) || updated;
        openModal(refreshed);
      } catch (err) {
        pullBtn.disabled = false;
        pullBtn.textContent = `Auto-pull failed (${err.message})`;
        showToast(`Could not auto-pull: ${err.message}`, true);
      }
    });
    els.modalLinks.appendChild(pullBtn);
  }

  if (event.slackUrl) {
    const slack = document.createElement('a');
    slack.className = 'btn-secondary';
    slack.href = event.slackUrl;
    slack.target = '_blank';
    slack.rel = 'noopener noreferrer';
    slack.textContent = event.slackChannel
      ? `Open #${event.slackChannel} on Slack`
      : 'Open Slack Channel';
    els.modalLinks.appendChild(slack);
  }

  const bookmarkBtn = document.createElement('button');
  bookmarkBtn.type = 'button';
  bookmarkBtn.className = 'btn-secondary';
  bookmarkBtn.textContent = isBookmarked(event) ? '★ Saved' : '☆ Save Program';
  bookmarkBtn.addEventListener('click', () => {
    toggleBookmark(event);
    bookmarkBtn.textContent = isBookmarked(event) ? '★ Saved' : '☆ Save Program';
  });
  els.modalLinks.appendChild(bookmarkBtn);

  const apiLinkBtn = document.createElement('a');
  apiLinkBtn.className = 'btn-secondary';
  apiLinkBtn.href = `./api/events/${encodeURIComponent(event.slug)}`;
  apiLinkBtn.target = '_blank';
  apiLinkBtn.rel = 'noopener noreferrer';
  apiLinkBtn.textContent = 'View JSON';
  els.modalLinks.appendChild(apiLinkBtn);

  const rssLinkBtn = document.createElement('button');
  rssLinkBtn.type = 'button';
  rssLinkBtn.className = 'btn-secondary';
  rssLinkBtn.textContent = 'Program RSS';
  rssLinkBtn.addEventListener('click', () => {
    closeModal();
    openRssModal('/api/v1/events/rss', event.name);
  });
  els.modalLinks.appendChild(rssLinkBtn);

  if (event.source === 'pulled' || event.source === 'site-programs+pulled') {
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-secondary';
    removeBtn.textContent = 'Remove Pulled Data';
    removeBtn.addEventListener('click', async () => {
      removeBtn.disabled = true;
      removeBtn.textContent = 'Removing...';
      try {
        const res = await fetch(`./api/custom-events/${encodeURIComponent(event.slug)}`, {
          method: 'DELETE',
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        showToast(`Removed pulled data for "${event.name}"`);
        closeModal();
        await fetchEvents(false);
      } catch (err) {
        removeBtn.disabled = false;
        removeBtn.textContent = `Failed: ${err.message}`;
        showToast(`Delete failed: ${err.message}`, true);
      }
    });
    els.modalLinks.appendChild(removeBtn);
  }

  els.modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  els.modal.classList.add('hidden');
  document.body.style.overflow = '';
}

function showTimelineTooltip(e, title, lines) {
  els.tlTooltip.replaceChildren();
  const strong = document.createElement('strong');
  strong.textContent = title;
  els.tlTooltip.appendChild(strong);
  for (const line of lines) {
    const div = document.createElement('div');
    div.textContent = line;
    els.tlTooltip.appendChild(div);
  }
  els.tlTooltip.classList.remove('hidden');
  moveTimelineTooltip(e);
}

function moveTimelineTooltip(e) {
  const pad = 14;
  const rect = els.tlTooltip.getBoundingClientRect();
  let x = e.clientX + pad;
  let y = e.clientY + pad;
  if (x + rect.width > window.innerWidth - 10) {
    x = Math.max(10, e.clientX - rect.width - pad);
  }
  if (y + rect.height > window.innerHeight - 10) {
    y = Math.max(10, e.clientY - rect.height - pad);
  }
  els.tlTooltip.style.left = `${x}px`;
  els.tlTooltip.style.top = `${y}px`;
}

function hideTimelineTooltip() {
  els.tlTooltip.classList.add('hidden');
}

function getTimelineEvents() {
  const base = state.events.filter((ev) => {
    if (ev.status !== 'ongoing' && ev.status !== 'upcoming') return false;
    if (
      (state.status === 'ongoing' || state.status === 'upcoming') &&
      ev.status !== state.status
    ) {
      return false;
    }
    return matchesSearchAndFacetFilters(ev, { ignoreStatus: true });
  });

  const todayMs = getTodayUtcMs();
  const timed = [];
  const urgent = [];
  const indefinite = [];

  for (const ev of base) {
    const endDay = parseUtcDay(ev.endDate);
    if (endDay === null) {
      indefinite.push(ev);
    } else {
      timed.push(ev);
      const daysLeft = Math.ceil((endDay - todayMs) / DAY_MS);
      if (daysLeft <= 14) {
        urgent.push(ev);
      }
    }
  }

  timed.sort((a, b) => {
    const endA = parseUtcDay(a.endDate) ?? Number.MAX_SAFE_INTEGER;
    const endB = parseUtcDay(b.endDate) ?? Number.MAX_SAFE_INTEGER;
    if (endA !== endB) return endA - endB;
    return a.name.localeCompare(b.name);
  });

  urgent.sort((a, b) => (parseUtcDay(a.endDate) ?? 0) - (parseUtcDay(b.endDate) ?? 0));

  indefinite.sort((a, b) => {
    const startA = parseUtcDay(a.startDate) ?? 0;
    const startB = parseUtcDay(b.startDate) ?? 0;
    if (startA !== startB) return startB - startA;
    return a.name.localeCompare(b.name);
  });

  return { all: base, timed, urgent, indefinite };
}

function buildMonthColumns(axisStartMs, axisEndMs) {
  const cols = [];
  const startDate = new Date(axisStartMs);
  let y = startDate.getUTCFullYear();
  let m = startDate.getUTCMonth();

  while (Date.UTC(y, m, 1) < axisEndMs) {
    const colStart = Date.UTC(y, m, 1);
    const nextM = m === 11 ? 0 : m + 1;
    const nextY = m === 11 ? y + 1 : y;
    const colEnd = Date.UTC(nextY, nextM, 1);
    const label = new Date(colStart).toLocaleDateString('en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    cols.push({ startMs: colStart, endMs: colEnd, label });
    y = nextY;
    m = nextM;
  }
  return cols;
}

function createTimelineRow(ev, opts) {
  const {
    todayMs,
    axisStartMs,
    totalTimedMs,
    timedSharePct,
    monthCols,
    hasInfinityCol,
    todayPct,
  } = opts;

  const row = document.createElement('div');
  row.className = 'tl-row';

  const startMs = parseUtcDay(ev.startDate);
  const endDayMs = parseUtcDay(ev.endDate);
  const isIndefinite = endDayMs === null;

  const labelBtn = document.createElement('button');
  labelBtn.type = 'button';
  labelBtn.className = 'tl-label';
  labelBtn.addEventListener('click', () => openModal(ev));

  const labelMain = document.createElement('div');
  labelMain.className = 'tl-label-main';

  const nameEl = document.createElement('span');
  nameEl.className = 'tl-event-name';
  nameEl.textContent = ev.name;

  const subEl = document.createElement('span');
  subEl.className = 'tl-event-sub';
  if (isIndefinite) {
    subEl.textContent = ev.startDate
      ? `∞ Since ${formatDate(ev.startDate)}`
      : '∞ Runs indefinitely';
  } else if (ev.status === 'upcoming' && startMs && startMs > todayMs) {
    const daysUntil = Math.ceil((startMs - todayMs) / DAY_MS);
    subEl.textContent = `Starts in ${daysUntil}d · Ends ${formatDate(ev.endDate)}`;
  } else {
    subEl.textContent = `Ends ${formatDate(ev.endDate)}`;
  }

  labelMain.append(nameEl, subEl);

  const dot = document.createElement('span');
  dot.className = `tl-status-dot ${isIndefinite ? 'indefinite' : ev.status}`;
  labelBtn.append(labelMain, dot);

  const track = document.createElement('div');
  track.className = 'tl-track';

  const gridBg = document.createElement('div');
  gridBg.className = 'tl-grid-bg';
  for (const col of monthCols) {
    const cell = document.createElement('div');
    cell.className = 'tl-grid-cell';
    cell.style.width = `${((col.endMs - col.startMs) / totalTimedMs) * timedSharePct}%`;
    gridBg.appendChild(cell);
  }
  if (hasInfinityCol) {
    const infCell = document.createElement('div');
    infCell.className = 'tl-grid-cell is-infinity-col';
    infCell.style.width = `${100 - timedSharePct}%`;
    gridBg.appendChild(infCell);
  }
  track.appendChild(gridBg);

  const todayLine = document.createElement('div');
  todayLine.className = 'tl-today-line';
  todayLine.style.left = `${todayPct}%`;
  track.appendChild(todayLine);

  let barStartMs = todayMs;
  if (ev.status === 'upcoming' && startMs && startMs > todayMs) {
    barStartMs = startMs;
  }
  barStartMs = Math.max(barStartMs, axisStartMs);

  const leftPct = ((barStartMs - axisStartMs) / totalTimedMs) * timedSharePct;
  let widthPct;
  let barClass = ev.status;
  let barLabel = '';
  let tooltipLines = [];

  if (isIndefinite) {
    widthPct = Math.max(4, 100 - leftPct);
    barClass = 'indefinite';
    barLabel = '∞ Runs indefinitely';
    tooltipLines = [
      `Status: Ongoing indefinitely`,
      `Started: ${formatDate(ev.startDate) || 'N/A'}`,
      formatLabel(ev.format) ? `Format: ${formatLabel(ev.format)}` : null,
      'Click to inspect full details',
    ].filter(Boolean);
  } else {
    const barEndMs = endDayMs + DAY_MS;
    const rawRightPct = ((barEndMs - axisStartMs) / totalTimedMs) * timedSharePct;
    widthPct = Math.max(0.9, Math.min(timedSharePct - leftPct, rawRightPct - leftPct));

    const daysLeft = Math.ceil((endDayMs - todayMs) / DAY_MS);
    if (ev.status === 'upcoming' && startMs && startMs > todayMs) {
      const startsIn = Math.ceil((startMs - todayMs) / DAY_MS);
      const spanDays = Math.max(1, Math.ceil((barEndMs - startMs) / DAY_MS));
      barLabel = `Starts in ${startsIn}d · ${spanDays}d window`;
      tooltipLines = [
        `Status: Upcoming (starts in ${startsIn} days)`,
        `Window: ${formatDateRange(ev.startDate, ev.endDate)}`,
        `Ends in: ${daysLeft} days`,
      ];
    } else {
      barLabel = formatDurationDays(daysLeft);
      if (daysLeft <= 14) barClass = 'urgent';
      tooltipLines = [
        `Time left: ${barLabel}`,
        `Schedule: ${formatDateRange(ev.startDate, ev.endDate)}`,
        formatLabel(ev.format) ? `Format: ${formatLabel(ev.format)}` : null,
      ].filter(Boolean);
    }
  }

  const barWrap = document.createElement('div');
  barWrap.className = 'tl-bar-wrap';
  barWrap.style.left = `${leftPct}%`;
  barWrap.style.width = `${widthPct}%`;
  barWrap.addEventListener('mouseenter', (e) => showTimelineTooltip(e, ev.name, tooltipLines));
  barWrap.addEventListener('mousemove', moveTimelineTooltip);
  barWrap.addEventListener('mouseleave', hideTimelineTooltip);
  barWrap.addEventListener('click', () => {
    hideTimelineTooltip();
    openModal(ev);
  });

  const bar = document.createElement('div');
  bar.className = `tl-bar ${barClass}`;

  if (widthPct >= 14) {
    bar.textContent = barLabel;
    barWrap.appendChild(bar);
  } else {
    const outLabel = document.createElement('span');
    outLabel.className = 'tl-bar-outside-label';
    outLabel.textContent = barLabel;
    barWrap.append(bar, outLabel);
  }

  track.appendChild(barWrap);
  row.append(labelBtn, track);
  return row;
}

function renderTimeline() {
  if (!state.events.length) {
    els.timelineSection.classList.add('hidden');
    return;
  }

  els.timelineSection.classList.remove('hidden');
  els.timelineSection.classList.toggle('is-collapsed', state.timelineCollapsed);
  els.timelineToggle.textContent = state.timelineCollapsed
    ? 'Expand chart'
    : 'Collapse chart';

  document.querySelectorAll('.tl-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tlMode === state.timelineMode);
  });

  const { all, timed, urgent, indefinite } = getTimelineEvents();
  els.tlCountAll.textContent = all.length;
  els.tlCountUrgent.textContent = urgent.length;
  els.tlCountTimed.textContent = timed.length;
  els.tlCountIndef.textContent = indefinite.length;

  let visibleTimed = [];
  let visibleIndef = [];
  if (state.timelineMode === 'urgent') {
    visibleTimed = urgent;
  } else if (state.timelineMode === 'timed') {
    visibleTimed = timed;
  } else if (state.timelineMode === 'indefinite') {
    visibleIndef = indefinite;
  } else {
    visibleTimed = timed;
    visibleIndef = indefinite;
  }

  const totalVisible = visibleTimed.length + visibleIndef.length;
  els.timelineSubtitle.textContent = `Showing ${totalVisible} active/upcoming programs across months (${timed.length} with end dates, ${urgent.length} ending ≤14d, ${indefinite.length} indefinite).`;

  if (totalVisible === 0) {
    els.timelineScroll.classList.add('hidden');
    els.timelineEmpty.classList.remove('hidden');
    return;
  }

  els.timelineEmpty.classList.add('hidden');
  els.timelineScroll.classList.remove('hidden');

  const todayMs = getTodayUtcMs();
  const todayDate = new Date(todayMs);
  const axisStartMs = Date.UTC(todayDate.getUTCFullYear(), todayDate.getUTCMonth(), 1);

  let maxEndDayMs = Date.UTC(
    todayDate.getUTCFullYear(),
    todayDate.getUTCMonth() + 6,
    1
  );
  for (const ev of visibleTimed) {
    const endDay = parseUtcDay(ev.endDate);
    if (endDay && endDay > maxEndDayMs) {
      maxEndDayMs = endDay;
    }
  }
  const maxEndDate = new Date(maxEndDayMs);
  const axisEndMs = Date.UTC(
    maxEndDate.getUTCFullYear(),
    maxEndDate.getUTCMonth() + 1,
    1
  );

  const monthCols = buildMonthColumns(axisStartMs, axisEndMs);
  const totalTimedMs = axisEndMs - axisStartMs;
  const hasInfinityCol = visibleIndef.length > 0;
  const timedSharePct = hasInfinityCol ? 88 : 100;
  const todayPct = ((todayMs - axisStartMs) / totalTimedMs) * timedSharePct;

  const frag = document.createDocumentFragment();

  const headerRow = document.createElement('div');
  headerRow.className = 'tl-header-row';

  const corner = document.createElement('div');
  corner.className = 'tl-corner';
  corner.textContent = 'Program (Y) \\ Month (X)';

  const axisMonths = document.createElement('div');
  axisMonths.className = 'tl-axis-months';

  for (const col of monthCols) {
    const mCol = document.createElement('div');
    mCol.className = 'tl-month-col';
    mCol.style.width = `${((col.endMs - col.startMs) / totalTimedMs) * timedSharePct}%`;
    mCol.textContent = col.label;
    axisMonths.appendChild(mCol);
  }
  if (hasInfinityCol) {
    const infCol = document.createElement('div');
    infCol.className = 'tl-month-col is-infinity-col';
    infCol.style.width = `${100 - timedSharePct}%`;
    infCol.textContent = '∞ Ongoing';
    axisMonths.appendChild(infCol);
  }

  const todayPill = document.createElement('span');
  todayPill.className = 'tl-today-pill';
  todayPill.style.left = `${todayPct}%`;
  todayPill.textContent = `Today (${todayDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })})`;
  axisMonths.appendChild(todayPill);

  headerRow.append(corner, axisMonths);
  frag.appendChild(headerRow);

  const rowOpts = {
    todayMs,
    axisStartMs,
    totalTimedMs,
    timedSharePct,
    monthCols,
    hasInfinityCol,
    todayPct,
  };

  for (const ev of visibleTimed) {
    frag.appendChild(createTimelineRow(ev, rowOpts));
  }

  if (visibleIndef.length > 0) {
    const divider = document.createElement('div');
    divider.className = 'tl-group-divider';
    divider.textContent = `Running Indefinitely — No End Date (${visibleIndef.length})`;
    frag.appendChild(divider);

    for (const ev of visibleIndef) {
      frag.appendChild(createTimelineRow(ev, rowOpts));
    }
  }

  els.timelineChart.replaceChildren(frag);
}

function syncUrlParams() {
  const params = new URLSearchParams();
  if (state.status !== 'all') params.set('status', state.status);
  if (state.sourceFilter !== 'all') params.set('source', state.sourceFilter);
  if (state.format !== 'all') params.set('format', state.format);
  if (state.topic !== 'all') params.set('topic', state.topic);
  if (state.sort !== 'featured') params.set('sort', state.sort);
  if (state.view !== 'grid') params.set('view', state.view);
  if (state.search.trim()) params.set('q', state.search.trim());
  const qs = params.toString();
  const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  window.history.replaceState(null, '', nextUrl);
}

function readUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const status = params.get('status');
  const sourceFilter = params.get('source');
  const format = params.get('format');
  const topic = params.get('topic');
  const sort = params.get('sort');
  const view = params.get('view');
  const q = params.get('q');

  if (['all', 'ongoing', 'upcoming', 'ended', 'unlisted', 'saved'].includes(status)) {
    state.status = status;
  }
  if (['all', 'official', 'site-programs', 'pulled'].includes(sourceFilter)) {
    state.sourceFilter = sourceFilter;
  }
  if (['all', 'online', 'in-person', 'both'].includes(format)) {
    state.format = format;
  }
  if (topic) state.topic = topic;
  if (
    ['featured', 'deadline-asc', 'start-desc', 'announced-desc', 'name-asc'].includes(sort)
  ) {
    state.sort = sort;
  }
  if (['grid', 'table'].includes(view)) {
    state.view = view;
  }
  if (q) state.search = q;

  els.searchInput.value = state.search;
  els.sourceSelect.value = state.sourceFilter;
  els.formatSelect.value = state.format;
  els.sortSelect.value = state.sort;
}

function getPullCandidateFromSearch() {
  const q = state.search.trim();
  if (!q) return null;
  if (/^https?:\/\/\S+$/i.test(q)) {
    return { target: q, label: q };
  }
  const slug = q.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) {
    return { target: slug, label: `https://${slug}.hackclub.com` };
  }
  return null;
}

function updateEmptyPullOffer() {
  els.emptyPullStatus.classList.add('hidden');
  els.emptyPullStatus.textContent = '';
  const candidate = getPullCandidateFromSearch();
  if (candidate && state.source === 'local-api') {
    els.emptyPullBtn.textContent = `Pull "${candidate.target}" from ${candidate.label}`;
    els.emptyPullBtn.dataset.pullTarget = candidate.target;
    els.emptyPullBtn.classList.remove('hidden');
    els.emptyMessage.textContent =
      'Not listed in the directory yet. You can pull it directly from its website:';
  } else {
    els.emptyPullBtn.classList.add('hidden');
    els.emptyMessage.textContent =
      'Try clearing your search or switching status, source, format, or topic filters.';
  }
}

function render() {
  const hasFilters =
    state.status !== 'all' ||
    state.sourceFilter !== 'all' ||
    state.format !== 'all' ||
    state.topic !== 'all' ||
    state.search.trim() !== '';

  els.clearSearch.classList.toggle('hidden', state.search.length === 0);
  els.resetFilters.classList.toggle('hidden', !hasFilters);

  document.querySelectorAll('.status-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.status === state.status);
  });

  document.querySelectorAll('.view-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === state.view);
  });

  document.querySelectorAll('#topic-chips .chip').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.topic === state.topic);
  });

  renderTimeline();

  const filtered = getFilteredEvents();
  const shown = filtered.slice(0, state.visibleLimit);

  els.resultsSummary.textContent = `Showing ${shown.length} of ${filtered.length} matching (${state.events.length} total programs)`;

  if (filtered.length === 0 && state.events.length > 0) {
    els.eventsGrid.classList.add('hidden');
    els.eventsTableWrap.classList.add('hidden');
    els.paginationBar.classList.add('hidden');
    els.emptyState.classList.remove('hidden');
    updateEmptyPullOffer();
  } else {
    els.emptyState.classList.add('hidden');

    if (state.view === 'table') {
      els.eventsGrid.classList.add('hidden');
      els.eventsTableWrap.classList.remove('hidden');
      const frag = document.createDocumentFragment();
      for (const ev of shown) {
        frag.appendChild(createTableRow(ev));
      }
      els.eventsTableBody.replaceChildren(frag);
    } else {
      els.eventsTableWrap.classList.add('hidden');
      els.eventsGrid.classList.remove('hidden');
      const frag = document.createDocumentFragment();
      for (const ev of shown) {
        frag.appendChild(createEventCard(ev));
      }
      els.eventsGrid.replaceChildren(frag);
    }

    if (filtered.length > shown.length) {
      els.paginationBar.classList.remove('hidden');
      els.paginationInfo.textContent = `Showing ${shown.length} of ${filtered.length} programs`;
      const remaining = filtered.length - shown.length;
      els.loadMoreBtn.textContent = `Load ${Math.min(PAGE_SIZE, remaining)} more`;
      els.showAllBtn.textContent = `Show all ${filtered.length}`;
    } else {
      els.paginationBar.classList.add('hidden');
    }
  }

  syncUrlParams();
}

function resetAllFilters() {
  state.status = 'all';
  state.sourceFilter = 'all';
  state.format = 'all';
  state.topic = 'all';
  state.search = '';
  state.visibleLimit = PAGE_SIZE;
  els.searchInput.value = '';
  els.sourceSelect.value = 'all';
  els.formatSelect.value = 'all';
  render();
}

function updateSyncDisplay() {
  els.syncStatus.classList.remove('live', 'fallback', 'error');
  const genAt = state.meta?.generatedAt
    ? new Date(state.meta.generatedAt).toLocaleString()
    : 'Unknown time';
  const unlistedCount = state.events.filter((e) => e.unlisted).length;
  const unlistedText = unlistedCount > 0 ? ` · ${unlistedCount} unlisted` : '';

  if (state.source === 'local-api') {
    els.syncStatus.classList.add('live');
    els.syncText.textContent = `Site API (${state.events.length} programs${unlistedText})`;
    els.footerMeta.textContent = `Merged API: ${state.meta?.officialCount ?? 0} official + ${state.meta?.siteProgramsAdded ?? 0} site-programs (${genAt})`;
  } else if (state.source === 'live') {
    els.syncStatus.classList.add('live');
    els.syncText.textContent = `Upstream API (${state.events.length} events)`;
    els.footerMeta.textContent = `API snapshot generated: ${genAt}`;
  } else if (state.source === 'fallback') {
    els.syncStatus.classList.add('fallback');
    els.syncText.textContent = `Local snapshot (${state.events.length} events)`;
    els.footerMeta.textContent = `Fallback snapshot generated: ${genAt}`;
  } else if (state.source === 'error') {
    els.syncStatus.classList.add('error');
    els.syncText.textContent = 'API unavailable';
  }
}

async function pullUnlistedProgram(payload) {
  const res = await fetch('./api/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `HTTP ${res.status}`);
  }
  return normalizeEvent(data.data);
}

function openPullModal(prefill = '') {
  els.pullTargetInput.value = prefill;
  els.pullStartInput.value = '';
  els.pullEndInput.value = '';
  els.pullStatusSelect.value = '';
  els.pullFormatSelect.value = 'online';
  els.pullFormFeedback.classList.add('hidden');
  els.pullFormFeedback.classList.remove('is-error');
  els.pullModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => els.pullTargetInput.focus(), 20);
}

function closePullModal() {
  els.pullModal.classList.add('hidden');
  document.body.style.overflow = '';
}

let currentRssBase = '/api/v1/events/rss?status=ongoing';
let currentRssQuery = '';
let loadedRssItems = [];
let loadedRssLastBuild = '';

function buildRssPath(basePath, query) {
  const url = new URL(basePath, 'http://localhost');
  if (query && query.trim()) {
    url.searchParams.set('q', query.trim());
  } else {
    url.searchParams.delete('q');
  }
  return url.pathname + url.search;
}

function buildContextualRssBase() {
  const params = new URLSearchParams();
  if (['ongoing', 'upcoming', 'ended', 'unlisted'].includes(state.status)) {
    params.set('status', state.status);
  }
  if (state.sourceFilter !== 'all') params.set('source', state.sourceFilter);
  if (state.format !== 'all') params.set('format', state.format);
  const qs = params.toString();
  return qs ? `/api/v1/events/rss?${qs}` : '/api/v1/events/rss';
}

function syncRssLinks() {
  const fullPath = buildRssPath(currentRssBase, currentRssQuery);
  els.rssOpenRawLink.href = `.${fullPath}`;
  els.rssClearSearch.classList.toggle('hidden', currentRssQuery.length === 0);
  return fullPath;
}

function renderRssFeedItems() {
  syncRssLinks();
  const q = currentRssQuery.trim().toLowerCase();
  const matching = q
    ? loadedRssItems.filter((item) => item.haystack.includes(q))
    : loadedRssItems;

  els.rssFeedSummary.textContent = `${matching.length} of ${loadedRssItems.length} events in feed${
    loadedRssLastBuild ? ` · Updated ${formatDate(loadedRssLastBuild)}` : ''
  }`;

  if (matching.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = q
      ? `No events match "${currentRssQuery}" in this feed.`
      : 'No events currently in this feed filter.';
    els.rssFeedList.replaceChildren(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of matching) {
    const card = document.createElement('article');
    card.className = 'rss-feed-item';

    const h3 = document.createElement('h3');
    if (item.link) {
      const a = document.createElement('a');
      a.href = item.link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = item.title;
      h3.appendChild(a);
    } else {
      h3.textContent = item.title;
    }

    const p = document.createElement('p');
    p.textContent = item.desc;

    const meta = document.createElement('div');
    meta.className = 'rss-feed-meta';
    if (item.pubDate) {
      const dateSpan = document.createElement('span');
      dateSpan.textContent = formatDate(item.pubDate) || item.pubDate;
      meta.appendChild(dateSpan);
    }
    for (const cat of item.cats) {
      const badge = document.createElement('span');
      badge.className = 'topic-tag';
      badge.textContent = cat;
      meta.appendChild(badge);
    }

    card.append(h3, p, meta);
    frag.appendChild(card);
  }
  els.rssFeedList.replaceChildren(frag);
}

function openRssModal(basePath = currentRssBase, searchQuery = '') {
  currentRssBase = basePath;
  currentRssQuery = searchQuery;
  els.rssSearchInput.value = searchQuery;
  els.rssPresets.querySelectorAll('.chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.rssBase === basePath);
  });
  els.rssModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  loadRssFeed(basePath);
}

function closeRssModal() {
  els.rssModal.classList.add('hidden');
  document.body.style.overflow = '';
}

let currentRssChallenge = null;
let rssModalOpenedAt = Date.now();
let rssPointerCount = 0;
let rssKeyCount = 0;

document.addEventListener(
  'pointermove',
  () => {
    rssPointerCount++;
  },
  { passive: true }
);
document.addEventListener(
  'keydown',
  () => {
    rssKeyCount++;
  },
  { passive: true }
);

function collectBrowserSecurityFingerprint() {
  let vendor = '';
  let renderer = '';
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) {
        vendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || '';
        renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '';
      }
      if (!renderer) renderer = gl.getParameter(gl.RENDERER) || '';
      if (!vendor) vendor = gl.getParameter(gl.VENDOR) || '';
    }
  } catch {
    // ignore WebGL blocked
  }

  let canvasHash = '';
  try {
    const c = document.createElement('canvas');
    c.width = 220;
    c.height = 44;
    const ctx = c.getContext('2d');
    ctx.textBaseline = 'top';
    ctx.font = '14px monospace';
    ctx.fillStyle = '#ec3750';
    ctx.fillRect(10, 8, 90, 22);
    ctx.fillStyle = '#0f172a';
    ctx.fillText('nest-hc#fp26', 14, 12);
    const raw = c.toDataURL();
    let hash = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      hash ^= raw.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    canvasHash = (hash >>> 0).toString(16).padStart(8, '0');
  } catch {
    canvasHash = '';
  }

  const suspects = [
    '__playwright',
    '__pw_manual',
    'callPhantom',
    '_phantom',
    '__nightmare',
    '__selenium_unwrapped',
    '__webdriver_evaluate',
  ];
  const automationFlags = suspects.filter((k) => k in window);

  return {
    webdriver: Boolean(navigator.webdriver),
    automationFlags,
    webglVendor: String(vendor),
    webglRenderer: String(renderer),
    canvasHash,
    outerWidth: window.outerWidth,
    outerHeight: window.outerHeight,
    screenWidth: window.screen ? window.screen.width : 0,
    screenHeight: window.screen ? window.screen.height : 0,
    languagesCount: navigator.languages ? navigator.languages.length : 0,
    pluginsCount: navigator.plugins ? navigator.plugins.length : 0,
    hardwareConcurrency: navigator.hardwareConcurrency || 0,
    platform: navigator.platform || '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    pointerEvents: rssPointerCount,
    keyEvents: rssKeyCount,
    interactionMs: Date.now() - rssModalOpenedAt,
  };
}

async function solveSecurityPow(nonce, difficulty) {
  const prefix = '0'.repeat(difficulty);
  for (let i = 0; i < 250000; i++) {
    const cand = i.toString(36);
    const bytes = new TextEncoder().encode(`${nonce}:${cand}`);
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    const arr = new Uint8Array(buf);
    let hex = '';
    for (let j = 0; j < arr.length; j++) {
      hex += arr[j].toString(16).padStart(2, '0');
    }
    if (hex.startsWith(prefix)) return cand;
  }
  throw new Error('Security proof timed out');
}

async function loadRssCaptchaChallenge() {
  els.rssCaptchaFeedback.classList.add('hidden');
  els.rssCaptchaFeedback.classList.remove('is-error');
  els.rssCaptchaPrompt.textContent = 'Loading arithmetic security check...';
  try {
    const res = await fetch('./api/security/challenge?scope=rss', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ch = await res.json();
    currentRssChallenge = ch;
    els.rssCaptchaPrompt.textContent = ch.captchaPrompt;
    const svgDoc = new DOMParser().parseFromString(ch.captchaSvg, 'image/svg+xml');
    if (svgDoc.documentElement && !svgDoc.querySelector('parsererror')) {
      els.rssCaptchaSvg.replaceChildren(document.importNode(svgDoc.documentElement, true));
    }
    els.rssCaptchaAnswer.value = '';
    els.rssCaptchaAnswer.focus();
  } catch (err) {
    els.rssCaptchaFeedback.classList.remove('hidden');
    els.rssCaptchaFeedback.classList.add('is-error');
    els.rssCaptchaFeedback.textContent = `Could not load check: ${err.message}`;
  }
}

async function loadRssFeed(basePath) {
  currentRssBase = basePath;
  syncRssLinks();
  els.rssFeedSummary.textContent = 'Loading RSS feed...';
  els.rssFeedList.replaceChildren();

  try {
    const res = await fetch(`.${basePath}`, { cache: 'no-store' });
    if (res.status === 403) {
      const errJson = await res.json().catch(() => ({}));
      if (errJson?.error?.code === 'rss_captcha_required') {
        rssModalOpenedAt = Date.now();
        els.rssFeedSummary.textContent = 'Arithmetic verification required';
        els.rssCaptchaGate.classList.remove('hidden');
        await loadRssCaptchaChallenge();
        return;
      }
      throw new Error(errJson?.error?.message || 'HTTP 403');
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    els.rssCaptchaGate.classList.add('hidden');
    const xmlText = await res.text();
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const parseErr = doc.querySelector('parsererror');
    if (parseErr) throw new Error('Could not parse RSS XML');

    loadedRssLastBuild =
      doc.querySelector('channel > lastBuildDate')?.textContent || '';
    loadedRssItems = [...doc.querySelectorAll('channel > item')].map((item) => {
      const title = item.querySelector('title')?.textContent?.trim() || 'Untitled';
      const link = safeHttpUrl(item.querySelector('link')?.textContent);
      const desc = item.querySelector('description')?.textContent?.trim() || '';
      const pubDate = item.querySelector('pubDate')?.textContent?.trim() || '';
      const cats = [...item.querySelectorAll('category')]
        .map((c) => c.textContent?.trim())
        .filter(Boolean);
      return {
        title,
        link,
        desc,
        pubDate,
        cats,
        haystack: [title, desc, ...cats].join(' ').toLowerCase(),
      };
    });

    renderRssFeedItems();
  } catch (err) {
    els.rssFeedSummary.textContent = `Could not load feed (${err.message})`;
  }
}

function openApiModal() {
  els.apiModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  runApiPlayground(els.apiPathInput.value.trim() || '/api/events?limit=5');
}

function closeApiModal() {
  els.apiModal.classList.add('hidden');
  document.body.style.overflow = '';
}

async function runApiPlayground(pathValue) {
  const cleanPath = pathValue.startsWith('/') ? pathValue : `/${pathValue}`;
  els.apiPathInput.value = cleanPath;
  els.apiOutput.textContent = `Fetching ${cleanPath}...`;
  els.apiRunBtn.disabled = true;

  try {
    const res = await fetch(`.${cleanPath}`, { cache: 'no-store' });
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      els.apiOutput.textContent = `HTTP ${res.status}\n\n${JSON.stringify(json, null, 2)}`;
    } catch {
      els.apiOutput.textContent = `HTTP ${res.status}\n\n${text}`;
    }
  } catch (err) {
    els.apiOutput.textContent = `Request failed: ${err.message}`;
  } finally {
    els.apiRunBtn.disabled = false;
  }
}

async function fetchEvents(forceRefresh = false) {
  if (fetchController) fetchController.abort();
  fetchController = new AbortController();
  const { signal } = fetchController;

  els.errorBanner.classList.add('hidden');
  els.loadingSkeleton.classList.remove('hidden');
  els.eventsGrid.classList.add('hidden');
  els.eventsTableWrap.classList.add('hidden');
  els.syncText.textContent = forceRefresh ? 'Refreshing API...' : 'Fetching merged API...';

  try {
    const endpoint = forceRefresh ? `${LOCAL_API_URL}?refresh=1` : LOCAL_API_URL;
    const res = await fetch(endpoint, { cache: 'no-store', signal });
    if (res.status === 403 && !sessionStorage.getItem('hc-shield-retry')) {
      sessionStorage.setItem('hc-shield-retry', '1');
      window.location.reload();
      return;
    }
    sessionStorage.removeItem('hc-shield-retry');
    if (!res.ok) throw new Error(`Site API HTTP ${res.status}`);
    const payload = await res.json();
    if (!Array.isArray(payload.data)) throw new Error('Unexpected API payload');

    state.events = payload.data.map(normalizeEvent);
    state.meta = payload.meta || null;
    state.source = 'local-api';
    if (forceRefresh) {
      showToast(`Refreshed ${state.events.length} programs from Hack Club`);
    }
  } catch (localErr) {
    if (localErr.name === 'AbortError') return;
    try {
      const upstreamRes = await fetch(UPSTREAM_API_URL, { cache: 'no-store', signal });
      if (!upstreamRes.ok) throw new Error(`HTTP ${upstreamRes.status}`);
      const payload = await upstreamRes.json();
      state.events = (payload.data || []).map(normalizeEvent);
      state.meta = payload.meta || null;
      state.source = 'live';
    } catch (liveErr) {
      if (liveErr.name === 'AbortError') return;
      try {
        const fallbackRes = await fetch(FALLBACK_URL, { signal });
        if (!fallbackRes.ok) throw new Error(`Fallback HTTP ${fallbackRes.status}`);
        const payload = await fallbackRes.json();
        state.events = (payload.data || []).map(normalizeEvent);
        state.meta = payload.meta || null;
        state.source = 'fallback';
        els.errorMessage.textContent = ` (${localErr.message}; ${liveErr.message}) — showing local snapshot.`;
        els.errorBanner.classList.remove('hidden');
      } catch (fallbackErr) {
        if (fallbackErr.name === 'AbortError') return;
        state.source = 'error';
        els.errorMessage.textContent = ` (${liveErr.message}; fallback failed: ${fallbackErr.message})`;
        els.errorBanner.classList.remove('hidden');
      }
    }
  } finally {
    els.loadingSkeleton.classList.add('hidden');
    updateSyncDisplay();
    updateStats();
    renderTopicChips();
    render();
  }
}

// Event bindings
els.themeToggle.addEventListener('click', toggleTheme);

els.searchInput.addEventListener('input', (e) => {
  state.search = e.target.value;
  state.visibleLimit = PAGE_SIZE;
  render();
});

els.clearSearch.addEventListener('click', () => {
  state.search = '';
  state.visibleLimit = PAGE_SIZE;
  els.searchInput.value = '';
  els.searchInput.focus();
  render();
});

els.sourceSelect.addEventListener('change', (e) => {
  state.sourceFilter = e.target.value;
  state.visibleLimit = PAGE_SIZE;
  render();
});

els.formatSelect.addEventListener('change', (e) => {
  state.format = e.target.value;
  state.visibleLimit = PAGE_SIZE;
  render();
});

els.sortSelect.addEventListener('change', (e) => {
  state.sort = e.target.value;
  render();
});

document.querySelectorAll('.view-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.view = btn.dataset.view;
    render();
  });
});

document.querySelectorAll('.status-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    state.status = tab.dataset.status;
    state.visibleLimit = PAGE_SIZE;
    render();
  });
});

document.querySelectorAll('[data-status-jump]').forEach((card) => {
  card.addEventListener('click', () => {
    state.status = card.dataset.statusJump;
    state.visibleLimit = PAGE_SIZE;
    render();
    document.querySelector('.controls-panel')?.scrollIntoView({ behavior: 'smooth' });
  });
});

els.topicChips.addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  state.topic = btn.dataset.topic;
  state.visibleLimit = PAGE_SIZE;
  render();
});

els.loadMoreBtn.addEventListener('click', () => {
  state.visibleLimit += PAGE_SIZE;
  render();
});

els.showAllBtn.addEventListener('click', () => {
  state.visibleLimit = state.events.length || 9999;
  render();
});

els.resetFilters.addEventListener('click', resetAllFilters);
els.emptyResetBtn.addEventListener('click', resetAllFilters);
els.refreshBtn.addEventListener('click', () => fetchEvents(true));
els.retryBtn.addEventListener('click', () => fetchEvents(true));

document.querySelectorAll('.tl-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.timelineMode = btn.dataset.tlMode;
    renderTimeline();
  });
});

els.timelineToggle.addEventListener('click', () => {
  state.timelineCollapsed = !state.timelineCollapsed;
  renderTimeline();
});

els.emptyPullBtn.addEventListener('click', async () => {
  const target = els.emptyPullBtn.dataset.pullTarget;
  if (!target) return;
  els.emptyPullBtn.disabled = true;
  els.emptyPullStatus.classList.remove('hidden', 'is-error');
  els.emptyPullStatus.textContent = `Pulling metadata from ${target}...`;
  try {
    const pulled = await pullUnlistedProgram({ target });
    showToast(`Pulled "${pulled.name}" into API`);
    state.status = 'all';
    state.search = pulled.name;
    els.searchInput.value = pulled.name;
    await fetchEvents(false);
  } catch (err) {
    els.emptyPullStatus.classList.add('is-error');
    els.emptyPullStatus.textContent = `Could not pull "${target}": ${err.message}`;
    showToast(`Pull failed: ${err.message}`, true);
  } finally {
    els.emptyPullBtn.disabled = false;
  }
});

els.openPullModalBtn.addEventListener('click', () => openPullModal(state.search.trim()));
els.pullModalClose.addEventListener('click', closePullModal);
els.pullModalBackdrop.addEventListener('click', closePullModal);
els.pullCancelBtn.addEventListener('click', closePullModal);

els.pullForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const target = els.pullTargetInput.value.trim();
  if (!target) return;

  els.pullSubmitBtn.disabled = true;
  els.pullSubmitBtn.textContent = 'Pulling...';
  els.pullFormFeedback.classList.remove('hidden', 'is-error');
  els.pullFormFeedback.textContent = 'Fetching website metadata...';

  try {
    const payload = {
      target,
      format: els.pullFormatSelect.value,
    };
    if (els.pullStartInput.value) payload.startDate = els.pullStartInput.value;
    if (els.pullEndInput.value) payload.endDate = els.pullEndInput.value;
    if (els.pullStatusSelect.value) payload.status = els.pullStatusSelect.value;

    const pulled = await pullUnlistedProgram(payload);
    els.pullFormFeedback.textContent = `Added "${pulled.name}" (${pulled.status}) to /api/events!`;
    showToast(`Added "${pulled.name}" to API`);
    await fetchEvents(false);
    setTimeout(() => closePullModal(), 450);
  } catch (err) {
    els.pullFormFeedback.classList.add('is-error');
    els.pullFormFeedback.textContent = `Pull failed: ${err.message}`;
    showToast(`Pull failed: ${err.message}`, true);
  } finally {
    els.pullSubmitBtn.disabled = false;
    els.pullSubmitBtn.textContent = 'Pull & Add to API';
  }
});

els.openRssModalBtn.addEventListener('click', () =>
  openRssModal(currentRssBase, currentRssQuery)
);
els.openFilteredRssBtn.addEventListener('click', () =>
  openRssModal(buildContextualRssBase(), state.search.trim())
);
els.timelineRssBtn.addEventListener('click', () =>
  openRssModal('/api/v1/events/rss?status=ongoing', state.search.trim())
);
els.rssModalClose.addEventListener('click', closeRssModal);
els.rssModalBackdrop.addEventListener('click', closeRssModal);

els.rssSearchInput.addEventListener('input', (e) => {
  currentRssQuery = e.target.value;
  renderRssFeedItems();
});

els.rssClearSearch.addEventListener('click', () => {
  currentRssQuery = '';
  els.rssSearchInput.value = '';
  els.rssSearchInput.focus();
  renderRssFeedItems();
});

els.rssPresets.addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  els.rssPresets.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
  btn.classList.add('active');
  loadRssFeed(btn.dataset.rssBase);
});

els.rssCopyUrlBtn.addEventListener('click', async () => {
  const fullUrl = `${window.location.origin}${syncRssLinks()}`;
  try {
    await navigator.clipboard.writeText(fullUrl);
    showToast('Copied RSS feed URL to clipboard');
  } catch {
    showToast(`RSS URL: ${fullUrl}`);
  }
});

els.rssCopySlackBtn.addEventListener('click', async () => {
  const cmd = `/feed subscribe ${window.location.origin}${syncRssLinks()}`;
  try {
    await navigator.clipboard.writeText(cmd);
    showToast('Copied Slack /feed command to clipboard');
  } catch {
    showToast(`Slack command: ${cmd}`);
  }
});

els.rssCaptchaRefresh.addEventListener('click', loadRssCaptchaChallenge);

els.rssCaptchaGate.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!currentRssChallenge) return;
  const answer = els.rssCaptchaAnswer.value.trim();
  if (!answer) {
    els.rssCaptchaFeedback.classList.remove('hidden');
    els.rssCaptchaFeedback.classList.add('is-error');
    els.rssCaptchaFeedback.textContent = 'Please enter the arithmetic answer.';
    return;
  }

  els.rssCaptchaSubmit.disabled = true;
  els.rssCaptchaSubmit.textContent = 'Verifying...';
  els.rssCaptchaFeedback.classList.add('hidden');

  try {
    const solution = await solveSecurityPow(
      currentRssChallenge.nonce,
      currentRssChallenge.difficulty
    );
    const res = await fetch('./api/security/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'rss',
        mode: 'captcha',
        challengeToken: currentRssChallenge.token,
        solution,
        captchaAnswer: answer,
        fingerprint: collectBrowserSecurityFingerprint(),
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error?.message || `HTTP ${res.status}`);
    }
    showToast('RSS feed unlocked');
    els.rssCaptchaGate.classList.add('hidden');
    await loadRssFeed(currentRssBase);
  } catch (err) {
    els.rssCaptchaFeedback.classList.remove('hidden');
    els.rssCaptchaFeedback.classList.add('is-error');
    els.rssCaptchaFeedback.textContent = err.message;
  } finally {
    els.rssCaptchaSubmit.disabled = false;
    els.rssCaptchaSubmit.textContent = 'Unlock RSS Feed';
  }
});

els.openApiModalBtn.addEventListener('click', openApiModal);
els.apiModalClose.addEventListener('click', closeApiModal);
els.apiModalBackdrop.addEventListener('click', closeApiModal);

els.apiPresets.addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  els.apiPresets.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
  btn.classList.add('active');
  runApiPlayground(btn.dataset.apiPath);
});

els.apiRunBtn.addEventListener('click', () => {
  runApiPlayground(els.apiPathInput.value.trim() || '/api/events');
});

els.apiPathInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    runApiPlayground(els.apiPathInput.value.trim() || '/api/events');
  }
});

els.apiCopyCurlBtn.addEventListener('click', async () => {
  const pathVal = els.apiPathInput.value.trim() || '/api/events';
  const cleanPath = pathVal.startsWith('/') ? pathVal : `/${pathVal}`;
  const cmd = `curl "${window.location.origin}${cleanPath}"`;
  try {
    await navigator.clipboard.writeText(cmd);
    showToast('Copied curl command to clipboard');
  } catch {
    showToast(`Command: ${cmd}`);
  }
});

els.modalClose.addEventListener('click', closeModal);
els.modalBackdrop.addEventListener('click', closeModal);

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  if (e.key === '/' && !typing) {
    e.preventDefault();
    els.searchInput.focus();
    els.searchInput.select();
    return;
  }

  if (e.key === 'Escape') {
    if (!els.modal.classList.contains('hidden')) closeModal();
    if (!els.pullModal.classList.contains('hidden')) closePullModal();
    if (!els.apiModal.classList.contains('hidden')) closeApiModal();
    if (!els.rssModal.classList.contains('hidden')) closeRssModal();
  }
});

function initWelcomeGate() {
  let ack = false;
  try {
    ack = localStorage.getItem(WELCOME_STORAGE_KEY) === '1';
  } catch {
    ack = false;
  }

  if (ack) {
    document.documentElement.classList.remove('welcome-pending');
    els.welcomeGate.classList.add('hidden');
    return;
  }

  document.documentElement.classList.add('welcome-pending');
  els.welcomeGate.classList.remove('hidden');

  const HOLD_DURATION_MS = 1600;
  let rafId = null;
  let holdStart = 0;
  let completed = false;

  const resetHold = (showHint) => {
    if (completed) return;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    els.welcomeHoldBtn.classList.remove('is-holding');
    els.welcomeHoldFill.style.width = '0%';
    els.welcomeHoldLabel.textContent = 'Press & Hold to Enter';
    if (showHint) {
      els.welcomeHoldHint.textContent =
        'Keep holding until the bar reaches 100% to open the website';
    }
  };

  const finishHold = () => {
    completed = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
    els.welcomeHoldFill.style.width = '100%';
    els.welcomeHoldLabel.textContent = 'Opening website...';
    els.welcomeHoldHint.textContent = 'Welcome!';
    try {
      localStorage.setItem(WELCOME_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setTimeout(() => {
      document.documentElement.classList.remove('welcome-pending');
      els.welcomeGate.classList.add('hidden');
    }, 180);
  };

  const tick = (now) => {
    const elapsed = now - holdStart;
    const pct = Math.min(100, Math.round((elapsed / HOLD_DURATION_MS) * 100));
    els.welcomeHoldFill.style.width = `${pct}%`;
    els.welcomeHoldLabel.textContent = `Reading... ${pct}%`;
    if (elapsed >= HOLD_DURATION_MS) {
      finishHold();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  const startHold = (e) => {
    if (completed) return;
    if (e.type === 'pointerdown' && e.button !== 0) return;
    if (rafId !== null) return;
    holdStart = performance.now();
    els.welcomeHoldBtn.classList.add('is-holding');
    els.welcomeHoldHint.textContent = 'Hold steady...';
    rafId = requestAnimationFrame(tick);
  };

  els.welcomeHoldBtn.addEventListener('pointerdown', startHold);
  els.welcomeHoldBtn.addEventListener('pointerup', () => resetHold(true));
  els.welcomeHoldBtn.addEventListener('pointerleave', () => resetHold(false));
  els.welcomeHoldBtn.addEventListener('pointercancel', () => resetHold(false));

  els.welcomeHoldBtn.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      startHold(e);
    }
  });
  els.welcomeHoldBtn.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      resetHold(true);
    }
  });
}

initWelcomeGate();
updateThemeIcon();
readUrlParams();
fetchEvents();
