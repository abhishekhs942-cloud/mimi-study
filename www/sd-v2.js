/* StudyDuo v2 — Phases 1–4 Unified Runtime (sd-v2.js)
 * - Landscape Fullscreen Video (like YouTube, with 90deg CSS rotation fallback in portrait).
 * - One-Page Compact Lobby with BOTH real profile pictures at top, unified Iloveyou lock
 *   (syncs Tracking + Calling), NO Focus button, and Resume Lecture Popup showing all lectures
 *   watched in a day.
 * - Phase 2: Exact Claude Section 4 onTick(m, rec) & coverage(rec, d) per IST date & videoId.
 * - Phase 3: 45s foreground presence heartbeat (< 90s green dot), offline queue, 20s/hide flush.
 * - Phase 4: B.Com Subject-First Hub (6 subjects) + SSC & B.Com Name-Wise Practice Papers &
 *   Practice Solutions with Phone + Google Drive add, Smart Auto-Detect/Auto-Rename + Manual
 *   Rename — strictly Abhishek-only add (Riya is read-only).
 */
(function () {
  'use strict';

  const WORKER_ORIGIN = 'https://nameless-grass-57d2.abhishekhs445.workers.dev';
  const LEGACY_KEY = 'sd_ar_2026_9f4c8e2b7a1d603e5c9b4a2f8d1e7c3a';
  const STORE_KEY = 'studyduo_couple_world_v2';
  const WATCH_STORE_KEY = 'sd2_watch_v1';
  const QUEUE_STORE_KEY = 'sd2_queue_v1';
  const LINK_STORE_KEY = 'sd2_couple_linked_v1';
  const LAST_LEC_KEY = 'sd2_last_lecture_v1';
  const PRACTICE_LOCAL_KEY = 'sd2_practice_local_v1';
  const LOCKED_PROFILE_KEY = 'sd2_locked_profile_v1';

  // User opted out of personal token popup: clear any leftover token & use existing WORKER_KEY.
  try {
    localStorage.removeItem('sd2_auth_token');
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.StudyDuoCall &&
        typeof window.Capacitor.Plugins.StudyDuoCall.clearAuthToken === 'function') {
      window.Capacitor.Plugins.StudyDuoCall.clearAuthToken().catch(function () {});
    }
  } catch (_) {}
  window.sd2GetAuthToken = function () { return ''; };

  // ==================== HELPERS ====================
  function getLockedProfile() {
    try {
      const p = localStorage.getItem(LOCKED_PROFILE_KEY);
      return (p === 'abhishek' || p === 'riya') ? p : '';
    } catch (_) { return ''; }
  }

  function detectUser() {
    const lockedP = getLockedProfile();
    if (lockedP) return lockedP;
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.activePlayer === 'riya' || parsed.activePlayer === 'abhishek')) {
          return parsed.activePlayer;
        }
      }
    } catch (_) {}
    if (document.body && document.body.classList.contains('theme-riya')) return 'riya';
    return 'abhishek';
  }

  function isAbhishek() {
    return detectUser() === 'abhishek';
  }

  function istDateStr(offsetDays) {
    const off = typeof offsetDays === 'number' ? offsetDays : 0;
    const istMs = Date.now() + 19800000 + off * 86400000;
    return new Date(istMs).toISOString().slice(0, 10);
  }

  function fmtTimeShort(ms) {
    if (!ms) return 'recently';
    try {
      const d = new Date(ms);
      let h = d.getHours();
      const m = String(d.getMinutes()).padStart(2, '0');
      const ap = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return h + ':' + m + ' ' + ap;
    } catch (_) {
      return 'recently';
    }
  }

  function fmtDur(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m >= 60) {
      const hr = Math.floor(m / 60);
      return hr + 'h ' + (m % 60) + 'm';
    }
    return m + 'm ' + String(r).padStart(2, '0') + 's';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function apiFetch(path, method, body) {
    const opts = {
      method: method || 'GET',
      headers: {
        'X-StudyDuo-User': detectUser(),
        'X-StudyDuo-Key': LEGACY_KEY,
      },
    };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(WORKER_ORIGIN + path, opts).then(function (res) {
      return res.json().catch(function () { return { ok: false }; });
    });
  }

  // ==================== YOUTUBE URL PARSER ====================
  function parseYouTubeUrl(href) {
    try {
      const u = new URL(href);
      const host = u.hostname.replace(/^www\./, '').toLowerCase();
      if (host !== 'youtu.be' && host !== 'youtube.com' && host !== 'm.youtube.com') return null;

      let v = '';
      let list = u.searchParams.get('list') || '';
      if (host === 'youtu.be') {
        v = u.pathname.replace(/^\/+/, '').split('/')[0] || '';
      } else if (u.pathname === '/watch') {
        v = u.searchParams.get('v') || '';
      } else if (u.pathname.startsWith('/live/')) {
        v = u.pathname.slice(6).split('/')[0] || '';
      } else if (u.pathname.startsWith('/shorts/')) {
        v = u.pathname.slice(8).split('/')[0] || '';
      } else if (u.pathname.startsWith('/embed/')) {
        v = u.pathname.slice(7).split('/')[0] || '';
      }

      const validV = /^[\w-]{11}$/.test(v) ? v : '';
      const validList = /^[\w-]{12,64}$/.test(list) ? list : '';
      if (!validV && !validList) return null;
      return { v: validV, list: validList, href: href };
    } catch (_) {
      return null;
    }
  }

  // ==================== PHASE 2: EXACT WATCH TRACKER (CLAUDE SECTION 4) ====================
  function loadWatchStore() {
    try {
      const raw = localStorage.getItem(WATCH_STORE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveWatchStore(store) {
    try {
      const cutoff = istDateStr(-30);
      Object.keys(store).forEach(function (d) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < cutoff) delete store[d];
      });
      localStorage.setItem(WATCH_STORE_KEY, JSON.stringify(store));
    } catch (_) {}
  }

  function getWatchRec(store, date, vid, title) {
    if (!store[date]) store[date] = {};
    if (!store[date][vid]) {
      store[date][vid] = { title: title || vid, real: 0, cov: {}, dur: 0, pct: 0, dirty: false };
    } else if (title && (!store[date][vid].title || store[date][vid].title === vid)) {
      store[date][vid].title = title;
    }
    return store[date][vid];
  }

  let prevTick = null;

  function onTick(m, rec) {
    const now = performance.now();
    if (prevTick && prevTick.vid === m.vid && prevTick.state === 1 && m.state === 1 && !document.hidden) {
      const dt = (now - prevTick.now) / 1000;
      const adv = m.t - prevTick.t;
      if (dt > 0 && dt <= 3 && adv > 0 && Math.abs(adv - dt * m.rate) <= 1.5) {
        rec.real += dt;
        for (let b = Math.floor(prevTick.t / 10); b <= Math.floor(m.t / 10); b++) {
          const sec = Math.min(m.t, b * 10 + 10) - Math.max(prevTick.t, b * 10);
          if (sec > 0) rec.cov[b] = Math.min(10, (rec.cov[b] || 0) + sec);
        }
        rec.dirty = true;
      }
    }
    prevTick = { now: now, t: m.t, vid: m.vid, state: m.state };
  }

  function coverage(rec, d) {
    if (!(d > 0)) return 0;
    const n = Math.ceil(d / 10);
    let done = 0;
    for (let b = 0; b < n; b++) {
      if ((rec.cov[b] || 0) >= 0.8 * Math.min(10, d - b * 10)) done++;
    }
    return Math.round((100 * done) / n);
  }

  function coveredSeconds(rec) {
    let total = 0;
    const cov = rec && rec.cov ? rec.cov : {};
    Object.keys(cov).forEach(function (k) { total += Number(cov[k]) || 0; });
    return Math.round(total);
  }

  window.__sd2Tracker = {
    onTick: onTick,
    coverage: coverage,
    coveredSeconds: coveredSeconds,
    resetPrev: function () { prevTick = null; },
  };

  // ==================== PHASE 3: OFFLINE EVENT QUEUE ====================
  function loadQueue() {
    try {
      const raw = localStorage.getItem(QUEUE_STORE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function saveQueue(q) {
    try {
      localStorage.setItem(QUEUE_STORE_KEY, JSON.stringify(q.slice(-120)));
    } catch (_) {}
  }

  function enqueueEvent(kind, tab, title) {
    const q = loadQueue();
    const id = 'ev_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    q.push({
      date: istDateStr(0),
      eventId: id,
      atMs: Date.now(),
      kind: kind,
      tab: String(tab || getCurrentTabName()).slice(0, 48),
      title: String(title || '').slice(0, 140),
    });
    saveQueue(q);
    renderSharedSummary(lastServerSummary);
  }

  function getCurrentTabName() {
    const active = document.querySelector('.dock-item.active');
    if (active) return (active.textContent || '').trim() || active.dataset.nav || 'Lobby';
    return 'Lobby';
  }

  let flushing = false;
  function flushAllSync() {
    if (flushing || !navigator.onLine) return;
    flushing = true;

    const q = loadQueue();
    const store = loadWatchStore();
    const dirtyWatch = [];
    Object.keys(store).forEach(function (date) {
      const dayObj = store[date] || {};
      Object.keys(dayObj).forEach(function (vid) {
        const rec = dayObj[vid];
        if (rec && rec.dirty) {
          dirtyWatch.push({
            date: date,
            videoId: vid,
            title: rec.title || vid,
            realSec: Math.round(rec.real || 0),
            coveredSec: coveredSeconds(rec),
            coveragePct: rec.pct || 0,
          });
        }
      });
    });

    const jobs = [];
    if (q.length > 0) {
      const batch = q.slice(0, 40);
      jobs.push(
        apiFetch('/v2/events', 'POST', { events: batch }).then(function (r) {
          if (r && r.ok) {
            const cur = loadQueue();
            const sentIds = new Set(batch.map(function (x) { return x.eventId; }));
            saveQueue(cur.filter(function (x) { return !sentIds.has(x.eventId); }));
          }
        }).catch(function () {})
      );
    }

    if (dirtyWatch.length > 0) {
      const wBatch = dirtyWatch.slice(0, 30);
      jobs.push(
        apiFetch('/v2/watch', 'POST', { items: wBatch }).then(function (r) {
          if (r && r.ok) {
            const latest = loadWatchStore();
            wBatch.forEach(function (it) {
              if (latest[it.date] && latest[it.date][it.videoId]) {
                latest[it.date][it.videoId].dirty = false;
              }
            });
            saveWatchStore(latest);
          }
        }).catch(function () {})
      );
    }

    Promise.all(jobs).finally(function () {
      flushing = false;
    });
  }

  // ==================== PHASE 1: SPLIT + LANDSCAPE FULLSCREEN YOUTUBE PLAYER ====================
  let dockEl = null;
  let frameEl = null;
  let titleEl = null;
  let statsEl = null;
  let errEl = null;
  let extLinkEl = null;
  let hiddenStripEl = null;
  let hiddenTitleEl = null;
  let activeMedia = null;
  let isDockOpen = false;
  let isDockHidden = false;
  let isFullscreen = false;
  let nativeFsEntered = false;
  let fullBtnEl = null;
  let lastPdfRelayout = 0;

  function setDockHeightCss(px) {
    const h = Math.max(0, Math.round(px || 0));
    document.documentElement.style.setProperty('--sd-vid-h', h + 'px');
    clampMimiBelowDock(h);
    if (h > 0) {
      const now = Date.now();
      if (now - lastPdfRelayout > 250) {
        lastPdfRelayout = now;
        try { window.dispatchEvent(new Event('resize')); } catch (_) {}
      }
    }
  }

  function clampMimiBelowDock(dockH) {
    const mimi = document.getElementById('mimiFloatingPet');
    if (!mimi) return;
    if (dockH > 0) {
      const curTop = parseFloat(mimi.style.top || '0') || 0;
      if (curTop < dockH + 12) {
        mimi.style.top = (dockH + 12) + 'px';
      }
    }
  }

  function sendPauseToPlayer() {
    try {
      if (frameEl && frameEl.contentWindow) {
        frameEl.contentWindow.postMessage('sd-pause', WORKER_ORIGIN);
      }
    } catch (_) {}
    if (typeof window.__sd2PreviewPause === 'function') window.__sd2PreviewPause();
  }

  function ensurePlayerDom() {
    if (dockEl) return;

    dockEl = document.createElement('div');
    dockEl.id = 'sd2VideoDock';
    dockEl.innerHTML =
      '<div id="sd2PlayerWrap">' +
      '  <iframe id="sd2PlayerFrame" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>' +
      '  <button type="button" id="sd2FsExitBtn" aria-label="Exit Fullscreen" style="top:8px;left:50%;right:auto;bottom:auto;transform:translateX(-50%);">✕ Exit</button>' +
      '</div>' +
      '<div id="sd2PlayerErr">' +
      '  <span>Embedding disabled; external watching is not tracked</span>' +
      '  <a id="sd2PlayerExtLink" href="#" target="_blank" rel="noopener" data-sd2-bypass="1">Open in YouTube ↗</a>' +
      '</div>' +
      '<div id="sd2PlayerBar">' +
      '  <div id="sd2PlayerMeta">' +
      '    <div id="sd2PlayerTitle">Lecture</div>' +
      '    <div id="sd2PlayerStats">Real: 0m 00s • Covered: 0%</div>' +
      '  </div>' +
      '  <div id="sd2PlayerActions">' +
      '    <button type="button" id="sd2FullBtn" class="sd2-pbtn sd2-pbtn-full">⛶ Landscape</button>' +
      '    <button type="button" id="sd2HideBtn" class="sd2-pbtn">Hide</button>' +
      '    <button type="button" id="sd2CloseBtn" class="sd2-pbtn sd2-pbtn-close">✕ Close</button>' +
      '  </div>' +
      '</div>';

    document.body.appendChild(dockEl);

    hiddenStripEl = document.createElement('div');
    hiddenStripEl.id = 'sd2HiddenStrip';
    hiddenStripEl.innerHTML =
      '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">⏸ Paused: <strong id="sd2HiddenTitle">Lecture</strong></span>' +
      '<div style="display:flex;gap:6px;flex-shrink:0;">' +
      '  <button type="button" id="sd2ShowBtn" class="sd2-pbtn" style="background:#2563eb;border-color:#3b82f6;">Show</button>' +
      '  <button type="button" id="sd2DropBtn" class="sd2-pbtn sd2-pbtn-close">✕</button>' +
      '</div>';
    document.body.appendChild(hiddenStripEl);

    frameEl = document.getElementById('sd2PlayerFrame');
    titleEl = document.getElementById('sd2PlayerTitle');
    statsEl = document.getElementById('sd2PlayerStats');
    errEl = document.getElementById('sd2PlayerErr');
    extLinkEl = document.getElementById('sd2PlayerExtLink');
    hiddenTitleEl = document.getElementById('sd2HiddenTitle');

    fullBtnEl = document.getElementById('sd2FullBtn');
    fullBtnEl.addEventListener('click', toggleFullscreen);
    const fsExitBtn = document.getElementById('sd2FsExitBtn');
    if (fsExitBtn) fsExitBtn.addEventListener('click', exitFullscreen);
    document.getElementById('sd2HideBtn').addEventListener('click', hidePlayer);
    document.getElementById('sd2CloseBtn').addEventListener('click', closePlayer);
    document.getElementById('sd2ShowBtn').addEventListener('click', showHiddenPlayer);
    document.getElementById('sd2DropBtn').addEventListener('click', closePlayer);

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(function () {
        if (isDockOpen && !isDockHidden && !isFullscreen && dockEl) {
          setDockHeightCss(dockEl.getBoundingClientRect().height);
        }
      });
      ro.observe(dockEl);
    }
  }

  function applyTick(m) {
    if (!m || !m.vid || !activeMedia) return;
    const store = loadWatchStore();
    const today = istDateStr(0);
    const rec = getWatchRec(store, today, m.vid, activeMedia.title);
    onTick(m, rec);
    if (m.d > 0) {
      rec.dur = m.d;
      rec.pct = coverage(rec, m.d);
    }
    saveWatchStore(store);
    if (statsEl) {
      statsEl.textContent = 'Real: ' + fmtDur(rec.real) + ' • Covered: ' + (rec.pct || 0) + '%';
    }
    refreshWatchBadges();
    renderSharedSummary(lastServerSummary);
  }
  window.__sd2ApplyTick = applyTick;

  function openPlayer(parsed, title) {
    ensurePlayerDom();
    activeMedia = {
      v: parsed.v,
      list: parsed.list,
      href: parsed.href,
      title: (title || 'StudyDuo Lecture').trim().slice(0, 140),
    };
    prevTick = null;
    isDockOpen = true;
    isDockHidden = false;

    if (typeof window.__sd2OpenPreviewPlayer === 'function') {
      window.__sd2OpenPreviewPlayer(activeMedia);
    } else {
      const q = parsed.v ? ('v=' + encodeURIComponent(parsed.v)) : ('list=' + encodeURIComponent(parsed.list));
      frameEl.src = WORKER_ORIGIN + '/player?' + q;
    }

    titleEl.textContent = activeMedia.title;
    hiddenTitleEl.textContent = activeMedia.title;
    extLinkEl.href = activeMedia.href;
    errEl.classList.remove('sd2-show');

    if (parsed.v) {
      const store = loadWatchStore();
      const today = istDateStr(0);
      const rec = store[today] && store[today][parsed.v];
      statsEl.textContent = rec
        ? ('Real: ' + fmtDur(rec.real) + ' • Covered: ' + (rec.pct || 0) + '%')
        : 'Real: 0m 00s • Covered: 0%';
    } else {
      statsEl.textContent = 'Playlist • Tracking per video';
    }

    hiddenStripEl.classList.remove('sd2-show');
    dockEl.classList.add('sd2-open');
    document.body.classList.add('sd2-dock-open');
    requestAnimationFrame(function () {
      if (!isFullscreen) setDockHeightCss(dockEl.getBoundingClientRect().height);
    });

    try {
      localStorage.setItem(LAST_LEC_KEY, JSON.stringify({
        v: activeMedia.v, list: activeMedia.list, href: activeMedia.href, title: activeMedia.title
      }));
    } catch (_) {}
    enqueueEvent('lecture', getCurrentTabName(), activeMedia.title);
  }

  function clearFullscreenInlineStyles() {
    if (!dockEl) return;
    ['width', 'height', 'top', 'left', 'right', 'bottom', 'transform', '-webkit-transform', 'transform-origin'].forEach(function (prop) {
      dockEl.style.removeProperty(prop);
    });
  }

  function hasNativeLandscape() {
    return !!(window.StudyDuoNative && typeof window.StudyDuoNative.setLandscape === 'function');
  }

  // Exact edge-to-edge 100% fullscreen landscape (native hardware rotation on APK; CSS 90deg fallback on portrait-locked browsers)
  function syncLandscapeRotation() {
    if (!dockEl) return;
    if (!isFullscreen) {
      dockEl.classList.remove('sd2-landscape-rot');
      document.body.classList.remove('sd2-fs-active');
      clearFullscreenInlineStyles();
      return;
    }
    document.body.classList.add('sd2-fs-active');
    if (hasNativeLandscape()) {
      dockEl.classList.remove('sd2-landscape-rot');
      clearFullscreenInlineStyles();
      return;
    }
    const vw = window.innerWidth || document.documentElement.clientWidth || 360;
    const vh = window.innerHeight || document.documentElement.clientHeight || 640;
    const isPortrait = vh > vw;
    if (isPortrait) {
      // Exit browser :fullscreen top-layer if stuck in portrait so CSS 90deg edge-to-edge fills 100% of screen
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl && (fsEl === dockEl || fsEl === frameEl)) {
        nativeFsEntered = false;
        try {
          if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        } catch (_) {}
      }
      dockEl.classList.add('sd2-landscape-rot');
      dockEl.style.setProperty('top', '0px', 'important');
      dockEl.style.setProperty('left', '0px', 'important');
      dockEl.style.setProperty('right', 'auto', 'important');
      dockEl.style.setProperty('bottom', 'auto', 'important');
      dockEl.style.setProperty('width', vh + 'px', 'important');
      dockEl.style.setProperty('height', vw + 'px', 'important');
      dockEl.style.setProperty('transform-origin', '0 0', 'important');
      dockEl.style.setProperty('-webkit-transform', 'translateX(' + vw + 'px) rotate(90deg)', 'important');
      dockEl.style.setProperty('transform', 'translateX(' + vw + 'px) rotate(90deg)', 'important');
    } else {
      dockEl.classList.remove('sd2-landscape-rot');
      clearFullscreenInlineStyles();
    }
  }

  function exitFullscreen() {
    if (!isFullscreen && !document.fullscreenElement && !document.webkitFullscreenElement) return;
    isFullscreen = false;
    nativeFsEntered = false;
    document.body.classList.remove('sd2-fs-active');
    if (dockEl) {
      dockEl.classList.remove('sd2-fullscreen');
      dockEl.classList.remove('sd2-landscape-rot');
      clearFullscreenInlineStyles();
    }
    if (fullBtnEl) fullBtnEl.textContent = '⛶ Landscape';
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
      if (window.StudyDuoNative && typeof window.StudyDuoNative.setLandscape === 'function') {
        window.StudyDuoNative.setLandscape(false);
      }
      const capSO = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ScreenOrientation;
      if (capSO && typeof capSO.unlock === 'function') {
        capSO.unlock().catch(function () {});
      }
      if (screen.orientation && screen.orientation.unlock) {
        screen.orientation.unlock();
      }
    } catch (_) {}
    requestAnimationFrame(function () {
      if (isDockOpen && !isDockHidden && dockEl) {
        setDockHeightCss(dockEl.getBoundingClientRect().height);
      }
    });
  }

  function enterLandscapeFullscreen() {
    if (!isDockOpen || !dockEl) return;
    isFullscreen = true;
    dockEl.classList.add('sd2-fullscreen');
    dockEl.classList.remove('sd2-landscape-rot');
    clearFullscreenInlineStyles();
    document.body.classList.add('sd2-fs-active');
    if (fullBtnEl) fullBtnEl.textContent = '⤢ Exit';
    // On native APK, rotate hardware screen to landscape and request fullscreen on the player iframe
    // without calling syncLandscapeRotation's portrait exitFullscreen() killer.
    if (hasNativeLandscape()) {
      nativeFsEntered = true;
      try {
        window.StudyDuoNative.setLandscape(true);
        const target = frameEl || dockEl;
        if (target && target.requestFullscreen) {
          target.requestFullscreen().catch(function () { nativeFsEntered = false; });
        } else if (target && target.webkitRequestFullscreen) {
          target.webkitRequestFullscreen();
        } else {
          nativeFsEntered = false;
        }
      } catch (_) {
        nativeFsEntered = false;
      }
      return;
    }
    nativeFsEntered = false;
    syncLandscapeRotation();
    try {
      const capSO = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ScreenOrientation;
      if (capSO && typeof capSO.lock === 'function') {
        capSO.lock({ orientation: 'landscape' })
          .then(function () { setTimeout(syncLandscapeRotation, 120); })
          .catch(syncLandscapeRotation);
      } else if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape')
          .then(function () { setTimeout(syncLandscapeRotation, 120); })
          .catch(syncLandscapeRotation);
      }
    } catch (_) {
      syncLandscapeRotation();
    }
    setTimeout(syncLandscapeRotation, 250);
  }

  function toggleFullscreen() {
    if (!isDockOpen || !dockEl) return;
    if (isFullscreen) {
      exitFullscreen();
    } else {
      enterLandscapeFullscreen();
    }
  }

  function onNativeFullscreenChange() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl && (fsEl === frameEl || fsEl === dockEl)) {
      // User tapped YouTube's built-in fullscreen arrows inside the video player!
      // Try native landscape lock; if Android WebView stays portrait, switch seamlessly
      // into our 100% edge-to-edge rotated fullscreen so BOTH buttons behave identically.
      nativeFsEntered = true;
      try {
        const capSO = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ScreenOrientation;
        if (capSO && typeof capSO.lock === 'function') capSO.lock({ orientation: 'landscape' }).catch(function () {});
        else if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {});
      } catch (_) {}
      setTimeout(function () {
        const stillFs = document.fullscreenElement || document.webkitFullscreenElement;
        if (!stillFs) return;
        const vw = window.innerWidth || document.documentElement.clientWidth || 360;
        const vh = window.innerHeight || document.documentElement.clientHeight || 640;
        if (!hasNativeLandscape() && vh > vw) {
          nativeFsEntered = false;
          enterLandscapeFullscreen();
        } else {
          isFullscreen = true;
          dockEl.classList.add('sd2-fullscreen');
          dockEl.classList.remove('sd2-landscape-rot');
          clearFullscreenInlineStyles();
          document.body.classList.add('sd2-fs-active');
        }
      }, 150);
    } else if (isFullscreen && nativeFsEntered) {
      exitFullscreen();
    }
  }

  window.addEventListener('resize', syncLandscapeRotation);
  document.addEventListener('fullscreenchange', onNativeFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onNativeFullscreenChange);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (isFullscreen) exitFullscreen();
      closeResumeModal();
      closeAddPaperModal();
      closeUniversalAddModal();
    }
  });

  function hidePlayer() {
    if (!isDockOpen) return;
    if (isFullscreen) exitFullscreen();
    sendPauseToPlayer();
    prevTick = null;
    isDockHidden = true;
    dockEl.classList.remove('sd2-open');
    document.body.classList.remove('sd2-dock-open');
    setDockHeightCss(0);
    hiddenStripEl.classList.add('sd2-show');
    flushAllSync();
  }

  function showHiddenPlayer() {
    if (!isDockOpen || !activeMedia) return;
    isDockHidden = false;
    hiddenStripEl.classList.remove('sd2-show');
    dockEl.classList.add('sd2-open');
    document.body.classList.add('sd2-dock-open');
    requestAnimationFrame(function () {
      setDockHeightCss(dockEl.getBoundingClientRect().height);
    });
  }

  function closePlayer() {
    if (isFullscreen) exitFullscreen();
    sendPauseToPlayer();
    prevTick = null;
    isDockOpen = false;
    isDockHidden = false;
    activeMedia = null;
    if (frameEl) frameEl.src = 'about:blank';
    if (dockEl) dockEl.classList.remove('sd2-open');
    if (hiddenStripEl) hiddenStripEl.classList.remove('sd2-show');
    document.body.classList.remove('sd2-dock-open');
    setDockHeightCss(0);
    flushAllSync();
    refreshWatchBadges();
  }

  // Capture-phase YouTube link interceptor
  document.addEventListener('click', function (e) {
    const a = e.target && e.target.closest ? e.target.closest('a[href*="youtu"]') : null;
    if (!a || a.dataset.sd2Bypass === '1') return;
    const parsed = parseYouTubeUrl(a.href);
    if (!parsed) return;
    e.preventDefault();
    const card = a.closest('.rbx-card, [data-vid], li, .rounded-2xl, .rounded-xl');
    let title = a.getAttribute('title') || a.dataset.title || '';
    if (!title && card) {
      const heading = card.querySelector('h3, h4, .font-bold, .text-white');
      if (heading) title = heading.textContent.trim();
    }
    if (!title) title = (a.textContent || '').trim() || 'Lecture';
    openPlayer(parsed, title);
  }, true);

  // Receive tick & error messages from Worker /player iframe
  window.addEventListener('message', function (e) {
    if (e.origin !== WORKER_ORIGIN) return;
    if (!frameEl || e.source !== frameEl.contentWindow) return;
    const m = e.data;
    if (!m || m.sd !== 1) return;

    if (m.type === 'error') {
      if (m.code === 101 || m.code === 150) {
        if (errEl) errEl.classList.add('sd2-show');
        requestAnimationFrame(function () {
          if (isDockOpen && !isDockHidden && !isFullscreen && dockEl) {
            setDockHeightCss(dockEl.getBoundingClientRect().height);
          }
        });
      }
      return;
    }

    if (m.type === 'tick') applyTick(m);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      sendPauseToPlayer();
      prevTick = null;
      flushAllSync();
    } else {
      sendPresenceHeartbeat();
    }
  });
  window.addEventListener('pagehide', function () {
    sendPauseToPlayer();
    flushAllSync();
  });

  function watchOverlayForAutoPause(id) {
    const el = document.getElementById(id);
    if (!el || typeof MutationObserver !== 'function') return;
    const mo = new MutationObserver(function () {
      const visible = !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none';
      if (visible && isDockOpen) {
        sendPauseToPlayer();
        prevTick = null;
      }
    });
    mo.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
  }

  function handleSd2BackStep() {
    const otaMod = document.getElementById('sd2OtaModal');
    if (otaMod && otaMod.classList.contains('sd2-show')) { return true; }
    const fv = document.getElementById('sd2FileViewer');
    if (fv) { fv.remove(); return true; }
    const uMod = document.getElementById('sd2UniAddModal');
    if (uMod && uMod.classList.contains('sd2-show')) { closeUniversalAddModal(); return true; }
    const aMod = document.getElementById('sd2AddPaperModal');
    if (aMod && aMod.classList.contains('sd2-show')) { closeAddPaperModal(); return true; }
    const rMod = document.getElementById('sd2ResumeModal');
    if (rMod && rMod.classList.contains('sd2-show')) { closeResumeModal(); return true; }
    if (isFullscreen) { exitFullscreen(); return true; }
    if (isDockOpen) { closePlayer(); return true; }
    return false;
  }

  function bindAndroidBack() {
    try {
      if (typeof window.closeTop === 'function' && !window.closeTop.__sd2Wrapped) {
        const origCloseTop = window.closeTop;
        const wrapped = function () {
          if (handleSd2BackStep()) return true;
          if (origCloseTop()) return true;
          if (isLibraryVisible() && libraryGoUp()) return true;
          return false;
        };
        wrapped.__sd2Wrapped = true;
        window.closeTop = wrapped;
        return;
      }
      const capApp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
      if (capApp && typeof capApp.addListener === 'function') {
        capApp.addListener('backButton', function () {
          if (handleSd2BackStep()) return;
          if (isLibraryVisible() && libraryGoUp()) return;
        });
      }
    } catch (_) {}
  }

  // ==================== PHASE 2: LECTURE CARD PROGRESS BARS ====================
  function refreshWatchBadges() {
    const store = loadWatchStore();
    const byVid = {};
    Object.keys(store).forEach(function (d) {
      const dayMap = store[d] || {};
      Object.keys(dayMap).forEach(function (vid) {
        const r = dayMap[vid];
        if (!byVid[vid]) byVid[vid] = { real: 0, pct: 0 };
        byVid[vid].real += Number(r.real) || 0;
        byVid[vid].pct = Math.max(byVid[vid].pct, Number(r.pct) || 0);
      });
    });

    document.querySelectorAll('a[href*="youtu"]').forEach(function (a) {
      if (a.dataset.sd2Bypass === '1') return;
      const parsed = parseYouTubeUrl(a.href);
      if (!parsed || !parsed.v || !byVid[parsed.v]) return;
      const info = byVid[parsed.v];
      if (info.real < 1 && info.pct === 0) return;

      const card = a.closest('.rbx-card, .rounded-2xl, .rounded-xl') || a.parentElement;
      if (!card) return;
      let pill = card.querySelector('.sd2-watch-pill[data-vid="' + parsed.v + '"]');
      if (!pill) {
        pill = document.createElement('div');
        pill.className = 'sd2-watch-pill';
        pill.dataset.vid = parsed.v;
        card.appendChild(pill);
      }
      pill.innerHTML =
        '<span>✓ ' + fmtDur(info.real) + ' (' + info.pct + '%)</span>' +
        '<div class="sd2-watch-track"><div class="sd2-watch-fill" style="width:' + Math.min(100, info.pct) + '%"></div></div>';
    });
  }

  // ==================== PHASE 3: PRESENCE, ONE-PAGE LOBBY & RESUME POPUP ====================
  let lastServerSummary = null;
  let activeSummaryTab = 'partner';
  let cachedPhotos = { abhishek: '', riya: '' };
  let linkErrorMsg = '';
  let resumeModalDay = null;

  function updatePartnerPresenceUi(partnerPres, serverTimeMs) {
    const dot = document.getElementById('liveDotGlobal');
    const banner = document.getElementById('liveBannerText');
    if (!partnerPres || !partnerPres.lastSeenMs) return;

    const refNow = serverTimeMs || Date.now();
    const ageMs = refNow - Number(partnerPres.lastSeenMs);
    const isOnline = ageMs >= -15000 && ageMs < 90000;

    if (dot) {
      dot.style.backgroundColor = isOnline ? '#10b981' : '#64748b';
      dot.style.boxShadow = isOnline ? '0 0 8px rgba(16, 185, 129, 0.8)' : 'none';
    }
    if (banner) {
      banner.textContent = isOnline
        ? ('Linked • Partner online now (' + (partnerPres.tab || 'StudyDuo') + ')')
        : ('Linked - Last online ' + fmtTimeShort(partnerPres.lastSeenMs));
    }
  }

  function sendPresenceHeartbeat() {
    if (document.hidden || !navigator.onLine) return;
    apiFetch('/v2/presence', 'POST', { tab: getCurrentTabName() })
      .then(function (r) {
        if (r && r.ok) updatePartnerPresenceUi(r.partner, r.serverTimeMs);
      })
      .catch(function () {});
  }

  function flattenWatchedLectures(watchByDate) {
    const list = [];
    if (!watchByDate || typeof watchByDate !== 'object') return list;
    Object.keys(watchByDate).sort().reverse().forEach(function (date) {
      const dayMap = watchByDate[date] || {};
      Object.keys(dayMap).forEach(function (vid) {
        const r = dayMap[vid];
        if (!r) return;
        const sec = Number(r.realSec !== undefined ? r.realSec : r.real) || 0;
        const pct = Number(r.coveragePct !== undefined ? r.coveragePct : r.pct) || 0;
        if (sec > 0 || pct > 0) {
          list.push({ date: date, vid: vid, title: r.title || vid, sec: sec, pct: pct });
        }
      });
    });
    return list;
  }

  function sumDayWatchSec(dayWatchObj) {
    if (!dayWatchObj || typeof dayWatchObj !== 'object') return 0;
    let total = 0;
    Object.keys(dayWatchObj).forEach(function (vid) {
      const r = dayWatchObj[vid];
      total += Number(r && (r.realSec !== undefined ? r.realSec : r.real)) || 0;
    });
    return total;
  }

  function getMergedMyWatchMap(summary) {
    const localStore = loadWatchStore();
    const myWatchMap = Object.assign({}, (summary && summary.me && summary.me.watch) || {});
    Object.keys(localStore).forEach(function (d) {
      myWatchMap[d] = Object.assign({}, myWatchMap[d] || {}, localStore[d]);
    });
    return myWatchMap;
  }

  function loadLastLecture() {
    try {
      const raw = localStorage.getItem(LAST_LEC_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  function isCoupleLinked(summary) {
    try {
      if (localStorage.getItem(LINK_STORE_KEY) === '1') return true;
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const st = JSON.parse(raw);
        if (st && st.coupleLinked) return true;
      }
    } catch (_) {}
    if (summary && summary.link && (summary.link.linked || summary.link.locked)) {
      try { localStorage.setItem(LINK_STORE_KEY, '1'); } catch (_) {}
      return true;
    }
    return false;
  }

  function isCoupleLocked(summary) {
    if (summary && summary.link && summary.link.locked) return true;
    return isCoupleLinked(summary);
  }

  function captureRealProfilePhotos() {
    if (!cachedPhotos.abhishek) {
      const aImg = document.querySelector('#view-lobby img[alt="Abhishek"], #sd2LegacyWrap img[alt="Abhishek"]');
      if (aImg && aImg.src) cachedPhotos.abhishek = aImg.src;
    }
    if (!cachedPhotos.riya) {
      const rImg = document.querySelector('#view-lobby img[alt="Riya"], #sd2LegacyWrap img[alt="Riya"]');
      if (rImg && rImg.src) cachedPhotos.riya = rImg.src;
    }
  }

  // ---- Resume Lecture Day Popup (#sd2ResumeModal) ----
  function ensureResumeModal() {
    let mod = document.getElementById('sd2ResumeModal');
    if (mod) return mod;
    mod = document.createElement('div');
    mod.id = 'sd2ResumeModal';
    mod.className = 'sd2-modal-backdrop';
    mod.innerHTML =
      '<div class="sd2-modal-box">' +
      '  <div class="sd2-modal-head">' +
      '    <div>' +
      '      <div style="font-size:13.5px;font-weight:800;color:#fff;">▶ Select Lecture to Resume</div>' +
      '      <div style="font-size:10.5px;color:#94a3b8;">All lectures watched in one day (IST)</div>' +
      '    </div>' +
      '    <button type="button" id="sd2ResumeCloseBtn" class="sd2-pbtn sd2-pbtn-close">✕</button>' +
      '  </div>' +
      '  <div id="sd2ResumeDayPills" class="sd2-sub-pills" style="margin-bottom:10px;"></div>' +
      '  <div id="sd2ResumeList"></div>' +
      '</div>';
    document.body.appendChild(mod);
    mod.addEventListener('click', function (e) {
      if (e.target === mod) closeResumeModal();
    });
    document.getElementById('sd2ResumeCloseBtn').addEventListener('click', closeResumeModal);
    return mod;
  }

  function closeResumeModal() {
    const mod = document.getElementById('sd2ResumeModal');
    if (mod) mod.classList.remove('sd2-show');
  }

  function renderResumeModalBody() {
    const today = istDateStr(0);
    const yesterday = istDateStr(-1);
    const myWatchMap = getMergedMyWatchMap(lastServerSummary);
    const allDates = Object.keys(myWatchMap).filter(function (d) {
      return sumDayWatchSec(myWatchMap[d]) > 0 || Object.keys(myWatchMap[d] || {}).length > 0;
    }).sort().reverse();
    if (!allDates.includes(today)) allDates.unshift(today);
    if (!resumeModalDay || !allDates.includes(resumeModalDay)) {
      resumeModalDay = today;
    }

    const pillsWrap = document.getElementById('sd2ResumeDayPills');
    if (pillsWrap) {
      pillsWrap.innerHTML = allDates.slice(0, 7).map(function (d) {
        const lbl = d === today ? 'Today' : (d === yesterday ? 'Yesterday' : d.slice(5));
        const cnt = Object.keys(myWatchMap[d] || {}).filter(function (vid) {
          const r = myWatchMap[d][vid];
          return r && ((Number(r.realSec !== undefined ? r.realSec : r.real) || 0) > 0 || (Number(r.coveragePct !== undefined ? r.coveragePct : r.pct) || 0) > 0);
        }).length;
        return '<button type="button" class="sd2-sub-pill ' + (d === resumeModalDay ? 'sd2-active' : '') + '" data-sd2-rday="' + d + '">' + escapeHtml(lbl) + ' (' + cnt + ')</button>';
      }).join('');
      pillsWrap.querySelectorAll('[data-sd2-rday]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          resumeModalDay = btn.dataset.sd2Rday;
          renderResumeModalBody();
        });
      });
    }

    const listWrap = document.getElementById('sd2ResumeList');
    if (!listWrap) return;

    const dayObj = myWatchMap[resumeModalDay] || {};
    const items = Object.keys(dayObj).map(function (vid) {
      const r = dayObj[vid];
      const sec = Number(r && (r.realSec !== undefined ? r.realSec : r.real)) || 0;
      const pct = Number(r && (r.coveragePct !== undefined ? r.coveragePct : r.pct)) || 0;
      return { vid: vid, title: (r && r.title) || vid, sec: sec, pct: pct };
    }).filter(function (x) { return x.sec > 0 || x.pct > 0; });

    if (items.length === 0) {
      listWrap.innerHTML =
        '<div class="sd2-bcom-empty" style="margin-bottom:10px;">No lectures watched on <strong>' + escapeHtml(resumeModalDay === today ? 'Today' : resumeModalDay) + '</strong> yet.</div>' +
        '<div style="display:flex;gap:8px;">' +
        '  <button type="button" class="sd2-prac-btn sd2-prac-paper" id="sd2GoSscBtn">Open SSC Lectures</button>' +
        '  <button type="button" class="sd2-prac-btn sd2-prac-sol" id="sd2GoBcomBtn">Open B.Com Lectures</button>' +
        '</div>';
      const goSsc = document.getElementById('sd2GoSscBtn');
      const goBcom = document.getElementById('sd2GoBcomBtn');
      if (goSsc) goSsc.addEventListener('click', function () {
        closeResumeModal();
        const nav = document.querySelector('.dock-item[data-nav="ssc"]');
        if (nav) nav.click();
      });
      if (goBcom) goBcom.addEventListener('click', function () {
        closeResumeModal();
        const nav = document.querySelector('.dock-item[data-nav="bcom"]');
        if (nav) nav.click();
      });
      return;
    }

    listWrap.innerHTML = items.map(function (it, idx) {
      return (
        '<button type="button" class="sd2-act-row" data-sd2-play-idx="' + idx + '" style="width:100%;cursor:pointer;text-align:left;flex-direction:column;align-items:stretch;gap:5px;padding:9px 11px;">' +
        '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
        '    <span style="font-weight:800;color:#fff;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">▶ ' + escapeHtml(it.title) + '</span>' +
        '    <span style="color:#6ee7b7;font-weight:800;font-size:11px;white-space:nowrap;">' + fmtDur(it.sec) + ' • ' + it.pct + '%</span>' +
        '  </div>' +
        '  <div class="sd2-watch-track"><div class="sd2-watch-fill" style="width:' + Math.min(100, it.pct) + '%"></div></div>' +
        '</button>'
      );
    }).join('');

    listWrap.querySelectorAll('[data-sd2-play-idx]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const it = items[Number(btn.dataset.sd2PlayIdx)];
        if (!it) return;
        closeResumeModal();
        openPlayer({
          v: it.vid,
          list: '',
          href: 'https://www.youtube.com/watch?v=' + encodeURIComponent(it.vid),
        }, it.title);
      });
    });
  }

  function openResumeModal() {
    const mod = ensureResumeModal();
    resumeModalDay = istDateStr(0);
    renderResumeModalBody();
    mod.classList.add('sd2-show');
  }

  function mountCleanLobby() {
    const lobby = document.getElementById('view-lobby');
    if (!lobby || document.getElementById('sd2LobbyRoot')) return;

    captureRealProfilePhotos();

    const legacyWrap = document.createElement('div');
    legacyWrap.id = 'sd2LegacyWrap';
    legacyWrap.style.display = 'none';
    while (lobby.firstChild) {
      legacyWrap.appendChild(lobby.firstChild);
    }

    const root = document.createElement('div');
    root.id = 'sd2LobbyRoot';

    lobby.classList.add('sd2-clean-lobby');
    lobby.appendChild(root);
    lobby.appendChild(legacyWrap);
  }

  function calcDayStats(dayWatchObj) {
    if (!dayWatchObj || typeof dayWatchObj !== 'object') {
      return { sec: 0, count: 0, avgPct: 0 };
    }
    let sec = 0, count = 0, pctSum = 0;
    Object.keys(dayWatchObj).forEach(function (vid) {
      const r = dayWatchObj[vid];
      if (!r) return;
      const rs = Number(r.realSec !== undefined ? r.realSec : r.real) || 0;
      const rp = Number(r.coveragePct !== undefined ? r.coveragePct : r.pct) || 0;
      if (rs > 0 || rp > 0) {
        sec += rs;
        count++;
        pctSum += rp;
      }
    });
    return { sec: sec, count: count, avgPct: count ? Math.round(pctSum / count) : 0 };
  }


  // ---- Exam Prep Progress (SSC & B.Com calculated from watched lectures) ----
  const catalogVids = { ssc: new Set(), bcom: new Set() };

  function indexCatalogVideos() {
    const sscEl = document.getElementById('view-ssc');
    if (sscEl) {
      sscEl.querySelectorAll('a[href*="youtu"]').forEach(function (a) {
        const p = parseYouTubeUrl(a.href);
        if (p && p.v) catalogVids.ssc.add(p.v);
      });
    }
    const bcomEl = document.getElementById('view-bcom');
    if (bcomEl) {
      bcomEl.querySelectorAll('a[href*="youtu"]').forEach(function (a) {
        const p = parseYouTubeUrl(a.href);
        if (p && p.v) catalogVids.bcom.add(p.v);
      });
    }
  }

  function classifyLectureTrack(vid, title) {
    if (catalogVids.ssc.has(vid)) return 'ssc';
    if (catalogVids.bcom.has(vid)) return 'bcom';
    const low = String(title || '').toLowerCase();
    if (/\b(b\.?com|bcom|corporate|amalg|share|debenture|income\s*tax|residential\s*status|digital\s*fluency|microfinance|gender|unit\s*[ivx])\b/i.test(low)) {
      return 'bcom';
    }
    if (/\b(ssc|chsl|cgl|maths|math|english|gk|reasoning|percentage|ratio|coding|number\s*system|algebra|trig)\b/i.test(low)) {
      return 'ssc';
    }
    return '';
  }

  function calcPrepProgress(watchByDate) {
    indexCatalogVideos();
    const totalSsc = Math.max(catalogVids.ssc.size, 70);
    const totalBcom = Math.max(catalogVids.bcom.size, 32);
    const bestByVid = {};

    if (watchByDate && typeof watchByDate === 'object') {
      Object.keys(watchByDate).forEach(function (d) {
        const dayObj = watchByDate[d] || {};
        Object.keys(dayObj).forEach(function (vid) {
          const r = dayObj[vid];
          if (!r) return;
          const pct = Math.min(100, Math.max(0, Number(r.coveragePct !== undefined ? r.coveragePct : r.pct) || 0));
          const sec = Number(r.realSec !== undefined ? r.realSec : r.real) || 0;
          if (pct <= 0 && sec <= 0) return;
          const prev = bestByVid[vid];
          if (!prev || pct > prev.pct) {
            bestByVid[vid] = { pct: pct > 0 ? pct : 1, title: r.title || vid };
          }
        });
      });
    }

    let sscSum = 0, sscCount = 0, bcomSum = 0, bcomCount = 0;
    Object.keys(bestByVid).forEach(function (vid) {
      const info = bestByVid[vid];
      const tr = classifyLectureTrack(vid, info.title);
      if (tr === 'ssc') {
        sscSum += info.pct;
        sscCount++;
      } else if (tr === 'bcom') {
        bcomSum += info.pct;
        bcomCount++;
      }
    });

    return {
      sscPct: Math.min(100, Math.round(sscSum / totalSsc)),
      sscCount: sscCount,
      sscTotal: totalSsc,
      bcomPct: Math.min(100, Math.round(bcomSum / totalBcom)),
      bcomCount: bcomCount,
      bcomTotal: totalBcom,
    };
  }
  window.__sd2CalcPrepProgress = calcPrepProgress;

  function renderSharedSummary(summary) {
    mountCleanLobby();
    captureRealProfilePhotos();
    const root = document.getElementById('sd2LobbyRoot');
    if (!root) return;

    const qLen = loadQueue().length;
    const isMeAbhi = isAbhishek();
    const meName = (summary && summary.me && summary.me.name) || (isMeAbhi ? 'Abhishek' : 'Riya');
    const pName = (summary && summary.partner && summary.partner.name) || (isMeAbhi ? 'Riya' : 'Abhishek');

    const linked = isCoupleLinked(summary);
    const locked = isCoupleLocked(summary);

    const oldLinkBtn = document.getElementById('openLiveLinkBtn');
    if (oldLinkBtn) oldLinkBtn.style.display = 'none';

    const pPres = summary && summary.partner && summary.partner.presence;
    const refNow = (summary && summary.serverTimeMs) || Date.now();
    const isPartnerOnline = !!(pPres && pPres.lastSeenMs && (refNow - Number(pPres.lastSeenMs)) < 90000);
    const partnerSub = pPres && pPres.lastSeenMs
      ? (isPartnerOnline ? ('Online • ' + (pPres.tab || 'StudyDuo')) : ('Last ' + fmtTimeShort(pPres.lastSeenMs)))
      : (linked ? 'Linked' : 'Not linked');

    const myWatchMap = getMergedMyWatchMap(summary);
    const partnerWatchMap = (summary && summary.partner && summary.partner.watch) || {};

    const today = istDateStr(0);
    const myToday = calcDayStats(myWatchMap[today]);
    const pToday = calcDayStats(partnerWatchMap[today]);

    const abhiStats = isMeAbhi ? myToday : pToday;
    const myPrep = calcPrepProgress(Object.assign({ all: (summary && summary.me && summary.me.best) || {} }, myWatchMap));
    const pPrep = calcPrepProgress(Object.assign({ all: (summary && summary.partner && summary.partner.best) || {} }, partnerWatchMap));
    const abhiPrep = isMeAbhi ? myPrep : pPrep;
    const riyaPrep = isMeAbhi ? pPrep : myPrep;
    const riyaStats = isMeAbhi ? pToday : myToday;
    const abhiOnline = isMeAbhi ? true : isPartnerOnline;
    const riyaOnline = isMeAbhi ? isPartnerOnline : true;
    const abhiSub = isMeAbhi ? ('Online • ' + abhiStats.count + ' lec') : partnerSub;
    const riyaSub = isMeAbhi ? partnerSub : ('Online • ' + riyaStats.count + ' lec');

    const myLectures = flattenWatchedLectures(myWatchMap);
    const partnerLectures = flattenWatchedLectures(partnerWatchMap);
    const days = (summary && Array.isArray(summary.days) && summary.days.length)
      ? summary.days
      : [0, -1, -2, -3, -4, -5, -6].map(istDateStr);

    let feedHtml = '';
    if (activeSummaryTab === 'partner') {
      if (partnerLectures.length === 0) {
        feedHtml = '<div class="sd2-bcom-empty">No watched lectures synced from <strong>' + escapeHtml(pName) + '</strong> yet.</div>';
      } else {
        feedHtml = partnerLectures.slice(0, 12).map(function (it) {
          return (
            '<div class="sd2-act-row" style="flex-direction:column;align-items:stretch;gap:4px;">' +
            '  <div style="display:flex;justify-content:space-between;gap:6px;">' +
            '    <span style="font-weight:700;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(it.title) + '</span>' +
            '    <span style="color:#f472b6;font-weight:800;white-space:nowrap;">' + fmtDur(it.sec) + ' • ' + it.pct + '%</span>' +
            '  </div>' +
            '  <div style="display:flex;align-items:center;gap:6px;">' +
            '    <div class="sd2-watch-track"><div class="sd2-watch-fill" style="background:#ec4899;width:' + Math.min(100, it.pct) + '%"></div></div>' +
            '    <span style="font-size:9.5px;color:#94a3b8;">' + escapeHtml(it.date === today ? 'Today' : it.date) + '</span>' +
            '  </div>' +
            '</div>'
          );
        }).join('');
      }
    } else if (activeSummaryTab === 'me') {
      if (myLectures.length === 0) {
        feedHtml = '<div class="sd2-bcom-empty">Tap Play on any SSC or B.Com lecture to track real watch time &amp; coverage %.</div>';
      } else {
        feedHtml = myLectures.slice(0, 12).map(function (it) {
          return (
            '<div class="sd2-act-row" style="flex-direction:column;align-items:stretch;gap:4px;">' +
            '  <div style="display:flex;justify-content:space-between;gap:6px;">' +
            '    <span style="font-weight:700;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(it.title) + '</span>' +
            '    <span style="color:#6ee7b7;font-weight:800;white-space:nowrap;">' + fmtDur(it.sec) + ' • ' + it.pct + '%</span>' +
            '  </div>' +
            '  <div style="display:flex;align-items:center;gap:6px;">' +
            '    <div class="sd2-watch-track"><div class="sd2-watch-fill" style="width:' + Math.min(100, it.pct) + '%"></div></div>' +
            '    <span style="font-size:9.5px;color:#94a3b8;">' + escapeHtml(it.date === today ? 'Today' : it.date) + '</span>' +
            '  </div>' +
            '</div>'
          );
        }).join('');
      }
    } else {
      feedHtml = days.map(function (d) {
        const mySec = sumDayWatchSec(myWatchMap[d]);
        const pSec = sumDayWatchSec(partnerWatchMap[d]);
        const label = d === today ? ('Today (' + d.slice(5) + ')') : d;
        return (
          '<div class="sd2-act-row">' +
          '  <span style="font-weight:700;color:#fff;">' + escapeHtml(label) + '</span>' +
          '  <div style="text-align:right;">' +
          '    <span style="color:#60a5fa;font-weight:700;">' + escapeHtml(meName) + ': ' + fmtDur(mySec) + '</span>' +
          '    <span style="color:#64748b;margin:0 4px;">|</span>' +
          '    <span style="color:#f472b6;font-weight:700;">' + escapeHtml(pName) + ': ' + fmtDur(pSec) + '</span>' +
          '  </div>' +
          '</div>'
        );
      }).join('');
    }

    const abhiAvatarHtml = cachedPhotos.abhishek
      ? '<img src="' + cachedPhotos.abhishek + '" alt="Abhishek" class="sd2-photo-img sd2-photo-boy" />'
      : '<div class="sd2-photo-img sd2-photo-boy" style="display:flex;align-items:center;justify-content:center;font-weight:800;font-size:18px;background:#1d4ed8;color:#fff;">A</div>';

    const riyaAvatarHtml = cachedPhotos.riya
      ? '<img src="' + cachedPhotos.riya + '" alt="Riya" class="sd2-photo-img sd2-photo-girl" />'
      : '<div class="sd2-photo-img sd2-photo-girl" style="display:flex;align-items:center;justify-content:center;font-weight:800;font-size:18px;background:#be185d;color:#fff;">R</div>';

    const linkSlotHtml = '';

    const last = loadLastLecture();
    const resumeSub = myToday.count > 0
      ? (myToday.count + ' lecture' + (myToday.count > 1 ? 's' : '') + ' today • Tap to pick')
      : (last && last.title ? last.title : 'Tap to pick from watched lectures');

    root.innerHTML =
      '<!-- 1. Compact Top Duo Card with BOTH Real Profile Pictures -->' +
      '<div class="sd2-card">' +
      '  <div class="sd2-duo-grid">' +
      '    <div class="sd2-person-col">' +
      '      <div class="sd2-photo-wrap">' + abhiAvatarHtml + '<span class="sd2-photo-dot ' + (abhiOnline ? 'sd2-on' : 'sd2-off') + '"></span></div>' +
      '      <div class="sd2-person-name">Abhishek</div>' +
      '      <div class="sd2-person-stat" style="color:#60a5fa;">' + fmtDur(abhiStats.sec) + '</div>' +
      '      <div class="sd2-person-sub">' + escapeHtml(abhiSub) + '</div>' +
      '    </div>' +
      '    <div class="sd2-duo-center">' +
      (locked
        ? '<span class="sd2-linked-badge">🔒 Linked</span>'
        : '<span class="sd2-linked-badge">✓ Synced • Waiting</span>') +
      '      <span style="font-size:9.5px;color:#64748b;font-weight:700;">TODAY (IST)</span>' +
      '    </div>' +
      '    <div class="sd2-person-col">' +
      '      <div class="sd2-photo-wrap">' + riyaAvatarHtml + '<span class="sd2-photo-dot ' + (riyaOnline ? 'sd2-on' : 'sd2-off') + '"></span></div>' +
      '      <div class="sd2-person-name">Riya</div>' +
      '      <div class="sd2-person-stat" style="color:#f472b6;">' + fmtDur(riyaStats.sec) + '</div>' +
      '      <div class="sd2-person-sub">' + escapeHtml(riyaSub) + '</div>' +
      '    </div>' +
      '  </div>' +
      linkSlotHtml +
      '</div>' +

      '<!-- 2. Clean 2-Item Handy Strip: Resume Lecture Popup + Call (NO Focus Button) -->' +
      '<div class="sd2-handy-strip">' +
      '  <button type="button" class="sd2-resume-btn" id="sd2ResumeLecBtn">' +
      '    <span class="sd2-resume-icon">▶</span>' +
      '    <span style="min-width:0;flex:1;">' +
      '      <span style="display:block;font-size:10px;font-weight:800;color:#fbcfe8;text-transform:uppercase;">Resume Lecture</span>' +
      '      <span style="display:block;font-size:11.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(resumeSub) + '</span>' +
      '    </span>' +
      '  </button>' +
      '  <button type="button" class="sd2-call-pill" id="sd2QuickCallBtn">' +
      '    <span style="font-size:15px;">📞</span>' +
      '    <span>Call</span>' +
      '  </button>' +
      '</div>' +

      '<!-- 3. Compact One-Page Watched Lectures & 7-Day Activity -->' +
      '<div class="sd2-card">' +
      '  <div class="sd2-act-head">' +
      '    <span class="sd2-act-title">Study Tracker &amp; History</span>' +
      '    <span class="sd2-act-badge">' + (qLen > 0 ? (qLen + ' queued') : 'Synced') + '</span>' +
      '  </div>' +
      '  <div class="sd2-act-tabs">' +
      '    <button type="button" class="sd2-act-tab ' + (activeSummaryTab === 'partner' ? 'sd2-active' : '') + '" data-sd2-stab="partner">' + escapeHtml(pName) + ' (' + partnerLectures.length + ')</button>' +
      '    <button type="button" class="sd2-act-tab ' + (activeSummaryTab === 'me' ? 'sd2-active' : '') + '" data-sd2-stab="me">You (' + myLectures.length + ')</button>' +
      '    <button type="button" class="sd2-act-tab ' + (activeSummaryTab === 'days' ? 'sd2-active' : '') + '" data-sd2-stab="days">7-Day Log</button>' +
      '  </div>' +
      '  <div class="sd2-feed-scroll">' + feedHtml + '</div>' +
      '  <div class="sd2-act-note">Counts real playback only (seeks/pauses = 0s). Auto-prunes after 30 days.</div>' +
      '</div>' +

      '<!-- 4. SSC & B.Com Exam Preparation Progress Bar (Calculated from Watched Lectures) -->' +
      '<div class="sd2-card">' +
      '  <div class="sd2-act-head" style="margin-bottom:6px;">' +
      '    <span class="sd2-act-title">📊 Exam Preparation Progress</span>' +
      '    <span style="font-size:9.5px;color:#94a3b8;font-weight:700;">From watched lectures</span>' +
      '  </div>' +
      '  <div class="sd2-prep-grid">' +
      '    <div class="sd2-prep-box">' +
      '      <div class="sd2-prep-head"><span>🎯 SSC</span><span style="color:#94a3b8;font-size:9.5px;">' + abhiPrep.sscTotal + ' lec</span></div>' +
      '      <div class="sd2-prep-row">' +
      '        <div class="sd2-prep-lbl"><span style="color:#60a5fa;">Abhishek</span><span style="color:#cbd5e1;">' + abhiPrep.sscPct + '% (' + abhiPrep.sscCount + '/' + abhiPrep.sscTotal + ')</span></div>' +
      '        <div class="sd2-prep-track"><div class="sd2-prep-fill-boy" style="width:' + Math.max(abhiPrep.sscPct, abhiPrep.sscCount > 0 ? 3 : 0) + '%"></div></div>' +
      '      </div>' +
      '      <div class="sd2-prep-row">' +
      '        <div class="sd2-prep-lbl"><span style="color:#f472b6;">Riya</span><span style="color:#cbd5e1;">' + riyaPrep.sscPct + '% (' + riyaPrep.sscCount + '/' + riyaPrep.sscTotal + ')</span></div>' +
      '        <div class="sd2-prep-track"><div class="sd2-prep-fill-girl" style="width:' + Math.max(riyaPrep.sscPct, riyaPrep.sscCount > 0 ? 3 : 0) + '%"></div></div>' +
      '      </div>' +
      '    </div>' +
      '    <div class="sd2-prep-box">' +
      '      <div class="sd2-prep-head"><span>📚 B.Com</span><span style="color:#94a3b8;font-size:9.5px;">' + abhiPrep.bcomTotal + ' lec</span></div>' +
      '      <div class="sd2-prep-row">' +
      '        <div class="sd2-prep-lbl"><span style="color:#60a5fa;">Abhishek</span><span style="color:#cbd5e1;">' + abhiPrep.bcomPct + '% (' + abhiPrep.bcomCount + '/' + abhiPrep.bcomTotal + ')</span></div>' +
      '        <div class="sd2-prep-track"><div class="sd2-prep-fill-boy" style="width:' + Math.max(abhiPrep.bcomPct, abhiPrep.bcomCount > 0 ? 3 : 0) + '%"></div></div>' +
      '      </div>' +
      '      <div class="sd2-prep-row">' +
      '        <div class="sd2-prep-lbl"><span style="color:#f472b6;">Riya</span><span style="color:#cbd5e1;">' + riyaPrep.bcomPct + '% (' + riyaPrep.bcomCount + '/' + riyaPrep.bcomTotal + ')</span></div>' +
      '        <div class="sd2-prep-track"><div class="sd2-prep-fill-girl" style="width:' + Math.max(riyaPrep.bcomPct, riyaPrep.bcomCount > 0 ? 3 : 0) + '%"></div></div>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    // Wire Resume Lecture Popup (shows all lectures in one day to select)
    const resumeBtn = document.getElementById('sd2ResumeLecBtn');
    if (resumeBtn) {
      resumeBtn.addEventListener('click', openResumeModal);
    }

    const callBtn = document.getElementById('sd2QuickCallBtn');
    if (callBtn) {
      callBtn.addEventListener('click', function () {
        const orig = document.getElementById('lobbyCallPartnerBtn') || document.getElementById('headerCallPartnerBtn');
        if (orig) orig.click();
      });
    }

    // Wire unified Iloveyou one-time permanent link (syncs BOTH Tracking + Calling)
    const linkSubmit = document.getElementById('sd2LinkSubmitBtn');
    const linkInput = document.getElementById('sd2LinkCodeInput');
    if (linkSubmit && linkInput) {
      function submitCode() {
        const raw = (linkInput.value || '').trim();
        const norm = raw.toLowerCase().replace(/\s+/g, '');
        if (norm !== 'iloveyou') {
          linkErrorMsg = 'Wrong code. Enter Iloveyou to link Tracking & Call.';
          renderSharedSummary(lastServerSummary);
          return;
        }
        linkErrorMsg = '';
        try {
          localStorage.setItem(LINK_STORE_KEY, '1');
          const rawSt = localStorage.getItem(STORE_KEY);
          if (rawSt) {
            const st = JSON.parse(rawSt);
            if (st) {
              st.coupleLinked = true;
              localStorage.setItem(STORE_KEY, JSON.stringify(st));
            }
          }
          const callPlugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.StudyDuoCall;
          if (callPlugin) {
            const me = detectUser();
            if (typeof callPlugin.setProfile === 'function') {
              callPlugin.setProfile({ user: me, partner: me === 'abhishek' ? 'riya' : 'abhishek', linked: true }).catch(function () {});
            } else if (typeof callPlugin.syncUser === 'function') {
              callPlugin.syncUser({ user: me }).catch(function () {});
            }
          }
        } catch (_) {}
        apiFetch('/partner/link', 'POST', { code: 'Iloveyou' }).catch(function () {});
        sendPresenceHeartbeat();
        const syncModal = document.getElementById('syncModal');
        if (syncModal) syncModal.classList.add('hidden');
        if (lastServerSummary) {
          lastServerSummary.link = { linked: true, locked: true };
        }
        renderSharedSummary(lastServerSummary);
      }
      linkSubmit.addEventListener('click', submitCode);
      linkInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') submitCode();
      });
    }

    root.querySelectorAll('[data-sd2-stab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeSummaryTab = btn.dataset.sd2Stab;
        renderSharedSummary(lastServerSummary);
      });
    });
  }
  window.__sd2SetSummary = function (s) {
    lastServerSummary = s;
    renderSharedSummary(s);
  };

  function fetchSharedSummary() {
    if (!navigator.onLine) return;
    apiFetch('/v2/summary', 'GET')
      .then(function (r) {
        if (r && r.ok) {
          lastServerSummary = r;
          updatePartnerPresenceUi(r.partner && r.partner.presence, r.serverTimeMs);
          renderSharedSummary(r);
        }
      })
      .catch(function () {});
  }

  function bindActivityListeners() {
    document.addEventListener('click', function (e) {
      const navBtn = e.target && e.target.closest ? e.target.closest('[data-nav]') : null;
      if (navBtn) {
        enqueueEvent('tab', navBtn.dataset.nav, 'Switched to ' + navBtn.dataset.nav);
        return;
      }
      const bmode = e.target && e.target.closest ? e.target.closest('[data-bmode]') : null;
      if (bmode) {
        const mode = bmode.dataset.bmode;
        const kind = mode === 'radar' ? 'pyq' : (mode === 'pdfs' || mode === 'practice' ? 'pdf' : 'tab');
        enqueueEvent(kind, 'B.Com', 'Opened B.Com ' + mode);
      }
    }, true);
  }

  // ==================== PHASE 4: SSC & B.COM PRACTICE PAPERS & SOLUTIONS ====================
  // Name-wise per subject, Phone + Google Drive add, Auto-Detect/Auto-Rename + Manual Rename, Abhishek-ONLY add!
  const SSC_SUBJECTS = [
    { id: 'Maths', label: '📐 Maths', name: 'Maths' },
    { id: 'English', label: '📖 English', name: 'English' },
    { id: 'GK', label: '🌍 GK', name: 'GK' },
    { id: 'Reasoning', label: '🧠 Reasoning', name: 'Reasoning' },
  ];

  const BCOM_SUBJECTS = [
    { id: 'corp', label: '📊 Corp. A/c', name: 'Corporate Accounting', units: ['Unit I', 'Unit II', 'Unit III', 'Unit IV-A', 'Unit IV-B'] },
    { id: 'tax', label: '🧾 Income Tax', name: 'Income Tax Law & Practice', units: ['Income Tax'] },
    { id: 'dig', label: '💻 Digital Flu.', name: 'Digital Fluency', units: [] },
    { id: 'env', label: '🌿 Env. Ed', name: 'Environmental Education', units: [] },
    { id: 'gs', label: '⚖️ Gender St.', name: 'Gender Studies (IDC 3)', units: [] },
    { id: 'mffi', label: '💰 Microfinance', name: 'Microfinance (IDC 3)', units: [] },
  ];

  let activeBcomSubjectId = 'corp';
  let activeSscPracticeSub = 'All';
  let activeSscPracticeKind = 'all'; // 'all' | 'paper' | 'solution'
  let activeBcomPracticeKind = 'all'; // 'all' | 'paper' | 'solution'
  let sscPracticeOpen = false;
  let bundledPracticePapers = [];
  let serverPracticePapers = [];

  function getSubjectName(track, subjectId) {
    const list = track === 'ssc' ? SSC_SUBJECTS : BCOM_SUBJECTS;
    const found = list.find(function (s) {
      return s.id.toLowerCase() === String(subjectId || '').toLowerCase() ||
             s.name.toLowerCase() === String(subjectId || '').toLowerCase();
    });
    return found ? found.name : String(subjectId || (track === 'ssc' ? 'Maths' : 'Corporate Accounting'));
  }

  function autoDetectPaperMeta(rawName, defaultTrack, fallbackSubject) {
    const cleaned = String(rawName || '')
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[_\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const low = cleaned.toLowerCase();

    // 1. Detect Track
    let track = defaultTrack === 'ssc' ? 'ssc' : 'bcom';
    if (/\b(ssc|chsl|cgl|mts|tier\s*[12]|reasoning|gk|general\s*knowledge)\b/i.test(low)) {
      track = 'ssc';
    } else if (/\b(b\.?com|nbu|corp|corporate|income\s*tax|digital\s*fluency|environmental|gender\s*stud|microfinance|idc)\b/i.test(low)) {
      track = 'bcom';
    }

    // 2. Detect Subject
    let subject = fallbackSubject || (track === 'ssc' ? 'Maths' : 'corp');
    if (track === 'ssc') {
      if (/\b(math|maths|quant|arith|algebra|trig|geom|mensur|number\s*system|percentage|ratio|profit)\b/i.test(low)) {
        subject = 'Maths';
      } else if (/\b(eng|english|vocab|grammar|idiom|synonym|antonym|comprehension|cloze)\b/i.test(low)) {
        subject = 'English';
      } else if (/\b(gk|gs|general\s*knowledge|history|polity|geography|science|static|current\s*affairs)\b/i.test(low)) {
        subject = 'GK';
      } else if (/\b(reason|reasoning|logic|puzzle|coding|syllog|series|analogy|mirror|dice)\b/i.test(low)) {
        subject = 'Reasoning';
      } else if (!SSC_SUBJECTS.some(function (s) { return s.id === subject; })) {
        subject = 'Maths';
      }
    } else {
      if (/\b(corp|corporate|acc|account|accounting|amalg|share|debenture|holding|liquidat)\b/i.test(low)) {
        subject = 'corp';
      } else if (/\b(tax|income\s*tax|gst|assessment|deduction|salary|house\s*property)\b/i.test(low)) {
        subject = 'tax';
      } else if (/\b(dig|digital|fluency|computer|cyber|excel|cloud|spreadsheet)\b/i.test(low)) {
        subject = 'dig';
      } else if (/\b(env|evs|environment|environmental|ecology|pollution|sustain)\b/i.test(low)) {
        subject = 'env';
      } else if (/\b(gender|women|feminis|patriarch)\b/i.test(low)) {
        subject = 'gs';
      } else if (/\b(micro|microfinance|mfi|shg|nabard|self\s*help)\b/i.test(low)) {
        subject = 'mffi';
      } else if (!BCOM_SUBJECTS.some(function (s) { return s.id === subject; })) {
        subject = 'corp';
      }
    }

    // 3. Detect Year (2015–2030)
    const yrMatch = cleaned.match(/\b(201[5-9]|202[0-9]|2030)\b/);
    const year = yrMatch ? yrMatch[1] : String(new Date().getFullYear());

    // 4. Detect Kind (Paper vs Solution)
    const isSol = /\b(sol|soln|solution|solutions|ans|answer|answers|key|solved)\b/i.test(low);
    const kind = isSol ? 'solution' : 'paper';

    // 5. Extract Basic Details (Set / Mock / Shift / Unit / Sem / Tier / PYQ / Part)
    const detailTokens = [];
    const patterns = [
      /\b(Set\s*[-#]?\s*\d+[A-Z]?)\b/i,
      /\b(Mock\s*[-#]?\s*\d+)\b/i,
      /\b(Shift\s*[-#]?\s*\d+)\b/i,
      /\b(Unit\s*[-#]?\s*(?:IV-[AB]|[IVX]+|\d+))\b/i,
      /\b(Sem(?:ester)?\s*[-#]?\s*\d+)\b/i,
      /\b(Tier\s*[-#]?\s*[12])\b/i,
      /\b(Part\s*[-#]?\s*\d+)\b/i,
      /\b(PYQ|Model\s*Paper|Full\s*Length|Chapterwise|Practice\s*Set)\b/i,
    ];
    patterns.forEach(function (re) {
      const m = cleaned.match(re);
      if (m && m[1]) {
        const val = m[1].replace(/\s+/g, ' ').trim();
        if (!detailTokens.some(function (t) { return t.toLowerCase() === val.toLowerCase(); })) {
          detailTokens.push(val);
        }
      }
    });
    const details = detailTokens.join(', ');

    const subjFull = getSubjectName(track, subject);
    const kindLabel = kind === 'solution' ? 'Practice Solution' : 'Practice Paper';
    const title = subjFull + ' - ' + year + ' - ' + kindLabel + (details ? (' (' + details + ')') : '');

    return {
      track: track,
      subject: subject,
      subjectName: subjFull,
      year: year,
      kind: kind,
      details: details,
      title: title,
    };
  }
  window.__sd2AutoDetectPaper = autoDetectPaperMeta;

  function loadLocalPractice() {
    try {
      const raw = localStorage.getItem(PRACTICE_LOCAL_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function saveLocalPractice(list) {
    try {
      localStorage.setItem(PRACTICE_LOCAL_KEY, JSON.stringify(list.slice(-150)));
    } catch (_) {}
  }

  function getAllPracticePapers() {
    const merged = [];
    const seen = new Set();
    const sources = [].concat(serverPracticePapers || [], loadLocalPractice() || [], bundledPracticePapers || []);
    sources.forEach(function (p) {
      if (!p || !p.title) return;
      const key = p.id || (String(p.track || 'bcom') + '|' + String(p.subject || '').toLowerCase() + '|' + String(p.title).toLowerCase());
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(p);
    });
    // Sort name-wise (A–Z)
    merged.sort(function (a, b) {
      return String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base', numeric: true });
    });
    return merged;
  }

  function isSolutionItem(item) {
    return item.kind === 'solution' || (!!item.solutionUrl && !item.paperUrl);
  }

  function renderPracticeCardHtml(item) {
    const track = item.track || 'bcom';
    const subjName = getSubjectName(track, item.subject);
    const isSol = item.kind === 'solution' || (!!item.solutionUrl && !item.paperUrl);
    const isPhone = item.source === 'phone';
    return (
      '<div class="sd2-prac-card">' +
      '  <div class="sd2-prac-meta">' +
      '    <span class="sd2-prac-tag">' + escapeHtml(subjName) + '</span>' +
      (item.year ? '<span class="sd2-prac-tag sd2-prac-tag-yr">' + escapeHtml(item.year) + '</span>' : '') +
      '    <span class="sd2-prac-tag ' + (isSol ? 'sd2-prac-tag-sol' : '') + '">' + (isSol ? '✓ Solution' : '📄 Paper') + '</span>' +
      (item.details ? '<span class="sd2-prac-tag">' + escapeHtml(item.details) + '</span>' : '') +
      (isPhone ? '<span class="sd2-prac-tag">📱 Phone</span>' : '<span class="sd2-prac-tag">☁️ Drive</span>') +
      '  </div>' +
      '  <div style="font-size:12.5px;font-weight:800;color:#fff;line-height:1.3;">' + escapeHtml(item.title) + '</div>' +
      '  <div class="sd2-prac-btns">' +
      (item.paperUrl ? '<a class="sd2-prac-btn sd2-prac-paper" href="' + escapeHtml(item.paperUrl) + '" target="_blank" rel="noopener" ' + (isPhone ? ('download="' + escapeHtml(item.title) + '.pdf"') : '') + '>📄 Open Paper</a>' : '') +
      (item.solutionUrl ? '<a class="sd2-prac-btn sd2-prac-sol" href="' + escapeHtml(item.solutionUrl) + '" target="_blank" rel="noopener" ' + (isPhone ? ('download="' + escapeHtml(item.title) + '.pdf"') : '') + '>✓ Open Solution</a>' : '') +
      '  </div>' +
      '</div>'
    );
  }

  // ---- Add Practice Paper / Solution Modal (Abhishek ONLY) ----
  let addModalState = {
    track: 'bcom',
    source: 'phone', // 'phone' | 'drive'
    manualTitleEdited: false,
    pickedFileUrl: '',
    pickedFileName: '',
  };

  function ensureAddPaperModal() {
    let mod = document.getElementById('sd2AddPaperModal');
    if (mod) return mod;
    mod = document.createElement('div');
    mod.id = 'sd2AddPaperModal';
    mod.className = 'sd2-modal-backdrop';
    mod.innerHTML =
      '<div class="sd2-modal-box">' +
      '  <div class="sd2-modal-head">' +
      '    <div>' +
      '      <div style="font-size:13.5px;font-weight:800;color:#fff;" id="sd2AddModalTitle">+ Add Practice Paper / Solution</div>' +
      '      <div style="font-size:10px;color:#6ee7b7;">Abhishek only • Auto-detects subject, year &amp; details (or rename manually)</div>' +
      '    </div>' +
      '    <button type="button" id="sd2AddCloseBtn" class="sd2-pbtn sd2-pbtn-close">✕</button>' +
      '  </div>' +
      '  <div class="sd2-act-tabs" style="grid-template-columns:1fr 1fr;margin-bottom:8px;">' +
      '    <button type="button" class="sd2-act-tab sd2-active" id="sd2SrcPhoneBtn">📱 From Phone</button>' +
      '    <button type="button" class="sd2-act-tab" id="sd2SrcDriveBtn">☁️ From Google Drive</button>' +
      '  </div>' +
      '  <div id="sd2SrcPhoneWrap">' +
      '    <label class="sd2-field-label">Pick PDF / File from Phone</label>' +
      '    <input type="file" id="sd2PhoneFileInput" class="sd2-input" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf" />' +
      '    <div id="sd2PhoneFileHint" style="font-size:10px;color:#94a3b8;margin-top:3px;">Auto-reads filename to detect Subject, Year &amp; Paper/Solution.</div>' +
      '  </div>' +
      '  <div id="sd2SrcDriveWrap" style="display:none;">' +
      '    <label class="sd2-field-label">Google Drive Share Link</label>' +
      '    <input type="url" id="sd2DriveUrlInput" class="sd2-input" placeholder="https://drive.google.com/file/d/..." />' +
      '    <label class="sd2-field-label">Original File Name / Description (for Auto-Detect)</label>' +
      '    <input type="text" id="sd2DriveNameInput" class="sd2-input" placeholder="e.g. SSC_Maths_2025_Set1_Solution.pdf" />' +
      '  </div>' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px;">' +
      '    <div>' +
      '      <label class="sd2-field-label">Exam / Track</label>' +
      '      <select id="sd2PaperTrack" class="sd2-select"><option value="ssc">SSC CHSL</option><option value="bcom">B.Com Sem 3</option></select>' +
      '    </div>' +
      '    <div>' +
      '      <label class="sd2-field-label">Subject</label>' +
      '      <select id="sd2PaperSubject" class="sd2-select"></select>' +
      '    </div>' +
      '  </div>' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '    <div>' +
      '      <label class="sd2-field-label">Type</label>' +
      '      <select id="sd2PaperKind" class="sd2-select"><option value="paper">📄 Practice Paper</option><option value="solution">✓ Practice Solution</option></select>' +
      '    </div>' +
      '    <div>' +
      '      <label class="sd2-field-label">Year</label>' +
      '      <input type="text" id="sd2PaperYear" class="sd2-input" placeholder="2025" maxlength="10" />' +
      '    </div>' +
      '  </div>' +
      '  <label class="sd2-field-label">Basic Details (Set / Shift / Unit / Mock)</label>' +
      '  <input type="text" id="sd2PaperDetails" class="sd2-input" placeholder="e.g. Set 1, Shift 2, Unit II" />' +
      '  <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px;">' +
      '    <label class="sd2-field-label" style="margin:0;">Final File Name (Auto-Renamed • Editable)</label>' +
      '    <button type="button" id="sd2AutoRenameBtn" style="background:none;border:0;color:#60a5fa;font-size:10.5px;font-weight:700;cursor:pointer;">↻ Auto-Name</button>' +
      '  </div>' +
      '  <input type="text" id="sd2PaperTitle" class="sd2-input" style="margin-top:4px;" placeholder="Subject - Year - Practice Paper (Details)" />' +
      '  <div id="sd2AddPaperErr" class="sd2-link-err"></div>' +
      '  <div style="display:flex;gap:8px;margin-top:12px;">' +
      '    <button type="button" id="sd2SavePaperBtn" class="sd2-add-btn" style="flex:1;padding:10px;">Save Paper / Solution</button>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(mod);

    mod.addEventListener('click', function (e) {
      if (e.target === mod) closeAddPaperModal();
      closeUniversalAddModal();
    });
    document.getElementById('sd2AddCloseBtn').addEventListener('click', closeAddPaperModal);

    const srcPhoneBtn = document.getElementById('sd2SrcPhoneBtn');
    const srcDriveBtn = document.getElementById('sd2SrcDriveBtn');
    const srcPhoneWrap = document.getElementById('sd2SrcPhoneWrap');
    const srcDriveWrap = document.getElementById('sd2SrcDriveWrap');

    function setSource(src) {
      addModalState.source = src;
      srcPhoneBtn.classList.toggle('sd2-active', src === 'phone');
      srcDriveBtn.classList.toggle('sd2-active', src === 'drive');
      srcPhoneWrap.style.display = src === 'phone' ? '' : 'none';
      srcDriveWrap.style.display = src === 'drive' ? '' : 'none';
    }
    srcPhoneBtn.addEventListener('click', function () { setSource('phone'); });
    srcDriveBtn.addEventListener('click', function () { setSource('drive'); });

    const trackSel = document.getElementById('sd2PaperTrack');
    const subjSel = document.getElementById('sd2PaperSubject');
    const kindSel = document.getElementById('sd2PaperKind');
    const yearInp = document.getElementById('sd2PaperYear');
    const detInp = document.getElementById('sd2PaperDetails');
    const titleInp = document.getElementById('sd2PaperTitle');
    const phoneInp = document.getElementById('sd2PhoneFileInput');
    const driveNameInp = document.getElementById('sd2DriveNameInput');

    function populateSubjects(track, selectedId) {
      const list = track === 'ssc' ? SSC_SUBJECTS : BCOM_SUBJECTS;
      subjSel.innerHTML = list.map(function (s) {
        return '<option value="' + escapeHtml(s.id) + '">' + escapeHtml(s.name) + '</option>';
      }).join('');
      if (selectedId && list.some(function (s) { return s.id === selectedId; })) {
        subjSel.value = selectedId;
      }
    }

    function rebuildAutoTitle(force) {
      if (addModalState.manualTitleEdited && !force) return;
      const subjName = getSubjectName(trackSel.value, subjSel.value);
      const yr = (yearInp.value || '').trim() || String(new Date().getFullYear());
      const kLbl = kindSel.value === 'solution' ? 'Practice Solution' : 'Practice Paper';
      const det = (detInp.value || '').trim();
      titleInp.value = subjName + ' - ' + yr + ' - ' + kLbl + (det ? (' (' + det + ')') : '');
    }

    function applyAutoDetect(rawName) {
      if (!rawName) return;
      const meta = autoDetectPaperMeta(rawName, trackSel.value, subjSel.value);
      trackSel.value = meta.track;
      populateSubjects(meta.track, meta.subject);
      kindSel.value = meta.kind;
      yearInp.value = meta.year;
      detInp.value = meta.details;
      addModalState.manualTitleEdited = false;
      titleInp.value = meta.title;
    }

    trackSel.addEventListener('change', function () {
      populateSubjects(trackSel.value);
      rebuildAutoTitle(false);
    });
    [subjSel, kindSel, yearInp, detInp].forEach(function (el) {
      el.addEventListener('input', function () { rebuildAutoTitle(false); });
      el.addEventListener('change', function () { rebuildAutoTitle(false); });
    });
    titleInp.addEventListener('input', function () {
      addModalState.manualTitleEdited = true;
    });
    document.getElementById('sd2AutoRenameBtn').addEventListener('click', function () {
      addModalState.manualTitleEdited = false;
      rebuildAutoTitle(true);
    });

    phoneInp.addEventListener('change', function () {
      const f = phoneInp.files && phoneInp.files[0];
      if (!f) return;
      addModalState.pickedFileName = f.name;
      applyAutoDetect(f.name);
      const hint = document.getElementById('sd2PhoneFileHint');
      addModalState.pickedFileUrl = '';
      stashFile(f).then(function (ref) {
        addModalState.pickedFileUrl = ref;
        if (hint) hint.textContent = '✓ "' + f.name + '" ready. It will sync to Riya after you save.';
      }).catch(function (e) { if (hint) hint.textContent = e.message; });
    });

    driveNameInp.addEventListener('input', function () {
      if ((driveNameInp.value || '').trim().length >= 4) {
        applyAutoDetect(driveNameInp.value.trim());
      }
    });

    document.getElementById('sd2SavePaperBtn').addEventListener('click', function () {
      if (!isAbhishek()) return;
      const errBox = document.getElementById('sd2AddPaperErr');
      const track = trackSel.value;
      const subject = subjSel.value;
      const kind = kindSel.value;
      const year = (yearInp.value || '').trim() || String(new Date().getFullYear());
      const details = (detInp.value || '').trim();
      const title = (titleInp.value || '').trim();

      let fileUrl = '';
      if (addModalState.source === 'phone') {
        fileUrl = addModalState.pickedFileUrl;
        if (!fileUrl) {
          if (errBox) errBox.textContent = 'Please select a file from your phone first.';
          return;
        }
      } else {
        fileUrl = (document.getElementById('sd2DriveUrlInput').value || '').trim();
        if (!/^https?:\/\//i.test(fileUrl)) {
          if (errBox) errBox.textContent = 'Please paste a valid Google Drive link (https://...).';
          return;
        }
      }
      if (!title) {
        if (errBox) errBox.textContent = 'Please enter a file name.';
        return;
      }
      if (errBox) errBox.textContent = '';

      const item = {
        id: 'pp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        track: track,
        subject: subject,
        year: year,
        kind: kind,
        details: details,
        title: title,
        source: addModalState.source,
        paperUrl: kind === 'paper' ? fileUrl : '',
        solutionUrl: kind === 'solution' ? fileUrl : '',
        addedBy: 'Abhishek',
        addedAtMs: Date.now(),
      };

      const local = loadLocalPractice();
      local.push(item);
      saveLocalPractice(local);

      queueUpload('/v2/practice', item);

      closeAddPaperModal();
      closeUniversalAddModal();
      renderPracticeCards();
      renderSscPracticeCards();
      enqueueEvent('pdf', track === 'ssc' ? 'SSC' : 'B.Com', 'Added ' + title);
    });

    mod._populateSubjects = populateSubjects;
    mod._setSource = setSource;
    mod._rebuildAutoTitle = rebuildAutoTitle;
    return mod;
  }

  function openAddPaperModal(track, subjectId, defaultKind) {
    if (!isAbhishek()) return;
    const mod = ensureAddPaperModal();
    addModalState.track = track === 'ssc' ? 'ssc' : 'bcom';
    addModalState.manualTitleEdited = false;
    addModalState.pickedFileUrl = '';
    addModalState.pickedFileName = '';

    document.getElementById('sd2AddPaperErr').textContent = '';
    document.getElementById('sd2PhoneFileInput').value = '';
    document.getElementById('sd2PhoneFileHint').textContent = 'Auto-reads filename to detect Subject, Year & Paper/Solution.';
    document.getElementById('sd2DriveUrlInput').value = '';
    document.getElementById('sd2DriveNameInput').value = '';
    document.getElementById('sd2PaperTrack').value = addModalState.track;
    mod._populateSubjects(addModalState.track, subjectId);
    document.getElementById('sd2PaperKind').value = defaultKind === 'solution' ? 'solution' : 'paper';
    document.getElementById('sd2PaperYear').value = String(new Date().getFullYear());
    document.getElementById('sd2PaperDetails').value = '';
    mod._setSource('phone');
    mod._rebuildAutoTitle(true);
    mod.classList.add('sd2-show');
  }

  function closeAddPaperModal() {
    const mod = document.getElementById('sd2AddPaperModal');
    if (mod) mod.classList.remove('sd2-show');
  }

  // ---- SSC Practice Papers & Solutions Bar (#sd2SscPracticeBar inside #view-ssc) ----
  function renderSscPracticeCards() {
    if (typeof renderLibrary === 'function') renderLibrary();
    const wrap = document.getElementById('sd2SscPracticeList');
    if (!wrap) return;
    const all = getAllPracticePapers().filter(function (p) { return p.track === 'ssc'; });
    const subItems = activeSscPracticeSub === 'All'
      ? all
      : all.filter(function (p) {
          return String(p.subject || '').toLowerCase() === activeSscPracticeSub.toLowerCase();
        });
    const paperCount = subItems.filter(function (p) { return !isSolutionItem(p); }).length;
    const solCount = subItems.filter(isSolutionItem).length;

    const kBar = document.getElementById('sd2SscKindBar');
    if (kBar) {
      const counts = { all: subItems.length, paper: paperCount, solution: solCount };
      kBar.querySelectorAll('[data-sd2-ssckind]').forEach(function (btn) {
        const k = btn.dataset.sd2Ssckind;
        btn.classList.toggle('sd2-active', k === activeSscPracticeKind);
        const lbl = k === 'paper' ? '📄 Papers' : (k === 'solution' ? '✓ Solutions' : 'All');
        btn.textContent = lbl + ' (' + (counts[k] || 0) + ')';
      });
    }

    const filtered = subItems.filter(function (p) {
      if (activeSscPracticeKind === 'paper') return !isSolutionItem(p);
      if (activeSscPracticeKind === 'solution') return isSolutionItem(p);
      return true;
    });

    if (filtered.length === 0) {
      const label = activeSscPracticeKind === 'paper' ? 'practice papers'
        : (activeSscPracticeKind === 'solution' ? 'practice solutions' : 'practice papers or solutions');
      wrap.innerHTML =
        '<div class="sd2-bcom-empty">No SSC ' + label + ' yet' +
        (activeSscPracticeSub !== 'All' ? (' for <strong>' + escapeHtml(activeSscPracticeSub) + '</strong>') : '') +
        '.' + (isAbhishek() ? ' Tap <strong>+ Paper</strong> or <strong>+ Solution</strong> above (Phone or Drive).' : ' Only Abhishek can add papers.') + '</div>';
      return;
    }
    wrap.innerHTML = filtered.map(renderPracticeCardHtml).join('');
  }

  function setupSscPracticeBar() {
    const viewSsc = document.getElementById('view-ssc');
    if (!viewSsc || document.getElementById('sd2SscPracticeBar')) return;

    const bar = document.createElement('div');
    bar.id = 'sd2SscPracticeBar';
    bar.innerHTML =
      '<div class="sd2-ssc-head-row" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;">' +
      '  <button type="button" id="sd2SscPracToggle" style="background:none;border:0;color:#fff;font-size:12px;font-weight:800;cursor:pointer;display:flex;align-items:center;gap:6px;padding:0;">' +
      '    <span>📝 SSC Practice Papers &amp; Solutions</span>' +
      '    <span id="sd2SscPracCaret" style="font-size:10px;color:#94a3b8;">▼</span>' +
      '  </button>' +
      (isAbhishek()
        ? '<div style="display:flex;gap:5px;flex-wrap:wrap;"><button type="button" id="sd2SscAddPaperBtn" class="sd2-add-btn">+ Paper</button><button type="button" id="sd2SscAddSolBtn" class="sd2-add-btn sd2-add-sol-btn">+ Solution</button></div>'
        : '<span style="font-size:9.5px;color:#94a3b8;font-weight:700;">🔒 Read-Only</span>') +
      '</div>' +
      '<div id="sd2SscPracBody" style="display:none;margin-top:8px;">' +
      '  <div class="sd2-sub-pills" style="margin-bottom:6px;">' +
      '    <button type="button" class="sd2-sub-pill sd2-active" data-sd2-sscsub="All">All</button>' +
      SSC_SUBJECTS.map(function (s) {
        return '<button type="button" class="sd2-sub-pill" data-sd2-sscsub="' + s.id + '">' + escapeHtml(s.label) + '</button>';
      }).join('') +
      '  </div>' +
      '  <div id="sd2SscKindBar" class="sd2-kind-pills" style="margin-bottom:8px;">' +
      '    <button type="button" class="sd2-kind-pill sd2-active" data-sd2-ssckind="all">All (0)</button>' +
      '    <button type="button" class="sd2-kind-pill" data-sd2-ssckind="paper">📄 Papers (0)</button>' +
      '    <button type="button" class="sd2-kind-pill" data-sd2-ssckind="solution">✓ Solutions (0)</button>' +
      '  </div>' +
      '  <div id="sd2SscFormulaList" class="space-y-2 mb-2"></div><div id="sd2SscPracticeList"></div>' +
      '</div>';

    viewSsc.insertBefore(bar, viewSsc.firstChild);

    document.getElementById('sd2SscPracToggle').addEventListener('click', function () {
      sscPracticeOpen = !sscPracticeOpen;
      const body = document.getElementById('sd2SscPracBody');
      const caret = document.getElementById('sd2SscPracCaret');
      if (body) body.style.display = sscPracticeOpen ? '' : 'none';
      if (caret) caret.textContent = sscPracticeOpen ? '▲' : '▼';
      if (sscPracticeOpen) renderSscPracticeCards();
    });

    const addBtn = document.getElementById('sd2SscAddPaperBtn');
    if (addBtn) {
      addBtn.addEventListener('click', function () {
        sscPracticeOpen = true;
        const body = document.getElementById('sd2SscPracBody');
        if (body) body.style.display = '';
        openAddPaperModal('ssc', activeSscPracticeSub === 'All' ? 'Maths' : activeSscPracticeSub, 'paper');
      });
    }
    const addSolBtn = document.getElementById('sd2SscAddSolBtn');
    if (addSolBtn) {
      addSolBtn.addEventListener('click', function () {
        sscPracticeOpen = true;
        const body = document.getElementById('sd2SscPracBody');
        if (body) body.style.display = '';
        openAddPaperModal('ssc', activeSscPracticeSub === 'All' ? 'Maths' : activeSscPracticeSub, 'solution');
      });
    }
    bar.querySelectorAll('[data-sd2-ssckind]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeSscPracticeKind = btn.dataset.sd2Ssckind;
        renderSscPracticeCards();
      });
    });

    bar.querySelectorAll('[data-sd2-sscsub]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeSscPracticeSub = btn.dataset.sd2Sscsub;
        bar.querySelectorAll('[data-sd2-sscsub]').forEach(function (x) {
          x.classList.toggle('sd2-active', x.dataset.sd2Sscsub === activeSscPracticeSub);
        });
        renderSscPracticeCards();
        renderAddedLecturesIntoDom();
      });
    });

    renderSscPracticeCards();
  }

  // ---- B.Com Subject-First Hub + Name-Wise Practice Papers & Solutions ----
  function applyBcomSubjectFilter() {
    const subj = BCOM_SUBJECTS.find(function (s) { return s.id === activeBcomSubjectId; }) || BCOM_SUBJECTS[0];

    const sylBtn = document.querySelector('#sdBcomSylPills [data-sdbcom-sub="' + subj.id + '"]');
    if (sylBtn) sylBtn.click();

    const grid = document.getElementById('bcomVideoGrid');
    const unitPillsWrap = document.getElementById('bcomUnitPills');
    if (unitPillsWrap) {
      unitPillsWrap.querySelectorAll('.bcom-unit-pill').forEach(function (p) {
        const u = p.dataset.unit;
        if (u === 'All') {
          p.style.display = subj.units.length > 1 ? '' : 'none';
        } else {
          p.style.display = subj.units.includes(u) ? '' : 'none';
        }
      });
    }

    if (grid) {
      let emptyNote = document.getElementById('sd2BcomLecEmpty');
      if (subj.units.length === 0) {
        Array.from(grid.children).forEach(function (ch) {
          if (ch.id !== 'sd2BcomLecEmpty') ch.style.display = 'none';
        });
        if (!emptyNote) {
          emptyNote = document.createElement('div');
          emptyNote.id = 'sd2BcomLecEmpty';
          emptyNote.className = 'sd2-bcom-empty';
          grid.appendChild(emptyNote);
        }
        emptyNote.style.display = '';
        emptyNote.innerHTML = 'No lectures added yet for <strong>' + escapeHtml(subj.name) + '</strong>.<br><span style="font-size:10px;color:#64748b;">Switch to Corp. A/c (26 lectures) or Income Tax (6 lectures) above.</span>';
      } else {
        if (emptyNote) emptyNote.style.display = 'none';
        Array.from(grid.children).forEach(function (ch) {
          if (ch.id === 'sd2BcomLecEmpty') return;
          const txt = ch.textContent || '';
          const match = subj.units.some(function (u) { return txt.indexOf(u) !== -1; });
          ch.style.display = match ? '' : 'none';
        });
      }
    }

    renderPracticeCards();
    renderAddedLecturesIntoDom();
  }

  function renderPracticeCards() {
    if (typeof renderLibrary === 'function') renderLibrary();
    const container = document.getElementById('sd2PracticeList');
    if (!container) return;
    const subj = BCOM_SUBJECTS.find(function (s) { return s.id === activeBcomSubjectId; }) || BCOM_SUBJECTS[0];
    const headTitle = document.getElementById('sd2BcomPracSubTitle');
    if (headTitle) headTitle.textContent = '📝 ' + subj.name + ' — Papers & Solutions';

    const subItems = getAllPracticePapers().filter(function (p) {
      if (p.track && p.track !== 'bcom') return false;
      if (!p.subject) return true;
      const ps = String(p.subject).toLowerCase();
      return ps === subj.id || ps.includes(subj.name.toLowerCase()) || ps.includes(subj.label.replace(/^[^\w]+/, '').toLowerCase());
    });

    const paperCount = subItems.filter(function (p) { return !isSolutionItem(p); }).length;
    const solCount = subItems.filter(isSolutionItem).length;
    const kBar = document.getElementById('sd2BcomKindBar');
    if (kBar) {
      const counts = { all: subItems.length, paper: paperCount, solution: solCount };
      kBar.querySelectorAll('[data-sd2-bcomkind]').forEach(function (btn) {
        const k = btn.dataset.sd2Bcomkind;
        btn.classList.toggle('sd2-active', k === activeBcomPracticeKind);
        const lbl = k === 'paper' ? '📄 Papers' : (k === 'solution' ? '✓ Solutions' : 'All');
        btn.textContent = lbl + ' (' + (counts[k] || 0) + ')';
      });
    }

    const filtered = subItems.filter(function (p) {
      if (activeBcomPracticeKind === 'paper') return !isSolutionItem(p);
      if (activeBcomPracticeKind === 'solution') return isSolutionItem(p);
      return true;
    });

    if (filtered.length === 0) {
      const label = activeBcomPracticeKind === 'paper' ? 'practice papers'
        : (activeBcomPracticeKind === 'solution' ? 'practice solutions' : 'practice papers or solutions');
      container.innerHTML =
        '<div class="sd2-prac-card">' +
        '  <div style="font-size:12px;font-weight:700;color:#fff;">No ' + label + ' added yet for ' + escapeHtml(subj.name) + '</div>' +
        '  <div style="font-size:11px;color:#94a3b8;margin-top:4px;">' +
        (isAbhishek()
          ? 'Tap <strong>+ Paper</strong> or <strong>+ Solution</strong> above to add from Phone or Google Drive for this subject.'
          : 'Papers &amp; solutions added by Abhishek appear here sorted name-wise (read-only for Riya).') +
        '  </div>' +
        '</div>';
      return;
    }

    container.innerHTML = filtered.map(renderPracticeCardHtml).join('');
  }

  function setupBcomPhase4() {
    const viewBcom = document.getElementById('view-bcom');
    if (!viewBcom) return;

    if (!document.getElementById('sd2BcomSubjectBar')) {
      const subBar = document.createElement('div');
      subBar.id = 'sd2BcomSubjectBar';
      subBar.innerHTML =
        '<div style="font-size:10.5px;font-weight:800;color:#94a3b8;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.04em;">Select B.Com Subject (1. Syllabus → 2. Lectures → 3. PYQs → 4. Practice)</div>' +
        '<div class="sd2-sub-pills">' +
        BCOM_SUBJECTS.map(function (s) {
          return '<button type="button" class="sd2-sub-pill ' + (s.id === activeBcomSubjectId ? 'sd2-active' : '') + '" data-sd2-bsub="' + s.id + '">' + escapeHtml(s.label) + '</button>';
        }).join('') +
        '</div>';
      viewBcom.insertBefore(subBar, viewBcom.firstChild);

      subBar.addEventListener('click', function (e) {
        const b = e.target && e.target.closest ? e.target.closest('[data-sd2-bsub]') : null;
        if (!b) return;
        activeBcomSubjectId = b.dataset.sd2Bsub;
        subBar.querySelectorAll('.sd2-sub-pill').forEach(function (x) {
          x.classList.toggle('sd2-active', x.dataset.sd2Bsub === activeBcomSubjectId);
        });
        applyBcomSubjectFilter();
      });
    }

    const btnBar = viewBcom.querySelector('.bcom-mode-btn')?.parentElement;
    if (btnBar && !document.getElementById('sd2PracticeModeBtn')) {
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.id = 'sd2PracticeModeBtn';
      pBtn.dataset.bmode = 'practice';
      pBtn.className = 'bcom-mode-btn rbx-btn rbx-btn-slate px-3.5 py-2 text-xs shrink-0';
      pBtn.textContent = '📝 Practice Papers';
      btnBar.appendChild(pBtn);

      const desiredOrder = ['syllabus', 'videos', 'radar', 'practice', 'pdfs', 'routine'];
      desiredOrder.forEach(function (mode) {
        const b = btnBar.querySelector('[data-bmode="' + mode + '"]');
        if (b) btnBar.appendChild(b);
      });

      const panel = document.createElement('div');
      panel.id = 'bcom-panel-practice';
      panel.className = 'hidden space-y-3';
      panel.innerHTML =
        '<div class="rbx-card p-3 space-y-2">' +
        '  <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;">' +
        '    <div>' +
        '      <div id="sd2BcomPracSubTitle" class="text-xs font-bold text-white">📝 Practice Papers &amp; Solutions</div>' +
        '      <div class="text-[11px] text-slate-400">' + (isAbhishek() ? 'Subject-wise • Phone or Drive • Auto-renames' : 'Read-only (Only Abhishek can add)') + '</div>' +
        '    </div>' +
        (isAbhishek()
          ? '<div style="display:flex;gap:5px;flex-wrap:wrap;"><button type="button" id="sd2BcomAddPaperBtn" class="sd2-add-btn">+ Paper</button><button type="button" id="sd2BcomAddSolBtn" class="sd2-add-btn sd2-add-sol-btn">+ Solution</button></div>'
          : '') +
        '  </div>' +
        '  <div id="sd2BcomKindBar" class="sd2-kind-pills">' +
        '    <button type="button" class="sd2-kind-pill sd2-active" data-sd2-bcomkind="all">All (0)</button>' +
        '    <button type="button" class="sd2-kind-pill" data-sd2-bcomkind="paper">📄 Papers (0)</button>' +
        '    <button type="button" class="sd2-kind-pill" data-sd2-bcomkind="solution">✓ Solutions (0)</button>' +
        '  </div>' +
        '</div>' +
        '<div id="sd2PracticeList"></div>';
      viewBcom.appendChild(panel);

      const bcomAddBtn = document.getElementById('sd2BcomAddPaperBtn');
      if (bcomAddBtn) {
        bcomAddBtn.addEventListener('click', function () {
          openAddPaperModal('bcom', activeBcomSubjectId, 'paper');
        });
      }
      const bcomAddSolBtn = document.getElementById('sd2BcomAddSolBtn');
      if (bcomAddSolBtn) {
        bcomAddSolBtn.addEventListener('click', function () {
          openAddPaperModal('bcom', activeBcomSubjectId, 'solution');
        });
      }
      panel.querySelectorAll('[data-sd2-bcomkind]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeBcomPracticeKind = btn.dataset.sd2Bcomkind;
          renderPracticeCards();
        });
      });

      btnBar.addEventListener('click', function (e) {
        const btn = e.target && e.target.closest ? e.target.closest('.bcom-mode-btn') : null;
        if (!btn) return;
        const mode = btn.dataset.bmode;
        if (mode === 'practice') {
          ['bcom-panel-videos', 'bcom-panel-syllabus', 'bcom-panel-routine', 'bcom-panel-radar', 'bcom-panel-pdfs'].forEach(function (pid) {
            const el = document.getElementById(pid);
            if (el) el.classList.add('hidden');
          });
          panel.classList.remove('hidden');
          btnBar.querySelectorAll('.bcom-mode-btn').forEach(function (b) {
            b.classList.remove('rbx-btn-blue');
            b.classList.add('rbx-btn-slate');
          });
          pBtn.classList.remove('rbx-btn-slate');
          pBtn.classList.add('rbx-btn-blue');
          renderPracticeCards();
        } else {
          panel.classList.add('hidden');
          pBtn.classList.remove('rbx-btn-blue');
          pBtn.classList.add('rbx-btn-slate');
          setTimeout(applyBcomSubjectFilter, 30);
        }
      });

      const grid = document.getElementById('bcomVideoGrid');
      if (grid && typeof MutationObserver === 'function') {
        const gmo = new MutationObserver(function () {
          setTimeout(applyBcomSubjectFilter, 20);
        });
        gmo.observe(grid, { childList: true });
      }

      loadPracticeData();
    }

    const sylPanel = document.getElementById('bcom-panel-syllabus');
    if (sylPanel && !document.getElementById('sd2SylOfficialNotice')) {
      const notice = document.createElement('div');
      notice.id = 'sd2SylOfficialNotice';
      notice.className = 'sd2-syl-notice';
      notice.textContent = 'Official NBU Syllabus PDFs (6 subjects): ready to populate unit-by-unit as soon as you provide the 6 official PDFs (no invented syllabus text).';
      sylPanel.insertBefore(notice, sylPanel.firstChild);
    }

    setTimeout(applyBcomSubjectFilter, 120);
  }

  function loadPracticeData() {
    fetch('./practice.json')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        bundledPracticePapers = (data && Array.isArray(data.papers)) ? data.papers : [];
        renderPracticeCards();
        renderSscPracticeCards();
      })
      .catch(function () {
        bundledPracticePapers = [];
        renderPracticeCards();
        renderSscPracticeCards();
      });

    if (navigator.onLine) {
      apiFetch('/v2/practice', 'GET')
        .then(function (r) {
          if (r && r.ok && Array.isArray(r.papers)) {
            serverPracticePapers = r.papers;
            renderPracticeCards();
            renderSscPracticeCards();
          }
        })
        .catch(function () {});
    }
  }


  // ---- Automatic Lock-Screen Role Sync (zero in-app switcher!) ----
  let lastKnownUser = detectUser();

  function refreshRoleGatedUi() {
    const curUser = detectUser();
    const isAbhi = curUser === 'abhishek';
    if (!isAbhi) closeAddPaperModal();
      closeUniversalAddModal();

    // Update SSC Practice bar header button dynamically
    const sscBar = document.getElementById('sd2SscPracticeBar');
    if (sscBar) {
      const topRow = sscBar.firstElementChild;
      if (topRow) {
        const oldAdd = document.getElementById('sd2SscAddPaperBtn');
        const oldRo = sscBar.querySelector('.sd2-ssc-ro-badge');
        if (isAbhi) {
          if (oldRo) oldRo.remove();
          if (!oldAdd) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'sd2SscAddPaperBtn';
            btn.className = 'sd2-add-btn';
            btn.textContent = '+ Add Paper';
            btn.addEventListener('click', function () {
              sscPracticeOpen = true;
              const body = document.getElementById('sd2SscPracBody');
              if (body) body.style.display = '';
              openAddPaperModal('ssc', activeSscPracticeSub === 'All' ? 'Maths' : activeSscPracticeSub);
            });
            topRow.appendChild(btn);
          }
        } else {
          if (oldAdd) oldAdd.remove();
          if (!oldRo) {
            const sp = document.createElement('span');
            sp.className = 'sd2-ssc-ro-badge';
            sp.style.cssText = 'font-size:9.5px;color:#94a3b8;font-weight:700;';
            sp.textContent = '🔒 Read-Only';
            topRow.appendChild(sp);
          }
        }
      }
    }

    // Update B.Com Practice panel header button dynamically
    const bcomPanel = document.getElementById('bcom-panel-practice');
    if (bcomPanel) {
      const headCard = bcomPanel.firstElementChild;
      if (headCard) {
        const subDesc = headCard.querySelector('.text-slate-400');
        if (subDesc) {
          subDesc.textContent = isAbhi
            ? 'Add from Phone or Drive • Auto-renames subject & year'
            : 'Read-only (Only Abhishek can add)';
        }
        const oldBAdd = document.getElementById('sd2BcomAddPaperBtn');
        if (isAbhi && !oldBAdd) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.id = 'sd2BcomAddPaperBtn';
          btn.className = 'sd2-add-btn';
          btn.textContent = '+ Add';
          btn.addEventListener('click', function () {
            openAddPaperModal('bcom', activeBcomSubjectId);
          });
          headCard.appendChild(btn);
        } else if (!isAbhi && oldBAdd) {
          oldBAdd.remove();
        }
      }
    }

    syncUniversalAddButtons();
    renderAllAddedContent();
    renderSharedSummary(lastServerSummary);
    if (curUser !== lastKnownUser) {
      lastKnownUser = curUser;
      sendPresenceHeartbeat();
      fetchSharedSummary();
    }
  }


  // ---- First-Time Profile Lock + Automatic Dialer-Unlock Calling & Tracking Sync ----
  function applyPermanentProfileLock() {
    const lockedP = getLockedProfile();
    if (!lockedP) return;

    // Enforce locked activePlayer in localStorage
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const st = JSON.parse(raw);
        if (st && st.activePlayer !== lockedP) {
          st.activePlayer = lockedP;
          localStorage.setItem(STORE_KEY, JSON.stringify(st));
        }
      }
    } catch (_) {}

    const grid = document.getElementById('loginPlayersGrid');
    const abhiBtn = document.getElementById('pickAbhishekBtn');
    const riyaBtn = document.getElementById('pickRiyaBtn');
    if (!abhiBtn || !riyaBtn) return;

    const keepBtn = lockedP === 'abhishek' ? abhiBtn : riyaBtn;
    const hideBtn = lockedP === 'abhishek' ? riyaBtn : abhiBtn;

    // Pre-select the locked profile once, hide the other profile, and lock switching permanently
    if (!keepBtn.dataset.sd2Preselected) {
      keepBtn.dataset.sd2Preselected = '1';
      try { keepBtn.click(); } catch (_) {}
    }
    hideBtn.style.display = 'none';
    hideBtn.disabled = true;
    keepBtn.style.pointerEvents = 'none';
    if (grid) {
      grid.style.gridTemplateColumns = '1fr';
      grid.style.maxWidth = '175px';
      grid.style.margin = '0 auto';
    }
    if (!keepBtn.querySelector('.sd2-prof-locked-tag')) {
      const tag = document.createElement('span');
      tag.className = 'sd2-prof-locked-tag';
      tag.style.cssText = 'font-size:9.5px;font-weight:800;color:#6ee7b7;background:rgba(16,185,129,0.16);border:1px solid rgba(16,185,129,0.35);padding:2px 8px;border-radius:999px;margin-top:2px;';
      tag.textContent = '🔒 Locked Profile';
      keepBtn.appendChild(tag);
    }
  }

  let autoLinkRan = false;
  function autoLinkOnDialerUnlock() {
    // 1. Permanently lock the chosen profile on first successful dialer unlock
    const cur = (function () {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) {
          const st = JSON.parse(raw);
          if (st && (st.activePlayer === 'abhishek' || st.activePlayer === 'riya')) return st.activePlayer;
        }
      } catch (_) {}
      return detectUser();
    })();

    if (!getLockedProfile() && (cur === 'abhishek' || cur === 'riya')) {
      try { localStorage.setItem(LOCKED_PROFILE_KEY, cur); } catch (_) {}
    }
    applyPermanentProfileLock();

    if (autoLinkRan) return;
    autoLinkRan = true;

    const me = detectUser();
    const partner = me === 'abhishek' ? 'riya' : 'abhishek';

    // 2. Automatically link BOTH Calling + Tracking locally & on Worker (zero second password!)
    try {
      localStorage.setItem(LINK_STORE_KEY, '1');
      const rawSt = localStorage.getItem(STORE_KEY);
      if (rawSt) {
        const st = JSON.parse(rawSt);
        if (st && !st.coupleLinked) {
          st.coupleLinked = true;
          localStorage.setItem(STORE_KEY, JSON.stringify(st));
        }
      }
      try {
        if (typeof state !== 'undefined' && state) {
          state.coupleLinked = true;
        }
      } catch (_) {}
      const callPlugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.StudyDuoCall;
      if (callPlugin) {
        if (typeof callPlugin.setProfile === 'function') {
          callPlugin.setProfile({ user: me, partner: partner, linked: true }).catch(function () {});
        } else if (typeof callPlugin.syncUser === 'function') {
          callPlugin.syncUser({ user: me }).catch(function () {});
        }
      }
    } catch (_) {}

    apiFetch('/partner/link', 'POST', { auto: true }).then(function (r) {
      if (r && r.ok && lastServerSummary) {
        lastServerSummary.link = r.link || { linked: true, locked: !!r.locked };
        renderSharedSummary(lastServerSummary);
      }
    }).catch(function () {});

    sendPresenceHeartbeat();
    fetchSharedSummary();
  }


  function suppressSyncModalForever() {
    try {
      if (typeof state !== 'undefined' && state) state.coupleLinked = true;
    } catch (_) {}
    const sm = document.getElementById('syncModal');
    if (sm) {
      sm.classList.add('hidden');
      if (!sm.dataset.sd2Suppressed) {
        sm.dataset.sd2Suppressed = '1';
        const mo = new MutationObserver(function () {
          if (!sm.classList.contains('hidden')) sm.classList.add('hidden');
        });
        mo.observe(sm, { attributes: true, attributeFilter: ['class', 'style'] });
      }
    }
    const openBtn = document.getElementById('openSyncModalBtn');
    if (openBtn) openBtn.style.display = 'none';
    if (!document.documentElement.dataset.sd2CallGuard) {
      document.documentElement.dataset.sd2CallGuard = '1';
      document.addEventListener('click', function (e) {
        const syncTrig = e.target && e.target.closest && e.target.closest('#openSyncModalBtn');
        if (syncTrig) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          return;
        }
        const callTrig = e.target && e.target.closest && e.target.closest('#headerCallPartnerBtn, #lobbyCallPartnerBtn, #sd2LobbyCallBtn');
        if (callTrig) {
          try { if (typeof state !== 'undefined' && state) state.coupleLinked = true; } catch (_) {}
          autoLinkOnDialerUnlock();
        }
      }, true);
    }
  }

  function observeLoginUnlock() {
    if (typeof MutationObserver !== 'function') return;
    const targets = [document.body, document.getElementById('loginScreen'), document.getElementById('appShell')].filter(Boolean);
    const mo = new MutationObserver(function () {
      const cur = detectUser();
      if (cur !== lastKnownUser) {
        refreshRoleGatedUi();
      } else {
        // Also refresh when loginScreen hides after unlock
        const ls = document.getElementById('loginScreen');
        if (ls && ls.classList.contains('hidden')) {
          autoLinkOnDialerUnlock();
          indexCatalogVideos();
          refreshRoleGatedUi();
        } else {
          applyPermanentProfileLock();
        }
      }
    });
    targets.forEach(function (t) {
      mo.observe(t, { attributes: true, attributeFilter: ['class'] });
    });
  }


  // ==================== ABHISHEK-ONLY UNIVERSAL CONTENT MANAGER (NATIVE EMBEDDED LOOK) ====================
  // Lets Abhishek (automatically unlocked from Lock Screen) add Lectures (SSC + B.Com) or Files
  // (Syllabus / PYQs / Practice Papers & Solutions / Notes) to any specific area, ordered by
  // Unit -> Subject -> Syllabus Sequence # -> Name, styled 100% identically to original app cards.
  const CONTENT_LOCAL_KEY = 'sd2_content_local_v1';
  let serverContentItems = [];
  let injectingNative = false;

  const UNIT_ORDER_MAP = {
    'unit i': 1, 'unit 1': 1,
    'unit ii': 2, 'unit 2': 2,
    'unit iii': 3, 'unit 3': 3,
    'unit iv': 4, 'unit 4': 4, 'unit iv-a': 4, 'unit iv-b': 5,
    'unit v': 6, 'unit 5': 6,
    'income tax': 1,
  };

  function unitRank(u) {
    const k = String(u || '').trim().toLowerCase();
    if (UNIT_ORDER_MAP[k] !== undefined) return UNIT_ORDER_MAP[k];
    const m = k.match(/(\d+)/);
    return m ? Number(m[1]) : 99;
  }

  function loadLocalContent() {
    try {
      const raw = localStorage.getItem(CONTENT_LOCAL_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function saveLocalContent(list) {
    try {
      localStorage.setItem(CONTENT_LOCAL_KEY, JSON.stringify(list.slice(-300)));
    } catch (_) {}
  }

  function getAllAddedContent() {
    const merged = [];
    const seen = new Set();
    [].concat(serverContentItems || [], loadLocalContent() || []).forEach(function (it) {
      if (!it || !it.title) return;
      const key = it.id || (it.area + '|' + it.track + '|' + it.subject + '|' + it.title.toLowerCase());
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(it);
    });
    // Strict sequence order: Unit -> Syllabus Sequence # -> Title (A-Z)
    merged.sort(function (a, b) {
      const ua = unitRank(a.unit), ub = unitRank(b.unit);
      if (ua !== ub) return ua - ub;
      const sa = Number(a.seq) || 9999, sb = Number(b.seq) || 9999;
      if (sa !== sb) return sa - sb;
      return String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base', numeric: true });
    });
    return merged;
  }

  function loadServerContent() {
    if (!navigator.onLine) return;
    apiFetch('/v2/content', 'GET')
      .then(function (r) {
        if (r && r.ok && Array.isArray(r.items)) {
          serverContentItems = r.items;
          renderAllAddedContent();
        }
      })
      .catch(function () {});
  }

  function buildNativeSscLectureCard(item) {
    const colorMap = {
      Maths: 'bg-blue-500/20 text-blue-300 border-blue-400/30',
      English: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
      GK: 'bg-amber-500/20 text-amber-300 border-amber-400/30',
      Reasoning: 'bg-purple-500/20 text-purple-300 border-purple-400/30',
    };
    const sub = item.subject || 'Maths';
    const div = document.createElement('div');
    div.className = 'rbx-card p-3 flex items-center gap-3';
    div.dataset.sd2Native = '1';
    div.dataset.sd2Subj = sub;
    div.dataset.sd2Seq = String(item.seq || 9999);
    div.innerHTML =
      '<button type="button" class="w-10 h-10 rounded-2xl shrink-0 flex items-center justify-center font-bold text-base transition bg-white/10 text-slate-300 hover:bg-white/20">○</button>' +
      '<div class="flex-1 min-w-0">' +
      '  <div class="flex items-center gap-1.5 mb-0.5">' +
      '    <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-lg border ' + (colorMap[sub] || 'bg-white/10 text-white') + '">' + escapeHtml(sub) + '</span>' +
      (item.unit ? '<span class="text-[10px] font-bold text-purple-300">' + escapeHtml(item.unit) + '</span>' : '') +
      '    <span class="text-[10px] font-semibold text-slate-400 truncate">' + escapeHtml(item.channel || 'Lecture') + '</span>' +
      '  </div>' +
      '  <div class="font-game text-sm font-bold truncate text-white">' + escapeHtml(item.title) + '</div>' +
      '</div>' +
      '<div class="flex items-center gap-1.5 shrink-0">' +
      '  <a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer" class="rbx-btn rbx-btn-blue w-9 h-9 text-xs shrink-0 flex items-center justify-center" title="' + escapeHtml(item.title) + '">▶</a>' +
      '</div>';
    return div;
  }

  function buildNativeBcomLectureCard(item) {
    const unitLbl = item.unit || (item.subject === 'tax' ? 'Income Tax' : 'Unit I');
    const div = document.createElement('div');
    div.className = 'rbx-card p-3 flex items-center gap-3';
    div.dataset.sd2Native = '1';
    div.dataset.sd2Bsub = item.subject || 'corp';
    div.dataset.sd2Unit = unitLbl;
    div.dataset.sd2Seq = String(item.seq || 9999);
    div.innerHTML =
      '<button type="button" class="w-10 h-10 rounded-2xl shrink-0 flex items-center justify-center font-bold text-base transition bg-white/10 text-slate-300 hover:bg-white/20">○</button>' +
      '<div class="flex-1 min-w-0">' +
      '  <div class="flex items-center gap-1.5 mb-0.5">' +
      '    <span class="text-[10px] font-bold text-purple-300">' + escapeHtml(unitLbl) + '</span>' +
      '    <span class="text-[10px] text-slate-400 truncate">' + escapeHtml(item.channel || getSubjectName('bcom', item.subject)) + '</span>' +
      '  </div>' +
      '  <div class="font-game text-xs sm:text-sm font-bold truncate text-white">' + escapeHtml(item.title) + '</div>' +
      '</div>' +
      '<a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer" class="rbx-btn rbx-btn-blue w-9 h-9 text-xs shrink-0 flex items-center justify-center" title="' + escapeHtml(item.title) + '">▶</a>';
    return div;
  }

  function buildNativeFileCard(item) {
    const href = item.paperUrl || item.solutionUrl || item.url || '#';
    const isPhone = item.source === 'phone';
    const subjName = getSubjectName(item.track || 'bcom', item.subject);
    const meta = [subjName, item.unit, item.year, item.details].filter(Boolean).join(' • ');
    const div = document.createElement('div');
    div.className = 'rbx-card p-3 flex items-center gap-3';
    div.dataset.sd2Native = '1';
    div.innerHTML =
      '<div class="w-10 h-10 rounded-2xl shrink-0 flex items-center justify-center font-bold text-base bg-blue-500/20 text-blue-300 border border-blue-400/30">📄</div>' +
      '<div class="flex-1 min-w-0">' +
      '  <div class="text-[10px] font-bold text-purple-300 truncate">' + escapeHtml(meta || subjName) + '</div>' +
      '  <div class="font-game text-xs sm:text-sm font-bold truncate text-white">' + escapeHtml(item.title) + '</div>' +
      '</div>' +
      '<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer" ' + (isPhone ? ('download="' + escapeHtml(item.title) + '.pdf"') : '') + ' class="rbx-btn rbx-btn-blue px-3 py-2 text-xs shrink-0">Open</a>';
    return div;
  }

  function renderAddedLecturesIntoDom() {
    if (injectingNative) return;
    injectingNative = true;
    try {
      const all = getAllAddedContent();

      // 1. SSC Lectures -> #sscList (exact native card look, ordered by sequence)
      const sscList = document.getElementById('sscList');
      if (sscList) {
        sscList.querySelectorAll('[data-sd2-native="1"]').forEach(function (n) { n.remove(); });
        const activeSubPill = document.querySelector('.ssc-subj-pill.rbx-btn-blue, .ssc-subj-pill.active');
        const activeSub = activeSubPill ? (activeSubPill.dataset.subj || 'All') : 'All';
        const sscLecs = all.filter(function (it) {
          if (it.area !== 'lecture' || it.track !== 'ssc') return false;
          if (activeSub !== 'All' && it.subject !== activeSub) return false;
          return true;
        });
        sscLecs.forEach(function (it) {
          const card = buildNativeSscLectureCard(it);
          const seq = Number(it.seq) || 9999;
          const existing = Array.from(sscList.children);
          if (seq > 0 && seq <= existing.length) {
            sscList.insertBefore(card, existing[seq - 1]);
          } else {
            sscList.appendChild(card);
          }
        });
      }

      // 2. B.Com Lectures -> #bcomVideoGrid (exact native card look, filtered by subject & ordered by Unit -> Seq)
      const bcomGrid = document.getElementById('bcomVideoGrid');
      if (bcomGrid) {
        bcomGrid.querySelectorAll('[data-sd2-native="1"]').forEach(function (n) { n.remove(); });
        const bcomLecs = all.filter(function (it) {
          return it.area === 'lecture' && it.track === 'bcom' && it.subject === activeBcomSubjectId;
        });
        const emptyNote = document.getElementById('sd2BcomLecEmpty');
        if (bcomLecs.length > 0 && emptyNote) {
          emptyNote.style.display = 'none';
        }
        bcomLecs.forEach(function (it) {
          const card = buildNativeBcomLectureCard(it);
          const seq = Number(it.seq) || 9999;
          const visible = Array.from(bcomGrid.children).filter(function (ch) {
            return ch.id !== 'sd2BcomLecEmpty' && ch.style.display !== 'none';
          });
          if (seq > 0 && seq <= visible.length) {
            bcomGrid.insertBefore(card, visible[seq - 1]);
          } else {
            bcomGrid.appendChild(card);
          }
        });
      }

      // 3. Area-Specific Files (Syllabus / PYQs / Notes) rendered natively inside their exact panels
      [
        { area: 'syllabus', panelId: 'bcom-panel-syllabus', track: 'bcom' },
        { area: 'pyq', panelId: 'pyqRadarList', track: 'bcom' },
        { area: 'notes', panelId: 'bcom-panel-pdfs', track: 'bcom' },
        { area: 'formula', panelId: 'bcom-panel-pdfs', track: 'bcom' },
        { area: 'formula', panelId: 'sd2SscFormulaList', track: 'ssc' },
        { area: 'syllabus', panelId: 'sd2SscFormulaList', track: 'ssc' },
        { area: 'pyq', panelId: 'sd2SscFormulaList', track: 'ssc' },
        { area: 'notes', panelId: 'sd2SscFormulaList', track: 'ssc' },
      ].forEach(function (cfg) {
        const panel = document.getElementById(cfg.panelId);
        if (!panel) return;
        const tag = cfg.track + '-' + cfg.area;
        panel.querySelectorAll('[data-sd2-area="' + tag + '"]').forEach(function (n) { n.remove(); });
        const matches = all.filter(function (it) {
          const wanted = cfg.track === 'ssc' ? activeSscPracticeSub : activeBcomSubjectId;
          return it.area === cfg.area && it.track === cfg.track &&
            (!it.subject || wanted === 'All' || it.subject === wanted);
        });
        matches.forEach(function (it) {
          const card = buildNativeFileCard(it);
          card.dataset.sd2Area = tag;
          panel.appendChild(card);
        });
      });

      refreshWatchBadges();
    } finally {
      injectingNative = false;
    }
  }

  function renderAllAddedContent() {
    renderAddedLecturesIntoDom();
    renderPracticeCards();
    renderSscPracticeCards();
    if (typeof renderLibrary === 'function') renderLibrary();
  }

  // ---- Abhishek-Only Universal Add Modal (Lecture OR File to any specific area) ----
  let uniState = {
    area: 'lecture',
    track: 'ssc',
    source: 'phone',
    pickedFileUrl: '',
    manualTitleEdited: false,
  };

  function ensureUniversalAddModal() {
    let mod = document.getElementById('sd2UniAddModal');
    if (mod) return mod;
    mod = document.createElement('div');
    mod.id = 'sd2UniAddModal';
    mod.className = 'sd2-modal-backdrop';
    mod.innerHTML =
      '<div class="sd2-modal-box">' +
      '  <div class="sd2-modal-head">' +
      '    <div>' +
      '      <div style="font-size:13.5px;font-weight:800;color:#fff;">+ Add to StudyDuo</div>' +
      '      <div style="font-size:10px;color:#6ee7b7;">Abhishek only • Added natively in Unit &amp; Syllabus sequence order</div>' +
      '    </div>' +
      '    <button type="button" id="sd2UniCloseBtn" class="sd2-pbtn sd2-pbtn-close">✕</button>' +
      '  </div>' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '    <div>' +
      '      <label class="sd2-field-label">Target Area</label>' +
      '      <select id="sd2UniArea" class="sd2-select">' +
      '        <option value="lecture">🎬 Lecture (YouTube)</option>' +
      '        <option value="practice">📝 Practice Paper / Solution</option>' +
      '        <option value="syllabus">📖 Syllabus File</option>' +
      '        <option value="pyq">🎯 PYQ / Exam Paper</option>' +
      '        <option value="notes">📚 Notes / PDF</option>' +
      '        <option value="formula">📐 Formula Sheet / File</option>' +
      '      </select>' +
      '    </div>' +
      '    <div>' +
      '      <label class="sd2-field-label">Exam / Track</label>' +
      '      <select id="sd2UniTrack" class="sd2-select">' +
      '        <option value="ssc">SSC CHSL</option>' +
      '        <option value="bcom">B.Com Sem 3</option>' +
      '      </select>' +
      '    </div>' +
      '  </div>' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '    <div>' +
      '      <label class="sd2-field-label">Subject</label>' +
      '      <select id="sd2UniSubject" class="sd2-select"></select>' +
      '    </div>' +
      '    <div>' +
      '      <label class="sd2-field-label">Unit / Topic</label>' +
      '      <input type="text" id="sd2UniUnit" class="sd2-input" placeholder="e.g. Unit I / Algebra" />' +
      '    </div>' +
      '  </div>' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '    <div>' +
      '      <label class="sd2-field-label">Sequence # (Syllabus Order)</label>' +
      '      <input type="number" id="sd2UniSeq" class="sd2-input" min="1" max="999" placeholder="e.g. 1" />' +
      '    </div>' +
      '    <div id="sd2UniYearWrap">' +
      '      <label class="sd2-field-label">Year / Channel</label>' +
      '      <input type="text" id="sd2UniMeta" class="sd2-input" placeholder="e.g. 2025 or Channel Name" />' +
      '    </div>' +
      '  </div>' +
      '  <div id="sd2UniLecWrap">' +
      '    <label class="sd2-field-label">YouTube Lecture URL</label>' +
      '    <input type="url" id="sd2UniYtUrl" class="sd2-input" placeholder="https://youtu.be/... or youtube.com/watch?v=..." />' +
      '  </div>' +
      '  <div id="sd2UniFileWrap" style="display:none;">' +
      '    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px;">' +
      '      <button type="button" class="sd2-act-tab sd2-active" id="sd2UniSrcPhone">📱 From Phone</button>' +
      '      <button type="button" class="sd2-act-tab" id="sd2UniSrcDrive">☁️ Google Drive Link</button>' +
      '    </div>' +
      '    <div id="sd2UniPhoneBox">' +
      '      <label class="sd2-field-label">Pick File from Phone</label>' +
      '      <input type="file" id="sd2UniPhoneInput" class="sd2-input" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf" />' +
      '    </div>' +
      '    <div id="sd2UniDriveBox" style="display:none;">' +
      '      <label class="sd2-field-label">Google Drive Share Link</label>' +
      '      <input type="url" id="sd2UniDriveUrl" class="sd2-input" placeholder="https://drive.google.com/file/d/..." />' +
      '    </div>' +
      '    <div id="sd2UniKindBox" style="margin-top:4px;">' +
      '      <label class="sd2-field-label">Paper / Solution Type</label>' +
      '      <select id="sd2UniKind" class="sd2-select"><option value="paper">📄 Practice Paper / File</option><option value="solution">✓ Practice Solution</option></select>' +
      '    </div>' +
      '  </div>' +
      '  <label class="sd2-field-label">Name / Title (Auto-filled or Type Custom Name)</label>' +
      '  <input type="text" id="sd2UniTitle" class="sd2-input" placeholder="e.g. Unit I — Issue of Shares Lecture 1" />' +
      '  <div id="sd2UniErr" class="sd2-link-err"></div>' +
      '  <button type="button" id="sd2UniSaveBtn" class="sd2-add-btn" style="width:100%;padding:10px;margin-top:12px;">Add to StudyDuo</button>' +
      '</div>';
    document.body.appendChild(mod);

    mod.addEventListener('click', function (e) { if (e.target === mod) closeUniversalAddModal(); });
    document.getElementById('sd2UniCloseBtn').addEventListener('click', closeUniversalAddModal);

    const areaSel = document.getElementById('sd2UniArea');
    const trackSel = document.getElementById('sd2UniTrack');
    const subjSel = document.getElementById('sd2UniSubject');
    const unitInp = document.getElementById('sd2UniUnit');
    const seqInp = document.getElementById('sd2UniSeq');
    const metaInp = document.getElementById('sd2UniMeta');
    const ytInp = document.getElementById('sd2UniYtUrl');
    const phoneInp = document.getElementById('sd2UniPhoneInput');
    const driveInp = document.getElementById('sd2UniDriveUrl');
    const kindSel = document.getElementById('sd2UniKind');
    const titleInp = document.getElementById('sd2UniTitle');

    function populateSubj(tr, pref) {
      const list = tr === 'ssc' ? SSC_SUBJECTS : BCOM_SUBJECTS;
      subjSel.innerHTML = list.map(function (s) {
        return '<option value="' + escapeHtml(s.id) + '">' + escapeHtml(s.name) + '</option>';
      }).join('');
      if (pref && list.some(function (s) { return s.id === pref; })) subjSel.value = pref;
    }

    function syncAreaUi() {
      const isLec = areaSel.value === 'lecture';
      document.getElementById('sd2UniLecWrap').style.display = isLec ? '' : 'none';
      document.getElementById('sd2UniFileWrap').style.display = isLec ? 'none' : '';
      document.getElementById('sd2UniKindBox').style.display = areaSel.value === 'practice' ? '' : 'none';
      metaInp.placeholder = isLec ? 'Channel / Teacher Name' : 'Year (e.g. 2025)';
    }

    function setSrc(src) {
      uniState.source = src;
      document.getElementById('sd2UniSrcPhone').classList.toggle('sd2-active', src === 'phone');
      document.getElementById('sd2UniSrcDrive').classList.toggle('sd2-active', src === 'drive');
      document.getElementById('sd2UniPhoneBox').style.display = src === 'phone' ? '' : 'none';
      document.getElementById('sd2UniDriveBox').style.display = src === 'drive' ? '' : 'none';
    }

    areaSel.addEventListener('change', syncAreaUi);
    trackSel.addEventListener('change', function () { populateSubj(trackSel.value); });
    document.getElementById('sd2UniSrcPhone').addEventListener('click', function () { setSrc('phone'); });
    document.getElementById('sd2UniSrcDrive').addEventListener('click', function () { setSrc('drive'); });

    phoneInp.addEventListener('change', function () {
      const f = phoneInp.files && phoneInp.files[0];
      if (!f) return;
      const meta = autoDetectPaperMeta(f.name, trackSel.value, subjSel.value);
      trackSel.value = meta.track;
      populateSubj(meta.track, meta.subject);
      kindSel.value = meta.kind;
      if (!metaInp.value) metaInp.value = meta.year;
      if (!unitInp.value && meta.details) unitInp.value = meta.details;
      titleInp.value = meta.title;
      uniState.pickedFileUrl = '';
      stashFile(f).then(function (ref) { uniState.pickedFileUrl = ref; })
        .catch(function (e) { document.getElementById('sd2UniErr').textContent = e.message; });
    });

    document.getElementById('sd2UniSaveBtn').addEventListener('click', function () {
      if (!isAbhishek()) return;
      const errEl = document.getElementById('sd2UniErr');
      const area = areaSel.value;
      const track = trackSel.value;
      const subject = subjSel.value;
      const unit = (unitInp.value || '').trim() || (track === 'bcom' ? (subject === 'tax' ? 'Income Tax' : 'Unit I') : '');
      const seq = Math.max(0, Number(seqInp.value) || 0);
      const metaVal = (metaInp.value || '').trim();
      const title = (titleInp.value || '').trim();

      if (!title) { errEl.textContent = 'Please enter a Name / Title.'; return; }

      let finalUrl = '';
      if (area === 'lecture') {
        finalUrl = (ytInp.value || '').trim();
        if (!parseYouTubeUrl(finalUrl)) {
          errEl.textContent = 'Please paste a valid YouTube lecture link.';
          return;
        }
      } else if (uniState.source === 'phone') {
        finalUrl = uniState.pickedFileUrl;
        if (!finalUrl) { errEl.textContent = 'Please select a file from your phone.'; return; }
      } else {
        finalUrl = (driveInp.value || '').trim();
        if (!/^https?:\/\//i.test(finalUrl)) { errEl.textContent = 'Please paste a valid Google Drive link.'; return; }
      }
      errEl.textContent = '';

      const kind = area === 'practice' ? kindSel.value : 'paper';
      const item = {
        id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        area: area,
        track: track,
        subject: subject,
        unit: unit,
        seq: seq,
        year: area === 'lecture' ? '' : (metaVal || String(new Date().getFullYear())),
        channel: area === 'lecture' ? (metaVal || getSubjectName(track, subject)) : '',
        kind: kind,
        details: unit,
        title: title,
        url: finalUrl,
        paperUrl: kind === 'paper' ? finalUrl : '',
        solutionUrl: kind === 'solution' ? finalUrl : '',
        source: area === 'lecture' ? 'youtube' : uniState.source,
        addedAtMs: Date.now(),
      };

      if (area === 'practice') {
        const pl = loadLocalPractice();
        pl.push(item);
        saveLocalPractice(pl);
        queueUpload('/v2/practice', item);
      } else {
        const cl = loadLocalContent();
        cl.push(item);
        saveLocalContent(cl);
        queueUpload('/v2/content', item);
      }

      closeUniversalAddModal();
      renderAllAddedContent();
      enqueueEvent(area === 'lecture' ? 'lecture' : 'pdf', track === 'ssc' ? 'SSC' : 'B.Com', 'Added ' + title);
    });

    mod._populateSubj = populateSubj;
    mod._syncAreaUi = syncAreaUi;
    mod._setSrc = setSrc;
    return mod;
  }

  function openUniversalAddModal(area, track, subject) {
    if (!isAbhishek()) return;
    const mod = ensureUniversalAddModal();
    uniState.pickedFileUrl = '';
    document.getElementById('sd2UniErr').textContent = '';
    document.getElementById('sd2UniArea').value = area || 'lecture';
    document.getElementById('sd2UniTrack').value = track === 'ssc' ? 'ssc' : 'bcom';
    mod._populateSubj(track === 'ssc' ? 'ssc' : 'bcom', subject);
    document.getElementById('sd2UniUnit').value = '';
    document.getElementById('sd2UniSeq').value = '';
    document.getElementById('sd2UniMeta').value = '';
    document.getElementById('sd2UniYtUrl').value = '';
    document.getElementById('sd2UniPhoneInput').value = '';
    document.getElementById('sd2UniDriveUrl').value = '';
    document.getElementById('sd2UniTitle').value = '';
    mod._setSrc('phone');
    mod._syncAreaUi();
    mod.classList.add('sd2-show');
  }

  function closeUniversalAddModal() {
    const mod = document.getElementById('sd2UniAddModal');
    if (mod) mod.classList.remove('sd2-show');
  }

  function syncUniversalAddButtons() {
    const isAbhi = isAbhishek();
    // 1. SSC "+ Add Lecture / File" button next to SSC Practice bar
    const sscBar = document.getElementById('sd2SscPracticeBar');
    if (sscBar && sscBar.firstElementChild) {
      let btn = document.getElementById('sd2SscAddLecBtn');
      if (isAbhi && !btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'sd2SscAddLecBtn';
        btn.className = 'sd2-add-btn';
        btn.style.background = 'linear-gradient(135deg, #2563eb, #1d4ed8)';
        btn.textContent = '+ Add Lecture / File';
        btn.addEventListener('click', function () {
          openUniversalAddModal('lecture', 'ssc', activeSscPracticeSub === 'All' ? 'Maths' : activeSscPracticeSub);
        });
        sscBar.firstElementChild.appendChild(btn);
      } else if (!isAbhi && btn) {
        btn.remove();
      }
    }
    // 2. B.Com "+ Add Lecture / File" button inside B.Com Subject bar
    const bcomBar = document.getElementById('sd2BcomSubjectBar');
    if (bcomBar && bcomBar.firstElementChild) {
      let wrap = document.getElementById('sd2BcomHeadRow');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'sd2BcomHeadRow';
        wrap.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;';
        const titleNode = bcomBar.firstElementChild;
        titleNode.style.marginBottom = '0';
        bcomBar.insertBefore(wrap, titleNode);
        wrap.appendChild(titleNode);
      }
      let btn = document.getElementById('sd2BcomAddLecBtn');
      if (isAbhi && !btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'sd2BcomAddLecBtn';
        btn.className = 'sd2-add-btn';
        btn.style.background = 'linear-gradient(135deg, #2563eb, #1d4ed8)';
        btn.textContent = '+ Add Lecture / File';
        btn.addEventListener('click', function () {
          openUniversalAddModal('lecture', 'bcom', activeBcomSubjectId);
        });
        wrap.appendChild(btn);
      } else if (!isAbhi && btn) {
        btn.remove();
      }
      let fBtn = document.getElementById('sd2BcomAddFormulaBtn');
      if (isAbhi && !fBtn) {
        fBtn = document.createElement('button');
        fBtn.type = 'button';
        fBtn.id = 'sd2BcomAddFormulaBtn';
        fBtn.className = 'sd2-add-btn';
        fBtn.style.background = 'linear-gradient(135deg, #7c3aed, #6d28d9)';
        fBtn.textContent = '+ Add Formula';
        fBtn.addEventListener('click', function () {
          openUniversalAddModal('formula', 'bcom', activeBcomSubjectId);
        });
        wrap.appendChild(fBtn);
      } else if (!isAbhi && fBtn) {
        fBtn.remove();
      }
    }
    if (sscBar && sscBar.firstElementChild) {
      let sfBtn = document.getElementById('sd2SscAddFormulaBtn');
      if (isAbhi && !sfBtn) {
        sfBtn = document.createElement('button');
        sfBtn.type = 'button';
        sfBtn.id = 'sd2SscAddFormulaBtn';
        sfBtn.className = 'sd2-add-btn';
        sfBtn.style.background = 'linear-gradient(135deg, #7c3aed, #6d28d9)';
        sfBtn.textContent = '+ Add Formula';
        sfBtn.addEventListener('click', function () {
          sscPracticeOpen = true;
          const body = document.getElementById('sd2SscPracBody');
          if (body) body.style.display = '';
          openUniversalAddModal('formula', 'ssc', activeSscPracticeSub === 'All' ? 'Maths' : activeSscPracticeSub);
        });
        sscBar.firstElementChild.appendChild(sfBtn);
      } else if (!isAbhi && sfBtn) {
        sfBtn.remove();
      }
    }
  }

  function observeNativeLists() {
    if (typeof MutationObserver !== 'function') return;
    ['sscList', 'bcomVideoGrid'].forEach(function (id) {
      const el = document.getElementById(id);
      if (!el) return;
      new MutationObserver(function () {
        if (!injectingNative) setTimeout(renderAddedLecturesIntoDom, 25);
      }).observe(el, { childList: true });
    });
  }


  // ==================== IN-APP OTA UPDATER (ZERO BROWSER LINK, ZERO PLAY PROTECT FLAGS) ====================
  const OTA_CACHE_NAME = 'studyduo-ota-v1';
  const OTA_VER_KEY = 'sd2_ota_ver_v1';
  const BUILTIN_BUNDLE_VER = 20270108;

  function getCurrentOtaVer() {
    try {
      const saved = Number(localStorage.getItem(OTA_VER_KEY) || 0);
      return Math.max(BUILTIN_BUNDLE_VER, saved);
    } catch (_) {
      return BUILTIN_BUNDLE_VER;
    }
  }

  function getOtaChannel() {
    // Riya is permanently locked to prod so test updates never touch her phone
    if (!isAbhishek()) return 'prod';
    try {
      return localStorage.getItem('sd2_ota_channel') === 'prod' ? 'prod' : 'test';
    } catch (_) {
      return 'test';
    }
  }

  async function sha256Hex(arrayBuffer) {
    if (!crypto || !crypto.subtle) return '';
    const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
    return Array.from(new Uint8Array(digest)).map(function (b) {
      return b.toString(16).padStart(2, '0');
    }).join('');
  }

  // If the service worker removed a bad update, never offer that version again.
  async function reconcileOta() {
    try {
      const saved = Number(localStorage.getItem(OTA_VER_KEY) || 0);
      if (!saved || typeof caches === 'undefined') return;
      if (saved <= BUILTIN_BUNDLE_VER) {
        await caches.delete(OTA_CACHE_NAME);
        localStorage.removeItem(OTA_VER_KEY);
      } else if (!(await (await caches.open(OTA_CACHE_NAME)).keys()).length) {
        localStorage.setItem('sd2_ota_bad_ver', String(saved));
        localStorage.removeItem(OTA_VER_KEY);
      }
    } catch (_) {}
  }

  function reportHealthyBoot() {
    if (!navigator.serviceWorker) return;
    navigator.serviceWorker.ready.then(function (reg) {
      if (reg.active) reg.active.postMessage({ type: 'SD2_BOOT_OK' });
    }).catch(function () {});
  }

  function showOtaUpdateModal(manifest) {
    if (!manifest || !manifest.files || typeof manifest.files !== 'object') return;
    const entries = Object.keys(manifest.files);
    if (entries.length === 0) return;

    let mod = document.getElementById('sd2OtaModal');
    if (!mod) {
      mod = document.createElement('div');
      mod.id = 'sd2OtaModal';
      mod.className = 'sd2-modal-backdrop';
      mod.style.zIndex = '100000';
      mod.innerHTML =
        '<div class="sd2-modal-box" style="text-align:center;">' +
        '  <div style="font-size:15px;font-weight:800;color:#fff;margin-bottom:14px;">Update Available</div>' +
        '  <div class="sd2-watch-track" style="height:10px;margin-bottom:14px;"><div id="sd2OtaBar" class="sd2-watch-fill" style="width:0%"></div></div>' +
        '  <button type="button" id="sd2OtaInstallBtn" class="sd2-add-btn" style="width:100%;padding:11px;font-size:13px;">Update</button>' +
        '</div>';
      document.body.appendChild(mod);
    }

    const bar = document.getElementById('sd2OtaBar');
    const btn = document.getElementById('sd2OtaInstallBtn');
    bar.style.width = '0%';
    btn.disabled = false;
    btn.textContent = 'Update';

    btn.onclick = async function () {
      if (typeof caches === 'undefined') {
        btn.textContent = 'Retry';
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Updating...';
      bar.style.width = '8%';
      try {
        const staged = [];
        let done = 0;
        for (let i = 0; i < entries.length; i++) {
          const fname = entries[i];
          const spec = manifest.files[fname];
          if (!spec || !spec.url) continue;
          const resp = await fetch(spec.url, { cache: 'no-store' });
          if (!resp.ok) throw new Error('HTTP');
          const buf = await resp.arrayBuffer();
          if (spec.sha256) {
            const actual = await sha256Hex(buf);
            if (actual && actual.toLowerCase() !== String(spec.sha256).toLowerCase()) {
              throw new Error('HASH');
            }
          }
          const ctype = fname.endsWith('.js') ? 'application/javascript; charset=utf-8'
            : (fname.endsWith('.css') ? 'text/css; charset=utf-8'
            : (fname.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8'));
          const cleanResp = new Response(buf, { status: 200, headers: { 'Content-Type': ctype } });
          staged.push([new Request('./' + fname.replace(/^\/+/, '')), cleanResp]);
          done++;
          bar.style.width = Math.max(10, Math.round((done / entries.length) * 100)) + '%';
        }
        const cache = await caches.open(OTA_CACHE_NAME);
        await cache.put('./__sd2_pending', new Response('new'));
        for (const pair of staged) await cache.put(pair[0], pair[1]);
        localStorage.setItem(OTA_VER_KEY, String(manifest.bundleVersion));
        bar.style.width = '100%';
        setTimeout(function () { location.reload(); }, 350);
      } catch (_) {
        btn.disabled = false;
        btn.textContent = 'Retry';
      }
    };

    mod.classList.add('sd2-show');
  }

  function checkForInAppOtaUpdate() {
    if (!navigator.onLine) return;
    const chan = getOtaChannel();
    apiFetch('/v2/ota/manifest?channel=' + encodeURIComponent(chan), 'GET')
      .then(function (r) {
        if (r && r.ok && r.manifest && Number(r.manifest.bundleVersion) > getCurrentOtaVer() &&
            Number(r.manifest.bundleVersion) !== Number(localStorage.getItem('sd2_ota_bad_ver'))) {
          showOtaUpdateModal(r.manifest, r.channel || chan);
        }
      })
      .catch(function () {});
  }
  window.__sd2CheckOta = checkForInAppOtaUpdate;

  // ==================== PHONE FILES + UPLOAD OUTBOX ====================
  const MAX_FILE_BYTES = 50 * 1024 * 1024;
  const PART_BYTES = 2 * 1024 * 1024;

  function idb(store, mode, fn) {
    return new Promise(function (resolve, reject) {
      const open = indexedDB.open('sd2_files_v1', 1);
      open.onupgradeneeded = function () {
        open.result.createObjectStore('files');
        open.result.createObjectStore('outbox');
      };
      open.onerror = function () { reject(open.error); };
      open.onsuccess = function () {
        const tx = open.result.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = function () { open.result.close(); resolve(req.result); };
        tx.onerror = tx.onabort = function () { open.result.close(); reject(tx.error); };
      };
    });
  }

  function stashFile(blob) {
    if (blob.size > MAX_FILE_BYTES) {
      return Promise.reject(new Error('File is over 50 MB. Use a Drive link instead.'));
    }
    const parts = Math.max(1, Math.ceil(blob.size / PART_BYTES));
    // Reference format: sdfile:<id>-n<number of parts>
    const id = 'f_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '-n' + parts;
    return idb('files', 'readwrite', function (st) { return st.put(blob, id); })
      .then(function () { return 'sdfile:' + id; });
  }

  function partCount(id) {
    const m = /-n(\d+)$/.exec(id);
    return m ? Number(m[1]) : 1;
  }

  function partId(id, n, parts) {
    return parts === 1 ? id : id + '_p' + n;
  }

  function toast(msg) {
    let t = document.getElementById('sd2Toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'sd2Toast';
      t.style.cssText = 'position:fixed;left:12px;right:12px;bottom:90px;z-index:100000;background:#1e293b;color:#fff;padding:10px 12px;border-radius:10px;font-size:12px;text-align:center;';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.display = 'block';
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.style.display = 'none'; }, 5000);
  }

  function fileToBase64(blob) {
    return new Promise(function (resolve, reject) {
      const r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(blob);
    });
  }

  function queueUpload(path, item) {
    return idb('outbox', 'readwrite', function (st) { return st.put({ path: path, item: item }, item.id); })
      .then(flushOutbox)
      .catch(function () { toast('Could not queue this item. Please add it again.'); });
  }

  let outboxRun = Promise.resolve();
  function flushOutbox() {
    outboxRun = outboxRun.then(sendOutbox).catch(function () {
      toast('Not synced to Riya yet. Will retry automatically.');
    });
    return outboxRun;
  }

  async function sendOutbox() {
    if (!navigator.onLine || !isAbhishek()) return;
    const jobs = await idb('outbox', 'readonly', function (st) { return st.getAll(); });
    let failed = false;
    for (const job of jobs) {
      const it = job.item;
      const refs = Array.from(new Set([it.url, it.paperUrl, it.solutionUrl].filter(function (u) {
        return String(u || '').indexOf('sdfile:') === 0;
      })));
      let ok = true;
      for (const ref of refs) {
        const id = ref.slice(7);
        const blob = await idb('files', 'readonly', function (st) { return st.get(id); });
        if (!blob) { ok = false; break; }
        const parts = partCount(id);
        for (let n = 0; n < parts && ok; n++) {
          const piece = parts === 1 ? blob : blob.slice(n * PART_BYTES, (n + 1) * PART_BYTES);
          if (parts > 1) toast('Uploading part ' + (n + 1) + ' of ' + parts + '...');
          const up = await apiFetch('/v2/file?id=' + partId(id, n, parts), 'POST', await fileToBase64(piece));
          if (!up || !up.ok) ok = false;
        }
        if (!ok) break;
      }
      if (ok) {
        const res = await apiFetch(job.path, 'POST', it);
        ok = !!(res && res.ok);
      }
      if (ok) await idb('outbox', 'readwrite', function (st) { return st.delete(it.id); });
      else failed = true;
    }
    if (failed) throw new Error('pending');
  }

  // Move files saved by the old build (data: URLs in localStorage) into the new store.
  async function migrateOldPhoneItems() {
    if (!isAbhishek()) return;
    const sets = [
      [loadLocalPractice, saveLocalPractice, '/v2/practice'],
      [loadLocalContent, saveLocalContent, '/v2/content'],
    ];
    for (const set of sets) {
      const list = set[0]();
      const moved = [];
      for (const it of list) {
        let changed = false;
        for (const k of ['url', 'paperUrl', 'solutionUrl']) {
          if (String(it[k] || '').indexOf('data:') !== 0) continue;
          try {
            it[k] = await stashFile(await (await fetch(it[k])).blob());
            changed = true;
          } catch (_) {}
        }
        if (changed) moved.push(it);
      }
      if (!moved.length) continue;
      set[1](list);
      for (const it of moved) await queueUpload(set[2], it);
    }
  }

  async function openStoredFile(id) {
    let blob = await idb('files', 'readonly', function (st) { return st.get(id); });
    if (!blob) {
      toast('Downloading file...');
      const parts = partCount(id);
      const pieces = [];
      for (let n = 0; n < parts; n++) {
        if (parts > 1) toast('Downloading part ' + (n + 1) + ' of ' + parts + '...');
        const r = await apiFetch('/v2/file?id=' + partId(id, n, parts), 'GET');
        if (!r || !r.ok) throw new Error('not synced');
        pieces.push(Uint8Array.from(atob(r.data), function (c) { return c.charCodeAt(0); }));
      }
      blob = new Blob(pieces);
      await idb('files', 'readwrite', function (st) { return st.put(blob, id); });
    }
    await showFile(blob);
  }

  async function showFile(blob) {
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const isPdf = String.fromCharCode.apply(null, head) === '%PDF';
    const box = document.createElement('div');
    box.id = 'sd2FileViewer';
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0f172a;overflow:auto;padding:52px 6px 12px;';
    const close = document.createElement('button');
    close.textContent = '✕ Close';
    close.className = 'sd2-pbtn';
    close.style.cssText = 'position:fixed;top:10px;right:10px;z-index:1;';
    close.onclick = function () { box.remove(); };
    box.appendChild(close);
    document.body.appendChild(box);
    if (!isPdf) {
      const img = document.createElement('img');
      img.style.width = '100%';
      img.onerror = function () { toast('Only PDF and image files can be opened here.'); };
      img.src = URL.createObjectURL(blob);
      box.appendChild(img);
      return;
    }
    if (!window.pdfjsLib) {
      await new Promise(function (resolve, reject) {
        const sc = document.createElement('script');
        sc.src = './vendor/pdf.min.js';
        sc.onload = resolve;
        sc.onerror = reject;
        document.head.appendChild(sc);
      });
    }
    const lib = window.pdfjsLib;
    if (!lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js';
    const pdf = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    for (let n = 1; n <= pdf.numPages && box.isConnected; n++) {
      const page = await pdf.getPage(n);
      const vp = page.getViewport({ scale: 1.6 });
      const cv = document.createElement('canvas');
      cv.width = vp.width;
      cv.height = vp.height;
      cv.style.cssText = 'width:100%;display:block;margin-bottom:8px;';
      box.appendChild(cv);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    }
  }

  document.addEventListener('click', function (e) {
    const a = e.target.closest && e.target.closest('a[href^="sdfile:"]');
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    openStoredFile(a.getAttribute('href').slice(7)).catch(function () {
      toast('File not available yet. Check your internet and try again.');
    });
  }, true);

  // ==================== DRIVE-STYLE LIBRARY SCREEN ====================
  const LIB_TRACKS = [
    { id: 'ssc', name: 'SSC CHSL', sub: 'Maths, English, GK, Reasoning', icon: '🎯', accent: 'blue' },
    { id: 'bcom', name: 'B.Com Sem 3', sub: '6 Subjects • Notes, PYQs & Papers', icon: '📚', accent: 'purple' },
  ];

  const LIB_CATS = [
    { id: 'notes', name: 'Notes', icon: '📝' },
    { id: 'formula', name: 'Formulas', icon: '📐' },
    { id: 'syllabus', name: 'Syllabus', icon: '🗺️' },
    { id: 'pyq', name: 'PYQ', icon: '📄' },
    { id: 'practice', name: 'Practice', icon: '✅' },
  ];

  const libState = {
    track: null,   // null | 'ssc' | 'bcom'
    subject: null, // null | subject.id
    cat: null,     // null | 'notes' | 'formula' | 'syllabus' | 'pyq' | 'practice'
  };

  function isLibraryVisible() {
    const sec = document.getElementById('view-files');
    return !!(sec && !sec.classList.contains('hidden'));
  }

  function getTrackSubjects(track) {
    return track === 'ssc' ? SSC_SUBJECTS : BCOM_SUBJECTS;
  }

  function normalizeSubjectId(track, rawSubject) {
    const s = String(rawSubject || '').trim().toLowerCase();
    const list = getTrackSubjects(track);
    for (let i = 0; i < list.length; i++) {
      if (list[i].id.toLowerCase() === s || list[i].name.toLowerCase() === s) return list[i].id;
    }
    if (track === 'ssc') {
      if (/math|quant|arith/.test(s)) return 'Maths';
      if (/eng|vocab|gram/.test(s)) return 'English';
      if (/gk|gs|general|polity|hist|geo/.test(s)) return 'GK';
      if (/reason|logic/.test(s)) return 'Reasoning';
      return 'Maths';
    }
    if (/corp|account|book/.test(s)) return 'corp';
    if (/tax|income/.test(s)) return 'tax';
    if (/dig|fluen|comp/.test(s)) return 'dig';
    if (/env|vac/.test(s)) return 'env';
    if (/gend/.test(s)) return 'gs';
    if (/micro|mffi|fin/.test(s)) return 'mffi';
    return 'corp';
  }

  function getBuiltinLibraryItems() {
    const out = [];
    try {
      const raw = (typeof BCOM_SUBJECTS_PDFS !== 'undefined' && Array.isArray(BCOM_SUBJECTS_PDFS)) ? BCOM_SUBJECTS_PDFS : [];
      raw.forEach(function (grp, gi) {
        const subjId = normalizeSubjectId('bcom', grp && grp.name);
        const files = (grp && Array.isArray(grp.files)) ? grp.files : [];
        files.forEach(function (f, fi) {
          if (!f || !f.url) return;
          const t = String(f.type || '').toUpperCase();
          let cat = 'notes';
          if (t === 'SYLLABUS') cat = 'syllabus';
          else if (t === 'PYQ') cat = 'pyq';
          else if (t === 'SOLVED') cat = 'practice';
          else if (t === 'BOOK') cat = 'notes';
          out.push({
            id: 'builtin_bcom_' + gi + '_' + fi,
            track: 'bcom',
            subject: subjId,
            cat: cat,
            title: f.label || 'Document',
            url: f.url,
            source: 'drive',
            badge: t || 'PDF',
            unit: '',
            seq: 9000 + fi,
          });
        });
      });
    } catch (_) {}
    return out;
  }

  function getLibraryItems(track, subjectId, catId) {
    const items = [];
    const seen = new Set();

    function pushUnique(entry) {
      if (!entry || !entry.title) return;
      if (track && entry.track !== track) return;
      if (subjectId && entry.subject !== subjectId) return;
      if (catId && entry.cat !== catId) return;
      const key = (entry.track + '|' + entry.subject + '|' + entry.cat + '|' + String(entry.title).toLowerCase() + '|' + String(entry.url || entry.paperUrl || entry.solutionUrl || ''));
      if (seen.has(key)) return;
      seen.add(key);
      items.push(entry);
    }

    // 1. Existing Universal Content Manager items (notes, formula, syllabus, pyq)
    getAllAddedContent().forEach(function (it) {
      if (!it || !it.area || it.area === 'lecture') return;
      const cat = it.area === 'formulas' ? 'formula' : it.area;
      if (['notes', 'formula', 'syllabus', 'pyq'].indexOf(cat) === -1) return;
      const tr = it.track === 'ssc' ? 'ssc' : 'bcom';
      const sub = normalizeSubjectId(tr, it.subject);
      pushUnique({
        id: it.id || '',
        track: tr,
        subject: sub,
        cat: cat,
        title: it.title,
        url: it.url || '',
        source: it.source || (String(it.url || '').startsWith('sdfile:') ? 'phone' : 'drive'),
        unit: it.unit || '',
        seq: Number(it.seq) || 9999,
        meta: it.meta || '',
        badge: it.unit ? it.unit : (cat.toUpperCase()),
      });
    });

    // 2. Existing Practice Papers & Solutions
    getAllPracticePapers().forEach(function (p) {
      if (!p || !p.title) return;
      const tr = p.track === 'ssc' ? 'ssc' : 'bcom';
      const sub = normalizeSubjectId(tr, p.subject);
      const isSol = p.kind === 'solution' || (!!p.solutionUrl && !p.paperUrl);
      pushUnique({
        id: p.id || '',
        track: tr,
        subject: sub,
        cat: 'practice',
        title: p.title,
        url: p.paperUrl || p.solutionUrl || '',
        paperUrl: p.paperUrl || '',
        solutionUrl: p.solutionUrl || '',
        source: p.source || (String(p.paperUrl || p.solutionUrl || '').startsWith('sdfile:') ? 'phone' : 'drive'),
        unit: p.year || '',
        seq: 5000,
        meta: p.details || '',
        badge: isSol ? 'Solution' : 'Paper',
      });
    });

    // 3. Built-in B.Com Drive PDFs already embedded in index.html
    getBuiltinLibraryItems().forEach(pushUnique);

    items.sort(function (a, b) {
      const ua = unitRank(a.unit), ub = unitRank(b.unit);
      if (ua !== ub) return ua - ub;
      const sa = Number(a.seq) || 9999, sb = Number(b.seq) || 9999;
      if (sa !== sb) return sa - sb;
      return String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base', numeric: true });
    });

    return items;
  }

  function extractDriveId(rawUrl) {
    const u = String(rawUrl || '');
    let m = u.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (m) return m[1];
    m = u.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
    if (m) return m[1];
    return '';
  }

  function openExternalUrlInViewerFallback(url, title) {
    const old = document.getElementById('sd2FileViewer');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'sd2FileViewer';
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0f172a;display:flex;flex-direction:column;';

    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;background:#111827;border-bottom:1px solid rgba(255,255,255,0.12);';
    const ttl = document.createElement('div');
    ttl.style.cssText = 'font-size:12px;font-weight:800;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;';
    ttl.textContent = title || 'Viewer';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '✕ Close';
    close.className = 'sd2-pbtn';
    close.onclick = function () { box.remove(); };
    bar.appendChild(ttl);
    bar.appendChild(close);
    box.appendChild(bar);

    const body = document.createElement('div');
    body.style.cssText = 'flex:1;overflow:auto;position:relative;background:#0b1020;';
    const isDirectImg = /^data:image\/|\.(png|jpe?g|webp|gif|bmp)(\?.*)?$/i.test(url);
    if (isDirectImg) {
      const img = document.createElement('img');
      img.src = url;
      img.style.cssText = 'width:100%;display:block;';
      body.appendChild(img);
    } else {
      const driveId = extractDriveId(url);
      const iframe = document.createElement('iframe');
      iframe.src = driveId ? ('https://drive.google.com/file/d/' + driveId + '/preview') : url;
      iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;';
      iframe.allow = 'autoplay';
      body.appendChild(iframe);
    }
    box.appendChild(body);
    document.body.appendChild(box);
  }

  function openLibraryItemInViewer(url, title) {
    const raw = String(url || '').trim();
    if (!raw) {
      toast('No file link attached to this item.');
      return;
    }
    if (raw.startsWith('sdfile:')) {
      openStoredFile(raw.slice(7)).catch(function () {
        toast('File not available yet. Check your internet and try again.');
      });
      return;
    }
    const isDirectImg = /^data:image\/|\.(png|jpe?g|webp|gif|bmp)(\?.*)?$/i.test(raw);
    if (isDirectImg && typeof window.openInAppImage === 'function') {
      window.openInAppImage(raw, title || 'Image');
      return;
    }
    if (typeof window.openInAppPdf === 'function') {
      window.openInAppPdf(raw, title || 'Document');
      return;
    }
    openExternalUrlInViewerFallback(raw, title || 'Document');
  }

  function libraryGoUp() {
    if (libState.cat) {
      libState.cat = null;
      renderLibrary();
      return true;
    }
    if (libState.subject) {
      libState.subject = null;
      renderLibrary();
      return true;
    }
    if (libState.track) {
      libState.track = null;
      renderLibrary();
      return true;
    }
    return false;
  }

  function openLibraryAdd() {
    if (!isAbhishek()) return;
    if (libState.cat === 'practice') {
      openAddPaperModal(libState.track || 'ssc', libState.subject || (libState.track === 'bcom' ? 'corp' : 'Maths'));
      return;
    }
    const area = (libState.cat && ['notes', 'formula', 'syllabus', 'pyq'].indexOf(libState.cat) !== -1) ? libState.cat : 'notes';
    const track = libState.track || 'ssc';
    const subject = libState.subject || (track === 'bcom' ? 'corp' : 'Maths');
    openUniversalAddModal(area, track, subject);
  }

  function mountLibraryScreen() {
    const navBtn = document.querySelector('.dock-item[data-nav="files"]');
    if (navBtn) {
      const span = navBtn.querySelector('span');
      if (span) span.textContent = 'Library';
    }
    const sec = document.getElementById('view-files');
    if (!sec) return;
    sec.classList.add('sd2-library-host');
    let root = document.getElementById('sd2LibraryRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'sd2LibraryRoot';
      sec.insertBefore(root, sec.firstChild);
    }
    renderLibrary();
  }

  function renderLibrary() {
    const root = document.getElementById('sd2LibraryRoot');
    if (!root) return;

    const isAbhi = isAbhishek();
    const depth = libState.cat ? 3 : (libState.subject ? 2 : (libState.track ? 1 : 0));
    const trackObj = libState.track ? LIB_TRACKS.find(function (t) { return t.id === libState.track; }) : null;
    const subjObj = (libState.track && libState.subject)
      ? getTrackSubjects(libState.track).find(function (s) { return s.id === libState.subject; })
      : null;
    const catObj = libState.cat ? LIB_CATS.find(function (c) { return c.id === libState.cat; }) : null;

    let crumbs = '<button type="button" class="sd2-lib-crumb' + (depth === 0 ? ' sd2-active' : '') + '" data-crumb="root">Library</button>';
    if (trackObj) {
      crumbs += '<span class="sd2-lib-sep">›</span><button type="button" class="sd2-lib-crumb' + (depth === 1 ? ' sd2-active' : '') + '" data-crumb="track">' + escapeHtml(trackObj.name) + '</button>';
    }
    if (subjObj) {
      crumbs += '<span class="sd2-lib-sep">›</span><button type="button" class="sd2-lib-crumb' + (depth === 2 ? ' sd2-active' : '') + '" data-crumb="subject">' + escapeHtml(subjObj.name) + '</button>';
    }
    if (catObj) {
      crumbs += '<span class="sd2-lib-sep">›</span><span class="sd2-lib-crumb sd2-active">' + escapeHtml(catObj.name) + '</span>';
    }

    const addLabel = catObj ? ('+ Add ' + catObj.name) : '+ Add';
    let html =
      '<div class="rbx-card p-3.5 space-y-2.5">' +
      '  <div class="sd2-lib-bar">' +
      '    <div class="sd2-lib-left">' +
      (depth > 0
        ? '<button type="button" id="sd2LibBackBtn" class="sd2-lib-back">← Back</button>'
        : '<span style="font-size:18px;line-height:1;">🗂️</span>') +
      '      <div style="min-width:0;">' +
      '        <div class="font-game text-sm font-extrabold text-white leading-tight truncate">' +
                 escapeHtml(catObj ? catObj.name : (subjObj ? subjObj.name : (trackObj ? trackObj.name : 'Library'))) +
      '        </div>' +
      '        <div class="text-[10px] font-bold text-slate-400">' +
                 (depth === 0 ? 'Drive-style folders • All saved study files'
                   : (depth === 1 ? 'Select a subject folder'
                     : (depth === 2 ? 'Select a category folder'
                       : escapeHtml((trackObj ? trackObj.name : '') + ' • ' + (subjObj ? subjObj.name : ''))))) +
      '        </div>' +
      '      </div>' +
      '    </div>' +
      (isAbhi
        ? '<button type="button" id="sd2LibAddBtn" class="sd2-add-btn">' + escapeHtml(addLabel) + '</button>'
        : '<span class="sd2-lib-ro">👁️ View Only</span>') +
      '  </div>' +
      '  <div class="sd2-lib-crumbs">' + crumbs + '</div>' +
      '</div>';

    if (depth === 0) {
      html += '<div class="sd2-lib-grid">';
      LIB_TRACKS.forEach(function (tr) {
        const cnt = getLibraryItems(tr.id, null, null).length;
        html +=
          '<button type="button" class="sd2-lib-folder rbx-card" data-open-track="' + escapeHtml(tr.id) + '">' +
          '  <div class="sd2-lib-ficon">' + tr.icon + '</div>' +
          '  <div class="sd2-lib-finfo">' +
          '    <div class="sd2-lib-fname">' + escapeHtml(tr.name) + '</div>' +
          '    <div class="sd2-lib-fsub">' + escapeHtml(tr.sub) + '</div>' +
          '  </div>' +
          '  <span class="sd2-lib-cnt">' + cnt + (cnt === 1 ? ' item' : ' items') + '</span>' +
          '</button>';
      });
      html += '</div>';
    } else if (depth === 1) {
      html += '<div class="sd2-lib-grid">';
      getTrackSubjects(libState.track).forEach(function (sub) {
        const cnt = getLibraryItems(libState.track, sub.id, null).length;
        const iconMatch = String(sub.label || '').match(/^(\S+)/);
        const icon = iconMatch ? iconMatch[1] : '📁';
        html +=
          '<button type="button" class="sd2-lib-folder rbx-card" data-open-subj="' + escapeHtml(sub.id) + '">' +
          '  <div class="sd2-lib-ficon">' + icon + '</div>' +
          '  <div class="sd2-lib-finfo">' +
          '    <div class="sd2-lib-fname">' + escapeHtml(sub.name) + '</div>' +
          '    <div class="sd2-lib-fsub">Notes • Formulas • Syllabus • PYQ • Practice</div>' +
          '  </div>' +
          '  <span class="sd2-lib-cnt">' + cnt + (cnt === 1 ? ' item' : ' items') + '</span>' +
          '</button>';
      });
      html += '</div>';
    } else if (depth === 2) {
      html += '<div class="sd2-lib-grid">';
      LIB_CATS.forEach(function (c) {
        const cnt = getLibraryItems(libState.track, libState.subject, c.id).length;
        html +=
          '<button type="button" class="sd2-lib-folder rbx-card" data-open-cat="' + escapeHtml(c.id) + '">' +
          '  <div class="sd2-lib-ficon">' + c.icon + '</div>' +
          '  <div class="sd2-lib-finfo">' +
          '    <div class="sd2-lib-fname">' + escapeHtml(c.name) + '</div>' +
          '    <div class="sd2-lib-fsub">' + (cnt ? (cnt + ' saved ' + (cnt === 1 ? 'file' : 'files')) : 'Empty folder') + '</div>' +
          '  </div>' +
          '  <span class="sd2-lib-cnt">' + cnt + '</span>' +
          '</button>';
      });
      html += '</div>';
    } else {
      const items = getLibraryItems(libState.track, libState.subject, libState.cat);
      if (!items.length) {
        html +=
          '<div class="sd2-lib-empty rbx-card">' +
          '  <div style="font-size:26px;margin-bottom:4px;">' + (catObj ? catObj.icon : '📂') + '</div>' +
          '  <div style="font-size:12.5px;font-weight:800;color:#e2e8f0;">No ' + escapeHtml(catObj ? catObj.name : 'items') + ' saved yet</div>' +
          '  <div style="font-size:11px;color:#94a3b8;margin-top:2px;">' +
               (isAbhi ? 'Tap "' + escapeHtml(addLabel) + '" above to add from Phone or Google Drive.' : 'Items added by Abhishek will appear here automatically.') +
          '  </div>' +
          '</div>';
      } else {
        html += '<div class="sd2-lib-list">';
        items.forEach(function (it, idx) {
          const isPhone = it.source === 'phone' || String(it.url || '').startsWith('sdfile:');
          const hasBoth = !!(it.paperUrl && it.solutionUrl);
          html +=
            '<div class="sd2-lib-file rbx-card">' +
            '  <div class="sd2-lib-fmeta">' +
            (it.badge ? '<span class="sd2-prac-tag">' + escapeHtml(it.badge) + '</span>' : '') +
            (it.meta ? '<span class="sd2-prac-tag">' + escapeHtml(it.meta) + '</span>' : '') +
            '    <span class="sd2-prac-tag">' + (isPhone ? '📱 Phone' : '☁️ Drive') + '</span>' +
            '  </div>' +
            '  <div class="sd2-lib-ftitle">' + escapeHtml(it.title) + '</div>' +
            '  <div class="sd2-prac-btns">' +
            (hasBoth
              ? ('<button type="button" class="sd2-prac-btn sd2-prac-paper" data-lib-open="' + idx + '" data-lib-which="paper">📄 Open Paper</button>' +
                 '<button type="button" class="sd2-prac-btn sd2-prac-sol" data-lib-open="' + idx + '" data-lib-which="solution">✓ Open Solution</button>')
              : '<button type="button" class="sd2-prac-btn sd2-prac-paper" data-lib-open="' + idx + '" data-lib-which="main">👁️ Open in Viewer</button>') +
            '  </div>' +
            '</div>';
        });
        html += '</div>';
      }
    }

    root.innerHTML = html;

    const backBtn = document.getElementById('sd2LibBackBtn');
    if (backBtn) backBtn.addEventListener('click', libraryGoUp);

    const addBtn = document.getElementById('sd2LibAddBtn');
    if (addBtn) addBtn.addEventListener('click', openLibraryAdd);

    root.querySelectorAll('[data-crumb]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const w = btn.getAttribute('data-crumb');
        if (w === 'root') { libState.track = null; libState.subject = null; libState.cat = null; }
        else if (w === 'track') { libState.subject = null; libState.cat = null; }
        else if (w === 'subject') { libState.cat = null; }
        renderLibrary();
      });
    });

    root.querySelectorAll('[data-open-track]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        libState.track = btn.getAttribute('data-open-track');
        libState.subject = null;
        libState.cat = null;
        renderLibrary();
      });
    });

    root.querySelectorAll('[data-open-subj]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        libState.subject = btn.getAttribute('data-open-subj');
        libState.cat = null;
        renderLibrary();
      });
    });

    root.querySelectorAll('[data-open-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        libState.cat = btn.getAttribute('data-open-cat');
        renderLibrary();
      });
    });

    if (depth === 3) {
      const currentItems = getLibraryItems(libState.track, libState.subject, libState.cat);
      root.querySelectorAll('[data-lib-open]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const it = currentItems[Number(btn.getAttribute('data-lib-open'))];
          if (!it) return;
          const which = btn.getAttribute('data-lib-which');
          const targetUrl = which === 'solution' ? it.solutionUrl : (which === 'paper' ? it.paperUrl : (it.url || it.paperUrl || it.solutionUrl));
          openLibraryItemInViewer(targetUrl, it.title);
        });
      });
    }
  }

  window.__sd2Library = {
    state: libState,
    goUp: libraryGoUp,
    render: renderLibrary,
    getItems: getLibraryItems,
    openItem: openLibraryItemInViewer,
  };

  // ==================== BOOTSTRAP ====================
  function boot() {
    bindAndroidBack();
    bindActivityListeners();
    setupSscPracticeBar();
    setupBcomPhase4();
    mountLibraryScreen();
    suppressSyncModalForever();
    applyPermanentProfileLock();
    observeLoginUnlock();
    (function () {
      const ls = document.getElementById('loginScreen');
      if (ls && ls.classList.contains('hidden')) autoLinkOnDialerUnlock();
    })();
    observeNativeLists();
    loadServerContent();
    reconcileOta().then(function () { setTimeout(checkForInAppOtaUpdate, 3500); });
    refreshRoleGatedUi();
    refreshWatchBadges();
    renderSharedSummary(lastServerSummary);

    ['incomingCallModal', 'voiceCallOverlay', 'sdCompulsoryUpdateModal', 'lockOverlay', 'pinLockModal'].forEach(watchOverlayForAutoPause);

    sendPresenceHeartbeat();
    fetchSharedSummary();
    setInterval(sendPresenceHeartbeat, 45000);
    setInterval(flushAllSync, 20000);
    migrateOldPhoneItems().catch(function () {}).then(flushOutbox);
    setInterval(flushOutbox, 60000);
    window.addEventListener('online', flushOutbox);
    setInterval(loadServerContent, 60000);
    setInterval(loadPracticeData, 60000);
    setInterval(fetchSharedSummary, 60000);
    setInterval(refreshWatchBadges, 15000);

    window.addEventListener('online', function () {
      flushAllSync();
      sendPresenceHeartbeat();
      loadPracticeData();
    });
    reportHealthyBoot();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
