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

  // ==================== v20270118 UNIFIED SOUND + MIMI CAT MUTE CONTROLLER ====================
  const SD2_MUTE_KEY = 'sd2_sfx_muted_v1';
  let sd2AudioMuted = false;
  try { sd2AudioMuted = localStorage.getItem(SD2_MUTE_KEY) === '1'; } catch (_) {}
  const sd2TrackedAudioCtxs = [];

  (function installCatAndSfxAudioGuard() {
    try {
      const OrigAC = window.AudioContext || window.webkitAudioContext;
      if (typeof OrigAC === 'function' && !OrigAC.__sd2Wrapped) {
        const origResume = OrigAC.prototype && OrigAC.prototype.resume;
        if (origResume && !origResume.__sd2Wrapped) {
          OrigAC.prototype.resume = function () {
            if (sd2AudioMuted) return Promise.resolve();
            return origResume.apply(this, arguments);
          };
          OrigAC.prototype.resume.__sd2Wrapped = true;
        }
        const origOscStart = window.OscillatorNode && window.OscillatorNode.prototype && window.OscillatorNode.prototype.start;
        if (origOscStart && !origOscStart.__sd2Wrapped) {
          window.OscillatorNode.prototype.start = function () {
            if (sd2AudioMuted) {
              try { this.disconnect(); } catch (_) {}
              return;
            }
            return origOscStart.apply(this, arguments);
          };
          window.OscillatorNode.prototype.start.__sd2Wrapped = true;
        }
        const origBufStart = window.AudioBufferSourceNode && window.AudioBufferSourceNode.prototype && window.AudioBufferSourceNode.prototype.start;
        if (origBufStart && !origBufStart.__sd2Wrapped) {
          window.AudioBufferSourceNode.prototype.start = function () {
            if (sd2AudioMuted) {
              try { this.disconnect(); } catch (_) {}
              return;
            }
            return origBufStart.apply(this, arguments);
          };
          window.AudioBufferSourceNode.prototype.start.__sd2Wrapped = true;
        }
        const WrappedAC = function () {
          const ctx = new OrigAC();
          sd2TrackedAudioCtxs.push(ctx);
          if (sd2AudioMuted && typeof ctx.suspend === 'function') {
            try { ctx.suspend(); } catch (_) {}
          }
          return ctx;
        };
        WrappedAC.prototype = OrigAC.prototype;
        WrappedAC.__sd2Wrapped = true;
        if (window.AudioContext) window.AudioContext = WrappedAC;
        if (window.webkitAudioContext) window.webkitAudioContext = WrappedAC;
      }
    } catch (_) {}
  })();

  function applyUnifiedMuteState(muted) {
    sd2AudioMuted = !!muted;
    try { localStorage.setItem(SD2_MUTE_KEY, sd2AudioMuted ? '1' : '0'); } catch (_) {}
    sd2TrackedAudioCtxs.forEach(function (ctx) {
      try {
        if (sd2AudioMuted && typeof ctx.suspend === 'function') ctx.suspend();
        else if (!sd2AudioMuted && typeof ctx.resume === 'function') ctx.resume();
      } catch (_) {}
    });
    const btn = document.getElementById('muteSfxBtn');
    if (btn) {
      btn.setAttribute('aria-pressed', sd2AudioMuted ? 'true' : 'false');
      btn.title = sd2AudioMuted ? 'Unmute Sound & Mimi' : 'Mute Sound & Mimi';
      btn.innerHTML = sd2AudioMuted
        ? '<i data-lucide="volume-x" class="w-4 h-4 text-rose-400"></i>'
        : '<i data-lucide="volume-2" class="w-4 h-4"></i>';
      if (window.lucide && typeof window.lucide.createIcons === 'function') {
        try { window.lucide.createIcons(); } catch (_) {}
      }
    }
  }

  function bindUnifiedMuteButton() {
    const btn = document.getElementById('muteSfxBtn');
    if (!btn || btn.dataset.sd2MuteBound === '1') return;
    btn.dataset.sd2MuteBound = '1';
    if (sd2AudioMuted) {
      // Sync index.html's internal sfxMuted if previously muted
      setTimeout(function () { applyUnifiedMuteState(true); }, 60);
    }
    btn.addEventListener('click', function () {
      // Run right after index.html's own click handler toggles the icon
      setTimeout(function () {
        const iconMuted = btn.innerHTML.indexOf('volume-x') !== -1;
        const nextState = iconMuted ? true : !sd2AudioMuted;
        applyUnifiedMuteState(nextState);
      }, 0);
    });
  }

  const WORKER_ORIGIN = 'https://nameless-grass-57d2.abhishekhs445.workers.dev';
  const LEGACY_KEY = 'sd_ar_2026_9f4c8e2b7a1d603e5c9b4a2f8d1e7c3a';
  const STORE_KEY = 'studyduo_couple_world_v2';
  const WATCH_STORE_KEY = 'sd2_watch_v1';
  const PLAYLIST_STORE_KEY = 'sd2_playlist_v1';
  const DELETED_TOMBSTONE = '__SD2_DELETED__';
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

  function isBadLectureTitle(t) {
    const s = String(t || '').trim();
    if (!s || s.length <= 2) return true;
    if (/^[○oO✓✔▶►•●\-–—\s]+$/.test(s)) return true;
    if (/^\d{1,3}%$/.test(s)) return true;
    if (/^Unit\s+[IVX0-9A-B-]+$/i.test(s)) return true;
    if (/^(watch on youtube|watch|open|play|youtube)$/i.test(s)) return true;
    if (/^Lecture \([\w-]{11}\)$/.test(s)) return true;
    return false;
  }

  function extractCleanLectureTitle(card, a, parsed) {
    const direct = (a && (a.dataset.title || a.getAttribute('title'))) || '';
    if (!isBadLectureTitle(direct)) return direct.trim();
    if (card) {
      const selectors = [
        '.min-w-0 .font-game',
        '.min-w-0 .text-white',
        '.min-w-0 .font-bold',
        '.flex-1 .text-white',
        '.flex-1 .font-bold',
        'h3', 'h4', '.font-bold', '.text-white', '.truncate'
      ];
      for (let i = 0; i < selectors.length; i++) {
        const nodes = card.querySelectorAll(selectors[i]);
        for (let j = 0; j < nodes.length; j++) {
          const el = nodes[j];
          if (el.closest('button') || el.closest('.sd2-watch-pill')) continue;
          const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!isBadLectureTitle(txt) && txt.length >= 4) return txt;
        }
      }
    }
    const aTxt = a ? (a.textContent || '').replace(/\s+/g, ' ').trim() : '';
    if (!isBadLectureTitle(aTxt)) return aTxt;
    return (parsed && parsed.v) ? ('Lecture (' + parsed.v + ')') : 'StudyDuo Lecture';
  }

  function resolveLectureTitle(vid, rawTitle) {
    if (!isBadLectureTitle(rawTitle) && rawTitle !== vid) return String(rawTitle).trim();
    if (!vid) return 'StudyDuo Lecture';
    try {
      const links = document.querySelectorAll('a[href*="youtu"]');
      for (let i = 0; i < links.length; i++) {
        const p = parseYouTubeUrl(links[i].href);
        if (p && p.v === vid) {
          const card = links[i].closest('.rbx-card, [data-vid], li, .rounded-2xl, .rounded-xl');
          const found = extractCleanLectureTitle(card, links[i], p);
          if (!isBadLectureTitle(found) && found !== ('Lecture (' + vid + ')')) return found;
        }
      }
    } catch (_) {}
    return !isBadLectureTitle(rawTitle) ? String(rawTitle).trim() : ('Lecture (' + vid + ')');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function apiFetch(path, method, body, timeoutMs) {
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : 12000;
    const timer = ac ? setTimeout(function () { try { ac.abort(); } catch (_) {} }, ms) : null;
    const opts = {
      method: method || 'GET',
      cache: 'no-store',
      headers: {
        'X-StudyDuo-User': detectUser(),
        'X-StudyDuo-Key': LEGACY_KEY,
      },
    };
    if (ac) opts.signal = ac.signal;
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(WORKER_ORIGIN + path, opts)
      .then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) return Object.assign({}, (data && typeof data === 'object') ? data : {}, { ok: false, status: res.status });
          if (data && typeof data === 'object') {
            if (typeof data.ok === 'undefined') data.ok = true;
            data.status = res.status;
            return data;
          }
          return { ok: true, status: res.status, data: data };
        }).catch(function () { return { ok: false, status: res.status }; });
      })
      .catch(function (err) {
        return { ok: false, status: 0, error: String(err && err.message || 'network') };
      })
      .finally(function () {
        if (timer) clearTimeout(timer);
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
      const validList = /^[\w-]{10,64}$/.test(list) ? list : '';
      if (!validV && !validList) return null;
      return { v: validV, list: validList, href: href };
    } catch (_) {
      return null;
    }
  }


  function loadPlaylistStore() {
    try {
      const raw = localStorage.getItem(PLAYLIST_STORE_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return (obj && typeof obj === 'object') ? obj : {};
    } catch (_) { return {}; }
  }

  function savePlaylistStore(store) {
    try { localStorage.setItem(PLAYLIST_STORE_KEY, JSON.stringify(store)); } catch (_) {}
  }

  function recordPlaylistProgress(listId, vid, rec, meta) {
    if (!listId || !vid) return null;
    const ps = loadPlaylistStore();
    if (!ps[listId]) ps[listId] = { videos: {}, total: 0, updatedAtMs: Date.now() };
    const entry = ps[listId];
    if (!entry.videos || typeof entry.videos !== 'object') entry.videos = {};
    const prev = entry.videos[vid] || { real: 0, pct: 0, dur: 0, done: false };
    const nextReal = Math.max(Number(prev.real) || 0, Math.round(Number(rec && rec.real) || 0));
    const nextPct = Math.max(Number(prev.pct) || 0, Math.round(Number(rec && rec.pct) || 0));
    const nextDur = Math.max(Number(prev.dur) || 0, Math.round(Number(rec && rec.dur) || 0));
    entry.videos[vid] = {
      real: nextReal,
      pct: nextPct,
      dur: nextDur,
      done: nextPct >= 85,
      lastAtMs: Date.now(),
    };
    if (meta && Array.isArray(meta.playlist) && meta.playlist.length > 0) {
      entry.total = meta.playlist.length;
    } else if (meta && Number(meta.playlistLen) > 0) {
      entry.total = Math.max(Number(entry.total) || 0, Number(meta.playlistLen));
    }
    entry.updatedAtMs = Date.now();
    savePlaylistStore(ps);
    return getPlaylistStats(listId, ps);
  }

  function getPlaylistStats(listId, storeOpt) {
    if (!listId) return null;
    const ps = storeOpt || loadPlaylistStore();
    const entry = ps[listId];
    if (!entry) return null;
    const videosMap = (entry.videos && typeof entry.videos === 'object') ? entry.videos : {};
    const itemsArr = Array.isArray(entry.items) ? entry.items : [];
    const allVids = Array.from(new Set(itemsArr.map(function (x) { return x.v; }).concat(Object.keys(videosMap))));
    if (!allVids.length) return null;

    const ws = loadWatchStore();
    const watchByVid = {};
    Object.keys(ws).forEach(function (d) {
      const dm = ws[d] || {};
      Object.keys(dm).forEach(function (vid) {
        const r = dm[vid] || {};
        if (!watchByVid[vid]) watchByVid[vid] = { real: 0, pct: 0 };
        watchByVid[vid].real += Number(r.real) || 0;
        watchByVid[vid].pct = Math.max(watchByVid[vid].pct, Number(r.pct) || 0);
      });
    });

    let totalReal = 0;
    let doneCount = 0;
    let watchedCount = 0;
    let sumPct = 0;
    allVids.forEach(function (v) {
      const r = videosMap[v] || {};
      const w = watchByVid[v] || { real: 0, pct: 0 };
      const real = Math.max(Number(r.real) || 0, w.real);
      const pct = Math.min(100, Math.max(Number(r.pct) || 0, w.pct));
      const isDone = (r.manualDone === true) || (r.manualDone !== false && (r.done || pct >= 85));
      totalReal += real;
      if (real > 0 || pct > 0 || isDone) watchedCount++;
      if (isDone) doneCount++;
      sumPct += isDone ? 100 : pct;
    });
    const knownTotal = Math.max(Number(entry.total) || 0, itemsArr.length, allVids.length);
    const overallPct = knownTotal > 0 ? Math.min(100, Math.round(sumPct / knownTotal)) : 0;
    return {
      watched: watchedCount,
      done: doneCount,
      total: knownTotal,
      knownTotal: knownTotal,
      real: totalReal,
      pct: overallPct,
    };
  }

  function parseYoutubePlaylistXml(xmlText) {
    if (!xmlText || typeof xmlText !== 'string') return [];
    const items = [];
    const seen = new Set();
    const entryRe = /<entry>([\s\S]*?)<\/entry>/gi;
    let m;
    while ((m = entryRe.exec(xmlText)) !== null) {
      const block = m[1];
      const vidM = block.match(/<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/i);
      const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
      if (vidM && vidM[1] && !seen.has(vidM[1])) {
        seen.add(vidM[1]);
        const rawT = titleM ? titleM[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
          .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim()
          : ('Video #' + (items.length + 1));
        items.push({ v: vidM[1], title: rawT });
      }
    }
    return items;
  }

  function fetchPlaylistVideosFromWeb(listId) {
    const feedUrl = 'https://www.youtube.com/feeds/videos.xml?playlist_id=' + encodeURIComponent(listId);
    const candidates = [
      feedUrl,
      'https://api.allorigins.win/raw?url=' + encodeURIComponent(feedUrl),
      'https://corsproxy.io/?' + encodeURIComponent(feedUrl),
    ];
    let chain = Promise.reject(new Error('start'));
    candidates.forEach(function (url) {
      chain = chain.catch(function () {
        const ac = typeof AbortController === 'function' ? new AbortController() : null;
        const tid = ac ? setTimeout(function () { try { ac.abort(); } catch (_) {} }, 7500) : null;
        return fetch(url, ac ? { signal: ac.signal } : undefined)
          .then(function (r) { if (!r.ok) throw new Error('HTTP'); return r.text(); })
          .then(function (txt) {
            const parsed = parseYoutubePlaylistXml(txt);
            if (!parsed.length) throw new Error('EMPTY');
            return parsed;
          })
          .finally(function () { if (tid) clearTimeout(tid); });
      });
    });
    return chain;
  }

  let activePlaylistModalState = null;

  function ensurePlaylistModal() {
    let mod = document.getElementById('sd2PlaylistModal');
    if (mod) return mod;
    mod = document.createElement('div');
    mod.id = 'sd2PlaylistModal';
    mod.className = 'sd2-modal-backdrop';
    mod.innerHTML =
      '<div class="sd2-modal-box" style="max-width:520px;max-height:86vh;display:flex;flex-direction:column;gap:10px;">' +
      '  <div class="sd2-modal-head" style="margin-bottom:0;">' +
      '    <div style="min-width:0;flex:1;">' +
      '      <div id="sd2PlModalTitle" style="font-size:14px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Playlist</div>' +
      '      <div id="sd2PlModalStats" style="font-size:11px;font-weight:700;color:#93c5fd;margin-top:2px;">Loading videos...</div>' +
      '    </div>' +
      '    <button type="button" id="sd2PlCloseBtn" class="sd2-pbtn sd2-pbtn-close">✕</button>' +
      '  </div>' +
      '  <div class="sd2-watch-track" style="height:8px;"><div id="sd2PlProgressFill" class="sd2-watch-fill" style="width:0%"></div></div>' +
      '  <div style="display:flex;flex-wrap:wrap;gap:6px;">' +
      '    <button type="button" id="sd2PlResumeBtn" class="sd2-smart-btn" style="flex:1;min-width:130px;">▶ Resume Next</button>' +
      '    <button type="button" id="sd2PlPlayAllBtn" class="sd2-add-btn" style="flex:1;min-width:130px;background:#1e293b;border:1px solid rgba(148,163,184,0.3);">📺 Play Full Playlist</button>' +
      '    <button type="button" id="sd2PlRefreshBtn" class="sd2-add-btn" style="padding:6px 10px;background:#0f172a;border:1px solid rgba(148,163,184,0.28);">↻</button>' +
      '  </div>' +
      '  <div id="sd2PlVideoList" style="overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:7px;padding-right:2px;-webkit-overflow-scrolling:touch;"></div>' +
      '</div>';
    document.body.appendChild(mod);
    mod.addEventListener('click', function (e) { if (e.target === mod) mod.classList.remove('sd2-show'); });
    document.getElementById('sd2PlCloseBtn').addEventListener('click', function () { mod.classList.remove('sd2-show'); });
    return mod;
  }

  function renderPlaylistModalBody() {
    if (!activePlaylistModalState) return;
    const listId = activePlaylistModalState.list;
    const title = activePlaylistModalState.title;
    const ps = loadPlaylistStore();
    const entry = ps[listId] || { items: [], videos: {}, total: 0 };
    const itemsArr = Array.isArray(entry.items) ? entry.items.slice() : [];
    const videosMap = (entry.videos && typeof entry.videos === 'object') ? entry.videos : {};

    const knownSet = new Set(itemsArr.map(function (x) { return x.v; }));
    Object.keys(videosMap).forEach(function (v) {
      if (!knownSet.has(v)) {
        knownSet.add(v);
        itemsArr.push({ v: v, title: resolveLectureTitle(v, videosMap[v].title || ('Video ' + (itemsArr.length + 1))) });
      }
    });

    const stats = getPlaylistStats(listId, ps) || { done: 0, watched: 0, total: itemsArr.length, real: 0, pct: 0 };
    const titleElM = document.getElementById('sd2PlModalTitle');
    const statsElM = document.getElementById('sd2PlModalStats');
    const fillElM = document.getElementById('sd2PlProgressFill');
    const listElM = document.getElementById('sd2PlVideoList');
    if (titleElM) titleElM.textContent = '📋 ' + title;
    if (statsElM) {
      statsElM.textContent = itemsArr.length > 0
        ? (stats.done + ' / ' + Math.max(stats.total, itemsArr.length) + ' videos completed (' + stats.pct + '%) • Watched: ' + fmtDur(stats.real))
        : (activePlaylistModalState.loading ? 'Fetching all videos in this playlist...' : 'Tap "Play Full Playlist" — every video you watch tracks automatically here');
    }
    if (fillElM) fillElM.style.width = Math.min(100, stats.pct) + '%';
    if (!listElM) return;

    if (!itemsArr.length) {
      listElM.innerHTML = activePlaylistModalState.loading
        ? '<div class="rbx-card p-4 text-center text-xs text-slate-300">🔍 Loading playlist videos...</div>'
        : '<div class="rbx-card p-4 text-center text-xs text-slate-300">Could not fetch playlist list directly right now. Tap <strong>📺 Play Full Playlist</strong> above — every video you play will appear & track here automatically!</div>';
      return;
    }

    const ws = loadWatchStore();
    const watchByVid = {};
    Object.keys(ws).forEach(function (d) {
      const dm = ws[d] || {};
      Object.keys(dm).forEach(function (vid) {
        const r = dm[vid] || {};
        if (!watchByVid[vid]) watchByVid[vid] = { real: 0, pct: 0 };
        watchByVid[vid].real += Number(r.real) || 0;
        watchByVid[vid].pct = Math.max(watchByVid[vid].pct, Number(r.pct) || 0);
      });
    });

    listElM.innerHTML = itemsArr.map(function (it, idx) {
      const vr = videosMap[it.v] || {};
      const w = watchByVid[it.v] || { real: 0, pct: 0 };
      const real = Math.max(Number(vr.real) || 0, w.real);
      const pct = Math.min(100, Math.max(Number(vr.pct) || 0, w.pct));
      const isDone = (vr.manualDone === true) || (vr.manualDone !== false && (vr.done || pct >= 85));
      return (
        '<div class="sd2-pl-row ' + (isDone ? 'sd2-pl-done' : '') + '">' +
        '  <button type="button" class="sd2-pl-chk" data-pl-chk="' + escapeHtml(it.v) + '" title="Mark Completed">' + (isDone ? '✓' : (idx + 1)) + '</button>' +
        '  <div class="sd2-pl-info">' +
        '    <div class="sd2-pl-title">' + escapeHtml(it.title || ('Video #' + (idx + 1))) + '</div>' +
        '    <div class="sd2-pl-meta">' +
        '      <span>' + (isDone ? '✓ Completed' : (real > 0 ? (fmtDur(real) + ' • ' + pct + '%') : 'Not started')) + '</span>' +
        '    </div>' +
        '    <div class="sd2-watch-track" style="height:4px;margin-top:4px;"><div class="sd2-watch-fill" style="width:' + (isDone ? 100 : pct) + '%"></div></div>' +
        '  </div>' +
        '  <button type="button" class="sd2-pl-play" data-pl-play="' + escapeHtml(it.v) + '" data-pl-t="' + escapeHtml(it.title || '') + '">▶ Play</button>' +
        '</div>'
      );
    }).join('');

    if (!listElM.dataset.sd2PlBound) {
      listElM.dataset.sd2PlBound = '1';
      listElM.addEventListener('click', function (e) {
        if (!activePlaylistModalState) return;
        const chk = e.target && e.target.closest ? e.target.closest('[data-pl-chk]') : null;
        if (chk) {
          const vid = chk.dataset.plChk;
          const curPs = loadPlaylistStore();
          const lid = activePlaylistModalState.list;
          if (!curPs[lid]) curPs[lid] = { items: [], videos: {}, total: 0 };
          if (!curPs[lid].videos) curPs[lid].videos = {};
          const prev = curPs[lid].videos[vid] || { real: 0, pct: 0, dur: 0, done: false };
          const nowDone = !((prev.manualDone === true) || (prev.manualDone !== false && (prev.done || (prev.pct || 0) >= 85)));
          prev.manualDone = nowDone;
          prev.done = nowDone;
          if (nowDone && (prev.pct || 0) < 100) prev.pct = 100;
          if (!nowDone) prev.pct = Math.min(prev.pct || 0, 80);
          prev.lastAtMs = Date.now();
          curPs[lid].videos[vid] = prev;
          savePlaylistStore(curPs);
          // Mirror playlist completion to sd2_watch_v1 so partner sees real-time progress
          try {
            const wsSync = loadWatchStore();
            const td = istDateStr(0);
            if (!wsSync[td]) wsSync[td] = {};
            const ex = wsSync[td][vid] || { title: resolveLectureTitle(vid, ''), real: 0, dur: 0, pct: 0, segs: [], openedAtMs: Date.now() };
            const foundItem = (curPs[lid].items || []).find(function (x) { return x.v === vid; });
            if (foundItem && foundItem.title) ex.title = foundItem.title;
            ex.pct = nowDone ? 100 : Math.min(Number(ex.pct) || 0, 80);
            ex.real = Math.max(Number(ex.real) || 0, nowDone ? 60 : 0);
            ex.lastAtMs = Date.now();
            ex.dirty = true;
            wsSync[td][vid] = ex;
            saveWatchStore(wsSync);
            enqueueEvent('lecture', getCurrentTabName(), (nowDone ? 'Completed: ' : 'Unchecked: ') + (ex.title || vid));
            scheduleFastPush();
          } catch (_) {}
          renderPlaylistModalBody();
          refreshWatchBadges();
          return;
        }
        const playBtn = e.target && e.target.closest ? e.target.closest('[data-pl-play]') : null;
        if (playBtn) {
          const vid = playBtn.dataset.plPlay;
          const vTitle = playBtn.dataset.plT || activePlaylistModalState.title;
          const lid = activePlaylistModalState.list;
          const mod = document.getElementById('sd2PlaylistModal');
          if (mod) mod.classList.remove('sd2-show');
          openPlayer({ v: vid, list: lid, href: 'https://www.youtube.com/watch?v=' + vid + '&list=' + lid }, vTitle);
        }
      });
    }
  }

  function openPlaylistModal(parsed, title) {
    if (!parsed || !parsed.list) {
      openPlayer(parsed, title);
      return;
    }
    const mod = ensurePlaylistModal();
    const listId = parsed.list;
    const plTitle = (title || 'YouTube Playlist').trim();
    const ps = loadPlaylistStore();
    const hasCached = !!(ps[listId] && Array.isArray(ps[listId].items) && ps[listId].items.length > 0);
    activePlaylistModalState = {
      list: listId,
      v: parsed.v || '',
      href: parsed.href || ('https://www.youtube.com/playlist?list=' + listId),
      title: plTitle,
      loading: !hasCached,
    };

    const resumeBtn = document.getElementById('sd2PlResumeBtn');
    const playAllBtn = document.getElementById('sd2PlPlayAllBtn');
    const refreshBtn = document.getElementById('sd2PlRefreshBtn');

    const doFetch = function () {
      if (!activePlaylistModalState || activePlaylistModalState.list !== listId) return;
      activePlaylistModalState.loading = true;
      renderPlaylistModalBody();
      fetchPlaylistVideosFromWeb(listId)
        .then(function (fetchedItems) {
          const curPs = loadPlaylistStore();
          if (!curPs[listId]) curPs[listId] = { items: [], videos: {}, total: 0 };
          curPs[listId].items = fetchedItems;
          curPs[listId].total = Math.max(Number(curPs[listId].total) || 0, fetchedItems.length);
          curPs[listId].updatedAtMs = Date.now();
          savePlaylistStore(curPs);
          if (activePlaylistModalState && activePlaylistModalState.list === listId) {
            activePlaylistModalState.loading = false;
            renderPlaylistModalBody();
          }
          refreshWatchBadges();
        })
        .catch(function () {
          if (activePlaylistModalState && activePlaylistModalState.list === listId) {
            activePlaylistModalState.loading = false;
            renderPlaylistModalBody();
          }
        });
    };

    if (resumeBtn) {
      resumeBtn.onclick = function () {
        const curPs = loadPlaylistStore();
        const entry = curPs[listId] || { items: [], videos: {} };
        const items = Array.isArray(entry.items) ? entry.items : [];
        const vMap = entry.videos || {};
        const nextVid = items.find(function (it) {
          const r = vMap[it.v] || {};
          return !((r.manualDone === true) || (r.manualDone !== false && (r.done || (r.pct || 0) >= 85)));
        }) || items[0];
        mod.classList.remove('sd2-show');
        if (nextVid && nextVid.v) {
          openPlayer({ v: nextVid.v, list: listId, href: 'https://www.youtube.com/watch?v=' + nextVid.v + '&list=' + listId }, nextVid.title || plTitle);
        } else {
          openPlayer(parsed, plTitle);
        }
      };
    }
    if (playAllBtn) {
      playAllBtn.onclick = function () {
        mod.classList.remove('sd2-show');
        openPlayer(parsed, plTitle);
      };
    }
    if (refreshBtn) {
      refreshBtn.onclick = doFetch;
    }

    renderPlaylistModalBody();
    mod.classList.add('sd2-show');
    if (!hasCached || !ps[listId].updatedAtMs || (Date.now() - ps[listId].updatedAtMs) > 3600000) {
      doFetch();
    }
  }

  function packPracticeDetails(item) {
    const clean = String((item && item.details) || '').replace(/\s*\[\[sd2:[^\]]*\]\]/g, '').trim();
    const cat = (item && item.category) ? String(item.category).trim().slice(0, 12) : '';
    const ch = (item && item.chapter) ? String(item.chapter).trim().slice(0, 48) : '';
    if (!cat && !ch) return clean.slice(0, 120);
    const tag = '[[sd2:' + cat + '|' + ch + ']]';
    const maxClean = Math.max(0, 120 - tag.length - (clean ? 1 : 0));
    return (clean ? (clean.slice(0, maxClean) + ' ') : '') + tag;
  }

  function unpackPracticeItem(p) {
    if (!p || typeof p !== 'object') return p;
    const d = String(p.details || '');
    const m = d.match(/\[\[sd2:([^|\]]*)\|([^\]]*)\]\]/);
    if (!m) return p;
    const copy = Object.assign({}, p);
    copy.details = d.replace(/\s*\[\[sd2:[^\]]*\]\]/g, '').trim();
    if (!copy.category && m[1]) copy.category = m[1].trim();
    if (!copy.chapter && m[2]) copy.chapter = m[2].trim();
    return copy;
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
    const cleanT = !isBadLectureTitle(title) ? String(title).trim() : '';
    const nowMs = Date.now();
    if (!store[date][vid]) {
      store[date][vid] = {
        title: cleanT || resolveLectureTitle(vid, title),
        real: 0,
        cov: {},
        dur: 0,
        pct: 0,
        openedAtMs: nowMs,
        lastAtMs: nowMs,
        dirty: true,
      };
    } else {
      if (cleanT && (isBadLectureTitle(store[date][vid].title) || store[date][vid].title === vid)) {
        store[date][vid].title = cleanT;
      }
      if (!store[date][vid].openedAtMs) store[date][vid].openedAtMs = nowMs;
      store[date][vid].lastAtMs = nowMs;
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

  let fastPushTimer = null;
  function scheduleFastPush(delayMs) {
    if (!navigator.onLine) return;
    clearTimeout(fastPushTimer);
    fastPushTimer = setTimeout(function () {
      flushAllSync();
    }, Number(delayMs) >= 0 ? Number(delayMs) : 300);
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
    scheduleFastPush(300);
  }

  function getCurrentTabName() {
    const active = document.querySelector('.dock-item.active');
    if (active) return (active.textContent || '').trim() || active.dataset.nav || 'Lobby';
    return 'Lobby';
  }

  let flushing = false;
  let flushStartedAt = 0;
  let flushNeedMore = false;
  function flushAllSync() {
    if (!navigator.onLine) return Promise.resolve(false);
    if (flushing) {
      // Deadlock watchdog: release if stuck > 15s
      if (Date.now() - flushStartedAt < 15000) {
        flushNeedMore = true;
        return Promise.resolve(false);
      }
    }
    flushing = true;
    flushStartedAt = Date.now();
    flushNeedMore = false;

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
            title: resolveLectureTitle(vid, rec.title),
            realSec: Math.round(rec.real || 0),
            coveredSec: coveredSeconds(rec),
            coveragePct: rec.pct || 0,
            openedAtMs: rec.openedAtMs || rec.lastAtMs || Date.now(),
            lastAtMs: rec.lastAtMs || Date.now(),
          });
        }
      });
    });

    const jobs = [];
    let sentMoreEvents = false;
    let sentMoreWatch = false;
    if (q.length > 0) {
      const batch = q.slice(0, 40);
      if (q.length > 40) sentMoreEvents = true;
      jobs.push(
        apiFetch('/v2/events', 'POST', { events: batch }).then(function (r) {
          if (r && r.ok) {
            const cur = loadQueue();
            const sentIds = new Set(batch.map(function (x) { return x.eventId; }));
            saveQueue(cur.filter(function (x) { return !sentIds.has(x.eventId); }));
            return true;
          }
          sentMoreEvents = false;
          return false;
        }).catch(function () { sentMoreEvents = false; return false; })
      );
    }

    if (dirtyWatch.length > 0) {
      const wBatch = dirtyWatch.slice(0, 30);
      if (dirtyWatch.length > 30) sentMoreWatch = true;
      jobs.push(
        apiFetch('/v2/watch', 'POST', { items: wBatch }).then(function (r) {
          if (r && r.ok) {
            const latest = loadWatchStore();
            wBatch.forEach(function (it) {
              const curRec = latest[it.date] && latest[it.date][it.videoId];
              if (curRec && (Number(curRec.lastAtMs) || 0) <= (Number(it.lastAtMs) || 0)) {
                curRec.dirty = false;
              }
            });
            saveWatchStore(latest);
            return true;
          }
          sentMoreWatch = false;
          return false;
        }).catch(function () { sentMoreWatch = false; return false; })
      );
    }

    return Promise.all(jobs).then(function (results) {
      return results.every(Boolean);
    }).finally(function () {
      flushing = false;
      if (sentMoreEvents || sentMoreWatch || flushNeedMore) {
        flushNeedMore = false;
        setTimeout(flushAllSync, 150);
      }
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
      '  <iframe id="sd2PlayerFrame" allow="autoplay; encrypted-media; fullscreen; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>' +
      '  <div id="sd2PlayerLoading"><span id="sd2PlayerLoadMsg">Loading video...</span><div id="sd2PlayerLoadBtns" class="sd2-load-actions" style="display:none;"><button type="button" id="sd2RetryPlayerBtn">↻ Retry</button><a id="sd2LoadExtLink" href="#" target="_blank" rel="noopener" data-sd2-bypass="1">Open in YouTube ↗</a></div></div>' +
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
    const retryPBtn = document.getElementById('sd2RetryPlayerBtn');
    if (retryPBtn) retryPBtn.addEventListener('click', function () {
      if (!activeMedia || !frameEl) return;
      const q = (activeMedia.v && activeMedia.list) ? ('v=' + encodeURIComponent(activeMedia.v) + '&list=' + encodeURIComponent(activeMedia.list)) : (activeMedia.v ? ('v=' + encodeURIComponent(activeMedia.v)) : ('list=' + encodeURIComponent(activeMedia.list)));
      showPlayerLoading(activeMedia.href);
      frameEl.src = WORKER_ORIGIN + '/player?' + q + '&r=' + Date.now();
    });
    if (frameEl) frameEl.addEventListener('load', function () {
      if (frameEl.src && frameEl.src !== 'about:blank') {
        setTimeout(hidePlayerLoading, 600);
      }
    });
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
    hidePlayerLoading();
    const store = loadWatchStore();
    const today = istDateStr(0);
    const rec = getWatchRec(store, today, m.vid, activeMedia.title);
    onTick(m, rec);
    if (m.d > 0) {
      rec.dur = m.d;
      rec.pct = coverage(rec, m.d);
    }
    saveWatchStore(store);
    let plInfo = null;
    if (activeMedia.list) {
      plInfo = recordPlaylistProgress(activeMedia.list, m.vid, rec, m);
      if (activePlaylistModalState && activePlaylistModalState.list === activeMedia.list) renderPlaylistModalBody();
    }
    if (statsEl) {
      if (plInfo) {
        const plTxt = plInfo.total > 0
          ? ('Playlist: ' + plInfo.done + '/' + plInfo.total + ' (' + plInfo.pct + '%)')
          : ('Playlist: ' + plInfo.watched + ' vid' + (plInfo.watched > 1 ? 's' : '') + ' • ' + fmtDur(plInfo.real));
        statsEl.textContent = 'Real: ' + fmtDur(rec.real) + ' (' + (rec.pct || 0) + '%) • ' + plTxt;
      } else {
        statsEl.textContent = 'Real: ' + fmtDur(rec.real) + ' • Covered: ' + (rec.pct || 0) + '%';
      }
    }
    refreshWatchBadges();
    renderSharedSummary(lastServerSummary);
  }
  window.__sd2ApplyTick = applyTick;

  let playerLoadTimer = null;
  function showPlayerLoading(href) {
    const ov = document.getElementById('sd2PlayerLoading');
    const msg = document.getElementById('sd2PlayerLoadMsg');
    const btns = document.getElementById('sd2PlayerLoadBtns');
    const ext = document.getElementById('sd2LoadExtLink');
    if (playerLoadTimer) { clearTimeout(playerLoadTimer); playerLoadTimer = null; }
    if (!ov) return;
    if (msg) msg.textContent = 'Loading video...';
    if (btns) btns.style.display = 'none';
    if (ext && href) ext.href = href;
    ov.classList.add('sd2-show');
    playerLoadTimer = setTimeout(function () {
      if (msg) msg.textContent = 'Taking longer than usual...';
      if (btns) btns.style.display = 'flex';
    }, 8000);
  }
  function hidePlayerLoading() {
    if (playerLoadTimer) { clearTimeout(playerLoadTimer); playerLoadTimer = null; }
    const ov = document.getElementById('sd2PlayerLoading');
    if (ov) ov.classList.remove('sd2-show');
  }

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
      const q = (parsed.v && parsed.list) ? ('v=' + encodeURIComponent(parsed.v) + '&list=' + encodeURIComponent(parsed.list)) : (parsed.v ? ('v=' + encodeURIComponent(parsed.v)) : ('list=' + encodeURIComponent(parsed.list)));
      showPlayerLoading(activeMedia.href);
      frameEl.src = WORKER_ORIGIN + '/player?' + q;
    }

    titleEl.textContent = activeMedia.title;
    hiddenTitleEl.textContent = activeMedia.title;
    extLinkEl.href = activeMedia.href;
    errEl.classList.remove('sd2-show');

    if (parsed.v) {
      const store = loadWatchStore();
      const today = istDateStr(0);
      const rec = getWatchRec(store, today, parsed.v, activeMedia.title);
      rec.openedAtMs = Date.now();
      rec.lastAtMs = Date.now();
      rec.dirty = true;
      saveWatchStore(store);
      statsEl.textContent = 'Real: ' + fmtDur(rec.real) + ' • Covered: ' + (rec.pct || 0) + '%';
      renderSharedSummary(lastServerSummary);
      flushAllSync();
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
      document.documentElement.classList.remove('sd2-fs-active');
    document.body.classList.remove('sd2-fs-active');
      clearFullscreenInlineStyles();
      return;
    }
    document.documentElement.classList.add('sd2-fs-active');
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
    document.documentElement.classList.remove('sd2-fs-active');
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
    document.documentElement.classList.add('sd2-fs-active');
    document.body.classList.add('sd2-fs-active');
    if (fullBtnEl) fullBtnEl.textContent = '⤢ Exit';
    // On native APK, rotate hardware screen to landscape and request fullscreen on the player iframe
    // without calling syncLandscapeRotation's portrait exitFullscreen() killer.
    if (hasNativeLandscape()) {
      nativeFsEntered = true;
      try {
        window.StudyDuoNative.setLandscape(true);
        setTimeout(function () {
          if (dockEl && isFullscreen) {
            dockEl.classList.remove('sd2-landscape-rot');
            clearFullscreenInlineStyles();
            dockEl.style.setProperty('inset', '0', 'important');
            dockEl.style.setProperty('width', '100%', 'important');
            dockEl.style.setProperty('height', '100%', 'important');
          }
          try { window.dispatchEvent(new Event('resize')); } catch (_) {}
        }, 120);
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
          document.documentElement.classList.add('sd2-fs-active');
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
    hidePlayerLoading(); if (frameEl) frameEl.src = 'about:blank';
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
    const title = extractCleanLectureTitle(card, a, parsed);
    if (parsed.list) openPlaylistModal(parsed, title);
    else openPlayer(parsed, title);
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

  // index.html owns the Android back button and calls closeTop(); extend it instead of
  // adding a second listener, which ran at the same time and could exit the app.
  function closeSd2Layer() {
    const ota = document.getElementById('sd2OtaModal');
    if (ota && ota.classList.contains('sd2-show')) return true;
    const viewer = document.getElementById('sd2FileViewer');
    if (viewer) { viewer.remove(); return true; }
    const open = Array.from(document.querySelectorAll('[id^="sd2"][id$="Modal"].sd2-show')).pop();
    if (open) { open.classList.remove('sd2-show'); return true; }
    if (isFullscreen) { exitFullscreen(); return true; }
    return false;
  }

  function bindAndroidBack() {
    const original = window.closeTop;
    if (typeof original !== 'function') return;
    window.closeTop = function () {
      if (closeSd2Layer()) return true;
      // Closed sd2 modals stay in the page; stop the original treating them as open.
      const closed = Array.from(document.querySelectorAll('[id^="sd2"][id$="Modal"]:not(.hidden)'));
      closed.forEach(function (m) { m.classList.add('hidden'); });
      const handled = original();
      closed.forEach(function (m) { m.classList.remove('hidden'); });
      if (handled) return true;
      if (isDockOpen) { closePlayer(); return true; }
      return isLibraryVisible() && libraryGoUp();
    };
  }

  // Nothing of ours may stay on top of, or keep playing behind, the lock screen.
  function watchAppLock() {
    const shell = document.getElementById('appShell');
    if (!shell) return;
    new MutationObserver(function () {
      if (!shell.classList.contains('hidden')) return;
      ['sd2FileViewer'].forEach(function (id) { const el = document.getElementById(id); if (el) el.remove(); });
      document.querySelectorAll('[id^="sd2"][id$="Modal"].sd2-show').forEach(function (m) { if (m.id !== 'sd2OtaModal') m.classList.remove('sd2-show'); });
      if (isFullscreen) exitFullscreen();
      if (isDockOpen) closePlayer();
    }).observe(shell, { attributes: true, attributeFilter: ['class'] });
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

    const plStore = loadPlaylistStore();
    document.querySelectorAll('a[href*="youtu"]').forEach(function (a) {
      if (a.dataset.sd2Bypass === '1') return;
      const parsed = parseYouTubeUrl(a.href);
      if (!parsed) return;

      let keyAttr = '';
      let labelText = '';
      let fillPct = 0;
      let sig = '';

      if (parsed.list) {
        const pl = getPlaylistStats(parsed.list, plStore);
        if (!pl || (pl.real < 1 && pl.watched === 0)) return;
        keyAttr = 'pl_' + parsed.list;
        fillPct = pl.pct;
        labelText = pl.total > 0
          ? ('🎬 ' + pl.done + '/' + pl.total + ' done (' + pl.pct + '% • ' + fmtDur(pl.real) + ')')
          : ('🎬 ' + pl.watched + ' vid' + (pl.watched > 1 ? 's' : '') + ' (' + pl.pct + '% • ' + fmtDur(pl.real) + ')');
        sig = 'pl:' + pl.done + ':' + pl.watched + ':' + pl.total + ':' + pl.real + ':' + pl.pct;
      } else if (parsed.v && byVid[parsed.v]) {
        const info = byVid[parsed.v];
        if (info.real < 1 && info.pct === 0) return;
        keyAttr = parsed.v;
        fillPct = info.pct;
        labelText = '✓ ' + fmtDur(info.real) + ' (' + info.pct + '%)';
        sig = info.real + ':' + info.pct;
      } else {
        return;
      }

      const card = (a.parentElement && a.parentElement.closest('.rbx-card, .rounded-2xl, .rounded-xl')) || a.parentElement;
      if (!card) return;
      const textCol = card.querySelector('.min-w-0, .flex-1') || card;
      let pill = card.querySelector('.sd2-watch-pill[data-vid="' + keyAttr + '"]');
      if (!pill) {
        pill = document.createElement('div');
        pill.className = 'sd2-watch-pill sd2-watch-pill-inline';
        pill.dataset.vid = keyAttr;
        textCol.appendChild(pill);
      } else if (pill.parentElement !== textCol) {
        pill.classList.add('sd2-watch-pill-inline');
        textCol.appendChild(pill);
      }
      if (pill.dataset.sd2Sig !== sig) {
        pill.dataset.sd2Sig = sig;
        pill.innerHTML =
          '<span>' + escapeHtml(labelText) + '</span>' +
          '<div class="sd2-watch-track"><div class="sd2-watch-fill" style="width:' + Math.min(100, fillPct) + '%"></div></div>';
      }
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
      const dayItems = [];
      Object.keys(dayMap).forEach(function (vid) {
        const r = dayMap[vid];
        if (!r) return;
        const sec = Number(r.realSec !== undefined ? r.realSec : r.real) || 0;
        const pct = Number(r.coveragePct !== undefined ? r.coveragePct : r.pct) || 0;
        const openedAtMs = Number(r.openedAtMs || r.lastAtMs || r.updatedAtMs || r.ts || 0) || 0;
        if (sec > 0 || pct > 0 || openedAtMs > 0) {
          dayItems.push({
            date: date,
            vid: vid,
            title: resolveLectureTitle(vid, r.title),
            sec: sec,
            pct: pct,
            openedAtMs: openedAtMs,
          });
        }
      });
      dayItems.sort(function (a, b) { return (b.openedAtMs || 0) - (a.openedAtMs || 0); });
      dayItems.forEach(function (x) { list.push(x); });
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

  let lastCatalogIndexMs = 0;
  function indexCatalogVideos(force) {
    const now = Date.now();
    if (!force && lastCatalogIndexMs && (now - lastCatalogIndexMs) < 30000 && (catalogVids.ssc.size > 0 || catalogVids.bcom.size > 0)) {
      return;
    }
    lastCatalogIndexMs = now;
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
            '  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
            '    <span style="font-weight:700;color:#fff;font-size:11.5px;line-height:1.3;flex:1;min-width:0;word-break:break-word;">' + escapeHtml(it.title) + '</span>' +
            '    <span style="color:#f472b6;font-weight:800;white-space:nowrap;font-size:11px;">' + fmtDur(it.sec) + ' • ' + it.pct + '%</span>' +
            '  </div>' +
            '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '    <div class="sd2-watch-track" style="flex:1;"><div class="sd2-watch-fill" style="background:#ec4899;width:' + Math.min(100, it.pct) + '%"></div></div>' +
            '    <span style="font-size:9.5px;color:#cbd5e1;white-space:nowrap;font-weight:600;">' + (it.openedAtMs ? ('Opened ' + fmtTimeShort(it.openedAtMs) + ' • ') : '') + escapeHtml(it.date === today ? 'Today' : it.date) + '</span>' +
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
            '  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
            '    <span style="font-weight:700;color:#fff;font-size:11.5px;line-height:1.3;flex:1;min-width:0;word-break:break-word;">' + escapeHtml(it.title) + '</span>' +
            '    <span style="color:#6ee7b7;font-weight:800;white-space:nowrap;font-size:11px;">' + fmtDur(it.sec) + ' • ' + it.pct + '%</span>' +
            '  </div>' +
            '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '    <div class="sd2-watch-track" style="flex:1;"><div class="sd2-watch-fill" style="width:' + Math.min(100, it.pct) + '%"></div></div>' +
            '    <span style="font-size:9.5px;color:#cbd5e1;white-space:nowrap;font-weight:600;">' + (it.openedAtMs ? ('Opened ' + fmtTimeShort(it.openedAtMs) + ' • ') : '') + escapeHtml(it.date === today ? 'Today' : it.date) + '</span>' +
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

    const oldFeed = root.querySelector('.sd2-feed-scroll');
    const feedScroll = oldFeed && root.dataset.sd2Tab === activeSummaryTab ? oldFeed.scrollTop : 0;
    root.dataset.sd2Tab = activeSummaryTab;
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
    const newFeed = root.querySelector('.sd2-feed-scroll');
    if (newFeed) newFeed.scrollTop = feedScroll;
  }
  window.__sd2SetSummary = function (s) {
    lastServerSummary = s;
    renderSharedSummary(s);
  };

  function hydrateLocalWatchFromServer(meWatch) {
    if (!meWatch || typeof meWatch !== 'object') return false;
    const store = loadWatchStore();
    let changed = false;
    const items = Array.isArray(meWatch) ? meWatch : (Array.isArray(meWatch.items) ? meWatch.items : []);
    items.forEach(function (it) {
      if (!it || !it.videoId) return;
      const d = it.date || istDateStr(0);
      if (!store[d]) store[d] = {};
      const cur = store[d][it.videoId];
      if (cur && cur.dirty) return; // Never overwrite unsynced local progress
      const srvReal = Number(it.realSec) || 0;
      const srvPct = Math.min(100, Number(it.coveragePct) || 0);
      const curReal = cur ? (Number(cur.real) || 0) : 0;
      const curPct = cur ? (Number(cur.pct) || 0) : 0;
      if (!cur || srvReal > curReal || srvPct > curPct) {
        store[d][it.videoId] = Object.assign({
          title: it.title || '',
          real: 0,
          dur: 0,
          pct: 0,
          segs: [],
          openedAtMs: it.openedAtMs || Date.now(),
          lastAtMs: it.lastAtMs || Date.now(),
          dirty: false,
        }, cur || {}, {
          title: (cur && cur.title) || it.title || '',
          real: Math.max(curReal, srvReal),
          pct: Math.max(curPct, srvPct),
          lastAtMs: Math.max(cur ? (Number(cur.lastAtMs) || 0) : 0, Number(it.lastAtMs) || 0),
          dirty: false,
        });
        changed = true;
      }
    });
    if (changed) saveWatchStore(store);
    return changed;
  }

  let lastSummarySig = '';
  let summaryReqSeq = 0;
  function fetchSharedSummary() {
    if (!navigator.onLine) return Promise.resolve(false);
    const seq = ++summaryReqSeq;
    return apiFetch('/v2/summary', 'GET')
      .then(function (r) {
        if (seq !== summaryReqSeq) return false;
        if (r && r.ok) {
          lastServerSummary = r;
          updatePartnerPresenceUi(r.partner && r.partner.presence, r.serverTimeMs);
          if (r.me && r.me.watch && hydrateLocalWatchFromServer(r.me.watch)) {
            refreshWatchBadges();
          }
          let sig = '';
          try {
            sig = JSON.stringify({ me: r.me, partner: r.partner, linked: r.linked });
          } catch (_) { sig = String(Date.now()); }
          if (sig !== lastSummarySig) {
            lastSummarySig = sig;
            renderSharedSummary(r);
          }
          return true;
        }
        return false;
      })
      .catch(function () { return false; });
  }

  function bindActivityListeners() {
    document.addEventListener('click', function (e) {
      const navBtn = e.target && e.target.closest ? e.target.closest('[data-nav]') : null;
      if (navBtn) {
        enqueueEvent('tab', navBtn.dataset.nav, 'Switched to ' + navBtn.dataset.nav);
        setTimeout(sendPresenceHeartbeat, 60);
        return;
      }
      const bmode = e.target && e.target.closest ? e.target.closest('[data-bmode]') : null;
      if (bmode) {
        const mode = bmode.dataset.bmode;
        const kind = mode === 'radar' ? 'pyq' : (mode === 'pdfs' || mode === 'practice' ? 'pdf' : 'tab');
        enqueueEvent(kind, 'B.Com', 'Opened B.Com ' + mode);
        if (mode === 'radar') setTimeout(renderDynamicPyqRadar, 40);
        setTimeout(syncUniversalAddButtons, 50);
        return;
      }
      const sscPill = e.target && e.target.closest ? e.target.closest('.ssc-subj-pill') : null;
      if (sscPill) {
        setTimeout(syncUniversalAddButtons, 40);
      }
    }, true);
  }

  // ==================== PHASE 4 (v20270109): SMART HIERARCHICAL PYQs & PRACTICE HUB ====================
  // 4 Tabs per Track (PYQs, PYQ Solutions, Practice Papers, Practice Solutions)
  // -> Year Pills -> Subject Tabs -> Ordered Syllabus Chapters -> Cards + Abhishek-Only Delete
  // -> Ultra-Powerful In-App PDF Content Detector (pdf.js) + Multi-Section Auto-Splitter (pdf-lib)

  const PRACTICE_DELETED_KEY = 'sd2_practice_deleted_v1';
  const CUSTOM_YEARS_KEY = 'sd2_custom_years_v1';

  function loadCustomYears(track) {
    try {
      const raw = localStorage.getItem(CUSTOM_YEARS_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return Array.isArray(obj[track]) ? obj[track] : [];
    } catch (_) { return []; }
  }

  function addCustomYear(track, yrStr) {
    const clean = String(yrStr || '').trim();
    if (!/^20\d{2}$/.test(clean)) return false;
    try {
      const raw = localStorage.getItem(CUSTOM_YEARS_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      if (!Array.isArray(obj[track])) obj[track] = [];
      if (obj[track].indexOf(clean) === -1) obj[track].push(clean);
      localStorage.setItem(CUSTOM_YEARS_KEY, JSON.stringify(obj));
      return true;
    } catch (_) { return false; }
  }

  const SSC_SUBJECTS = [
    { id: 'Maths', label: '📐 Maths', name: 'Maths' },
    { id: 'English', label: '📖 English', name: 'English' },
    { id: 'Reasoning', label: '🧠 Reasoning', name: 'Reasoning' },
    { id: 'GK', label: '🌍 GK', name: 'GK' },
  ];

  const BCOM_SUBJECTS = [
    { id: 'corp', label: '📊 Corp. A/c', name: 'Corporate Accounting', units: ['Unit I', 'Unit II', 'Unit III', 'Unit IV-A', 'Unit IV-B'] },
    { id: 'tax', label: '🧾 Income Tax', name: 'Income Tax Law & Practice', units: ['Income Tax'] },
    { id: 'dig', label: '💻 Digital Flu.', name: 'Digital Fluency', units: [] },
    { id: 'env', label: '🌿 Env. Ed', name: 'Environmental Education', units: [] },
    { id: 'gs', label: '⚖️ Gender St.', name: 'Gender Studies (IDC 3)', units: [] },
    { id: 'mffi', label: '💰 Microfinance', name: 'Microfinance (IDC 3)', units: [] },
  ];

  // Exact syllabus chapters in study sequence
  const SYLLABUS_CHAPTERS = {
    ssc: {
      Maths: [
        'Full Paper / Mixed',
        'Number System',
        'Square Roots & Surds',
        'Percentages',
        'Averages',
        'Simple Interest',
        'Compound Interest',
        'Profit & Loss',
        'Discount',
        'Partnership & Age',
        'Mixture & Alligation',
        'Time & Distance',
        'Boat & Stream',
        'Time & Work',
        'Pipe & Cistern',
        'Algebra',
        'Geometry',
        'Mensuration',
        'Trigonometry',
        'Complementary Angles',
        'Height & Distance',
        'Statistics',
        'Probability',
      ],
      English: [
        'Full Paper / Mixed',
        'Vocabulary & Comprehension',
        'Complete Grammar',
        'Synonyms',
        'Antonyms',
        'Homonyms & Homophones',
        'One-Word Substitution',
        'Spellings',
        'Spot the Error',
        'Sentence Improvement',
        'Fill in the Blanks',
        'Sentence Rearrangement',
        'Active & Passive Voice',
        'Direct / Indirect Narration',
        'Sentence Structure',
        'Cloze Test',
        'Reading Comprehension',
        'Idioms & Phrases',
      ],
      Reasoning: [
        'Full Paper / Mixed',
        'Analogy',
        'Classification / Odd One Out',
        'Number Series',
        'Non-Verbal (Pattern / Embedded / Paper Folding)',
        'Logical / Analytical Reasoning',
        'Venn Diagrams',
        'Coding-Decoding',
        'Syllogism',
        'Calendar',
        'Clock',
        'Direction & Distance',
        'Blood Relation',
        'Ranking',
        'Seating Arrangement',
        'Cube & Cuboid',
        'Table-Based New Pattern',
        'Machine Input',
      ],
      GK: [
        'Full Paper / Mixed',
        'History',
        'Art & Culture: Architecture',
        'Art & Culture: Dance & Music',
        'Static GK: Festivals',
        'Static GK: Books & Authors',
        'Physical Geography',
        'Economics',
        'Indian Polity',
        'Science & Tech',
        'Current Affairs',
      ],
    },
    bcom: {
      corp: [
        'Full Paper / Mixed',
        'Unit I: Issue, Forfeiture, Bonus & Buyback of Shares',
        'Unit I-B: Redemption of Preference Shares & Debentures',
        'Unit II: Schedule III Final Accounts & Profit Prior to Incorporation',
        'Unit III: Valuation of Goodwill & Shares',
        'Unit IV-A: Internal Reconstruction',
        'Unit IV-B: Amalgamation & External Reconstruction',
        'Unit V: Holding Companies (Major)',
      ],
      tax: [
        'Full Paper / Mixed',
        'Unit I: Basic Concepts & Residential Status',
        'Unit II: Income from Salaries',
        'Unit III: Income from House Property',
        'Unit IV: Profits & Gains of Business or Profession',
        'Unit V: Capital Gains & Other Sources',
        'Unit VI: Clubbing, Set-Off, Deductions & Total Income',
      ],
      dig: [
        'Full Paper / Mixed',
        'Unit I: Digital Fundamentals & Computing',
        'Unit II: Productivity Tools & Spreadsheets',
        'Unit III: Cloud, AI & Emerging Technologies',
        'Unit IV: Cybersecurity & Digital Ethics',
      ],
      env: [
        'Full Paper / Mixed',
        'Unit I: Ecosystem & Biodiversity',
        'Unit II: Natural Resources & Conservation',
        'Unit III: Environmental Pollution & Climate Change',
        'Unit IV: Environmental Laws & Sustainability',
      ],
      gs: [
        'Full Paper / Mixed',
        'Unit I: Concepts of Sex & Gender',
        'Unit II: Patriarchy & Socialization',
        'Unit III: Gender, Law & Rights in India',
        'Unit IV: Gender & Development',
      ],
      mffi: [
        'Full Paper / Mixed',
        'Unit I: Microfinance & Financial Inclusion',
        'Unit II: SHG-Bank Linkage & MFI Models',
        'Unit III: Role of NABARD & Institutions',
        'Unit IV: Risk Management, Regulation & Impact',
      ],
    },
  };

  // Weighted Chapter Detection Lexicon (high-signal keywords & regex patterns)
  const CHAPTER_SIGNALS = {
    ssc: {
      Maths: {
        'Number System': /\b(divisib|remainder|unit digit|hcf|lcm|prime number|coprime|co-prime|factor|natural number|whole number|integer|descending order|ascending order|fraction)\b/gi,
        'Square Roots & Surds': /\b(square root|cube root|surd|indices|sqrt|√|rationali[sz]e|power|exponent)\b/gi,
        'Percentages': /\b(percent|percentage|%|election|votes|population increase|population decrease|passed|failed|expenditure|savings)\b/gi,
        'Averages': /\b(average|mean of|innings|batting average|weight of.*replaced|consecutive.*average)\b/gi,
        'Simple Interest': /\b(simple interest|\bs\.?i\.?\b|per annum.*simple|principal.*rate.*time)\b/gi,
        'Compound Interest': /\b(compound interest|\bc\.?i\.?\b|compounded annually|half-yearly|quarterly|installment)\b/gi,
        'Profit & Loss': /\b(cost price|selling price|\bcp\b|\bsp\b|profit|loss|dishonest shopkeeper|gain percent)\b/gi,
        'Discount': /\b(marked price|\bmp\b|discount|successive discount|list price|rebate)\b/gi,
        'Partnership & Age': /\b(partnership|invested|capital ratio|present age|years ago|years hence|ratio of ages)\b/gi,
        'Mixture & Alligation': /\b(mixture|alligation|milk and water|alloy|litres of water|solution contains)\b/gi,
        'Time & Distance': /\b(speed|distance|km\/h|m\/s|train|platform|crossing|relative speed|average speed)\b/gi,
        'Boat & Stream': /\b(upstream|downstream|still water|speed of stream|current|boat)\b/gi,
        'Time & Work': /\b(days to complete|alone can do|together can do|efficiency|wages|men and women|work done)\b/gi,
        'Pipe & Cistern': /\b(pipe|cistern|tank|inlet|outlet|leak|fill the tank|empty the tank)\b/gi,
        'Algebra': /\b(polynomial|quadratic|linear equation|x\^2|x²|x³|p³|a\^2|a²|value of x|factori[sz]e|identity|algebra)\b/gi,
        'Geometry': /\b(triangle|circle|chord|tangent|secant|cyclic quadrilateral|parallelogram|rhombus|trapezium|polygon|bisector|centroid|orthocentre|circumcentre|incentre|congruent|similar triangles|angle)\b/gi,
        'Mensuration': /\b(area of|perimeter|circumference|volume|surface area|curved surface|hemisphere|sphere|cone|cylinder|prism|pyramid|cuboid|cube|frustum|radius|cm²|sq\.\s*cm)\b/gi,
        'Trigonometry': /\b(sin\s|cos\s|tan\s|cot\s|sec\s|cosec\s|trigonometr|sinθ|cosθ|tanθ|acute angle|sin\s*x|cos\s*x)\b/gi,
        'Complementary Angles': /\b(complementary\s*angles?|90°?\s*-\s*(?:θ|theta)|sin\s*\d+\s*\/\s*cos\s*\d+|cos\s*\d+\s*\/\s*sin\s*\d+|tan\s*\d+\s*\*\s*tan\s*\d+)\b/gi,
        'Height & Distance': /\b(angle of elevation|angle of depression|shadow|tower|lighthouse|height of the pole|height and distance)\b/gi,
        'Statistics': /\b(median|mode|standard deviation|variance|frequency|histogram|bar graph|pie chart|data interpretation)\b/gi,
        'Probability': /\b(probabilit|dice|coin tossed|deck of.*cards|at random|balls drawn)\b/gi,
      },
      English: {
        'Synonyms': /\b(synonym|similar in meaning|nearest in meaning|same meaning)\b/gi,
        'Antonyms': /\b(antonym|opposite in meaning|most appropriate antonym)\b/gi,
        'Homonyms & Homophones': /\b(homonym|homophone|confused words)\b/gi,
        'One-Word Substitution': /\b(one word|one-word|substitute for the given group of words|single word)\b/gi,
        'Spellings': /\b(correctly spelt|incorrectly spelt|misspelt|spelling error|wrongly spelt)\b/gi,
        'Spot the Error': /\b(grammatical error|spot the error|segment.*contains.*error|no error)\b/gi,
        'Sentence Improvement': /\b(improve the underlined|sentence improvement|bracketed segment|substitute the underlined)\b/gi,
        'Fill in the Blanks': /\b(fill in the blank|most appropriate option to fill|blank)\b/gi,
        'Sentence Rearrangement': /\b(jumbled|rearrange|correct order|pqrs|abcd.*sentence|para\s*jumble)\b/gi,
        'Active & Passive Voice': /\b(passive voice|active voice|passive form|active form)\b/gi,
        'Direct / Indirect Narration': /\b(indirect speech|direct speech|narration|reported speech|indirect form)\b/gi,
        'Cloze Test': /\b(cloze test|passage.*blanks|blank no\.)\b/gi,
        'Reading Comprehension': /\b(read the passage|comprehension|according to the passage|author implies|tone of the passage)\b/gi,
        'Idioms & Phrases': /\b(idiom|phrase|meaning of the given idiom|proverb)\b/gi,
        'Complete Grammar': /\b(tense|preposition|conjunction|article|subject-verb|conditional|modal|adjective|adverb|pronoun)\b/gi,
        'Sentence Structure': /\b(clause|complex sentence|compound sentence|simple sentence|syntax)\b/gi,
        'Vocabulary & Comprehension': /\b(vocabulary|contextual meaning|word usage)\b/gi,
      },
      Reasoning: {
        'Analogy': /\b(related to the third|related to the second|same way as|analogy|pair of words)\b/gi,
        'Classification / Odd One Out': /\b(odd one out|three of the following four are alike|different from the rest|odd letter|odd number)\b/gi,
        'Number Series': /\b(missing number|number series|replace the question mark|next term in the series|wrong term)\b/gi,
        'Non-Verbal (Pattern / Embedded / Paper Folding)': /\b(mirror image|water image|paper.*folded|punched|unfolded|embedded|rotated|complete the pattern|how many triangles|figure series)\b/gi,
        'Logical / Analytical Reasoning': /\b(statement and assumption|statement and conclusion|course of action|cause and effect|strong and weak argument)\b/gi,
        'Venn Diagrams': /\b(venn diagram|best represents the relationship between)\b/gi,
        'Coding-Decoding': /\b(certain code language|is coded as|is written as|coding-decoding|letter shift)\b/gi,
        'Syllogism': /\b(syllogism|all .* are .* some|statements?:.*conclusions?:|only conclusion)\b/gi,
        'Calendar': /\b(leap year|day of the week|calendar|january|february.*monday|odd days)\b/gi,
        'Clock': /\b(hour hand|minute hand|clock|angle between.*hands|mirror.*clock)\b/gi,
        'Direction & Distance': /\b(walks[^.]{0,60}north|south|east|west|turns right|turns left|starting point|facing which direction)\b/gi,
        'Blood Relation': /\b(father of|mother of|sister of|brother of|daughter|son|maternal|paternal|pointing to a|blood relation)\b/gi,
        'Ranking': /\b(rank from the left|rank from the right|row of students|top.*bottom|order and ranking)\b/gi,
        'Seating Arrangement': /\b(sitting around a circular|facing the centre|linear row|immediate right|immediate left|seating arrangement)\b/gi,
        'Cube & Cuboid': /\b(dice|opposite face|painted cube|cuboid.*cut into|six faces)\b/gi,
        'Table-Based New Pattern': /\b(missing number in the matrix|table-based|grid pattern)\b/gi,
        'Machine Input': /\b(input-output|machine input|step i|step ii|rearrangement machine)\b/gi,
      },
      GK: {
        'History': /\b(mughal|maurya|gupta|harappa|indus valley|delhi sultanate|british|gandhi|1857|congress|battle of|dynasty|emperor|ruler|sikh empire|ashoka|akbar)\b/gi,
        'Art & Culture: Architecture': /\b(temple|stupa|fort|monument|unesco|architecture|ajanta|ellora|khajuraho|dravidian|nagara)\b/gi,
        'Art & Culture: Dance & Music': /\b(classical dance|bharatanatyam|kathak|odissi|kuchipudi|manipuri|mohiniyattam|sattriya|gharanas|sitar|tabla|shehnai|raag|folk dance)\b/gi,
        'Static GK: Festivals': /\b(festival|hornbill|bihu|pongal|onam|losar|baisakhi|navratri|rath yatra|pushkar)\b/gi,
        'Static GK: Books & Authors': /\b(author of|written by|book titled|autobiography|novel|literary award|booker prize)\b/gi,
        'Physical Geography': /\b(river|mountain|plateau|desert|pass|glacier|monsoon|biosphere|ramsar|national park|soil|volcano|latitude|longitude|tributary|ocean|strait)\b/gi,
        'Economics': /\b(gdp|rbi|inflation|fiscal|monetary|repo rate|five year plan|budget|gst|niti aayog|unemployment|poverty|balance of payment|sebi)\b/gi,
        'Indian Polity': /\b(constitution|article \d+|amendment|parliament|lok sabha|rajya sabha|president|supreme court|fundamental rights|dpsp|governor|panchayati raj|election commission|writ)\b/gi,
        'Science & Tech': /\b(vitamin|cell|dna|enzyme|hormone|newton|ohm|voltage|periodic table|acid|base|isotope|satellite|isro|photosynthesis|mitochondria|blood group|SI unit)\b/gi,
        'Current Affairs': /\b(summit|military exercise|mitra shakti|youth festival|commonwealth games|olympics|brics|g20|awarded|appointed|padma|dadasaheb|bharat ratna)\b/gi,
      },
    },
    bcom: {
      corp: {
        'Unit I: Issue, Forfeiture, Bonus & Buyback of Shares': /\b(forfeiture|re-?issue|pro-?rata|calls in arrear|share capital|bonus share|buy-?back|esop|rights issue|securities premium)\b/gi,
        'Unit I-B: Redemption of Preference Shares & Debentures': /\b(redemption of preference|crr|capital redemption reserve|debenture|sinking fund|own debentures)\b/gi,
        'Unit II: Schedule III Final Accounts & Profit Prior to Incorporation': /\b(schedule iii|final accounts|profit prior to incorporation|balance sheet of.*company|statement of profit and loss|managerial remuneration)\b/gi,
        'Unit III: Valuation of Goodwill & Shares': /\b(goodwill|super profit|capitali[sz]ation method|valuation of shares|intrinsic value|yield value|net assets method)\b/gi,
        'Unit IV-A: Internal Reconstruction': /\b(internal reconstruction|capital reduction|alteration of share capital|reorgani[sz]ation)\b/gi,
        'Unit IV-B: Amalgamation & External Reconstruction': /\b(amalgamation|as-?14|purchase consideration|absorption|external reconstruction|pooling of interest|transferor|transferee)\b/gi,
        'Unit V: Holding Companies (Major)': /\b(holding company|subsidiary|consolidated balance sheet|minority interest|cost of control|pre-?acquisition)\b/gi,
      },
      tax: {
        'Unit I: Basic Concepts & Residential Status': /\b(residential status|assessee|previous year|assessment year|ordinarily resident|agricultural income|section 10|exempted income)\b/gi,
        'Unit II: Income from Salaries': /\b(salary|hra|house rent allowance|perquisite|gratuity|pension|leave encashment|provident fund|standard deduction)\b/gi,
        'Unit III: Income from House Property': /\b(house property|annual value|municipal value|fair rent|standard rent|let out|self-?occupied|section 24)\b/gi,
        'Unit IV: Profits & Gains of Business or Profession': /\b(pgbp|business or profession|depreciation|section 32|block of assets|disallowed expenses|section 37)\b/gi,
        'Unit V: Capital Gains & Other Sources': /\b(capital gain|ltcg|stcg|indexed cost|cost inflation index|section 54|other sources|dividend|casual income)\b/gi,
        'Unit VI: Clubbing, Set-Off, Deductions & Total Income': /\b(clubbing|set-?off|carry forward|80c|80d|80g|chapter vi-a|deductions|total income|tax liability)\b/gi,
      },
      dig: {
        'Unit I: Digital Fundamentals & Computing': /\b(operating system|hardware|software|binary|internet|browser|digital literacy)\b/gi,
        'Unit II: Productivity Tools & Spreadsheets': /\b(spreadsheet|excel|formula|vlookup|pivot table|word processing|presentation)\b/gi,
        'Unit III: Cloud, AI & Emerging Technologies': /\b(cloud computing|saas|artificial intelligence|machine learning|iot|blockchain|big data)\b/gi,
        'Unit IV: Cybersecurity & Digital Ethics': /\b(cybersecurity|phishing|malware|encryption|firewall|privacy|digital ethics|password)\b/gi,
      },
      env: {
        'Unit I: Ecosystem & Biodiversity': /\b(ecosystem|food chain|biodiversity|hotspot|endangered|habitat|biome)\b/gi,
        'Unit II: Natural Resources & Conservation': /\b(renewable|non-renewable|deforestation|watershed|rainwater harvesting|conservation)\b/gi,
        'Unit III: Environmental Pollution & Climate Change': /\b(air pollution|water pollution|global warming|greenhouse|ozone|acid rain|climate change|solid waste)\b/gi,
        'Unit IV: Environmental Laws & Sustainability': /\b(wildlife protection act|environment protection act|sustainable development|eia|kyoto|paris agreement)\b/gi,
      },
      gs: {
        'Unit I: Concepts of Sex & Gender': /\b(sex and gender|gender identity|femininity|masculinity|social construct)\b/gi,
        'Unit II: Patriarchy & Socialization': /\b(patriarchy|sociali[sz]ation|gender roles|stereotypes|family structure)\b/gi,
        'Unit III: Gender, Law & Rights in India': /\b(domestic violence act|dowry|posh|women rights|constitutional rights|hindu succession)\b/gi,
        'Unit IV: Gender & Development': /\b(women empowerment|gender budgeting|labour force|education gap|political participation)\b/gi,
      },
      mffi: {
        'Unit I: Microfinance & Financial Inclusion': /\b(microfinance|financial inclusion|microcredit|unbanked|poverty alleviation|grameen)\b/gi,
        'Unit II: SHG-Bank Linkage & MFI Models': /\b(shg|self help group|jlg|joint liability|nbfc-mfi|bank linkage)\b/gi,
        'Unit III: Role of NABARD & Institutions': /\b(nabard|sidbi|mudra|rbi guidelines|priority sector)\b/gi,
        'Unit IV: Risk Management, Regulation & Impact': /\b(malegam|over-indebtedness|interest rate cap|credit risk|social impact|repayment)\b/gi,
      },
    },
  };

  // UI state for SSC and B.Com hierarchical browsers
  const hubState = {
    ssc: { tab: 'pyq_paper', year: 'All', subject: 'Maths', expandedChapters: {} },
    bcom: { tab: 'pyq_paper', year: 'All', subject: 'corp', expandedChapters: {} },
  };

  const TAB_DEFS = [
    { id: 'pyq_paper', category: 'pyq', kind: 'paper', label: '📜 PYQs', shortLabel: 'PYQ' },
    { id: 'pyq_sol', category: 'pyq', kind: 'solution', label: '✓ PYQ Solutions', shortLabel: 'PYQ Sol' },
    { id: 'prac_paper', category: 'practice', kind: 'paper', label: '📝 Practice Papers', shortLabel: 'Practice' },
    { id: 'prac_sol', category: 'practice', kind: 'solution', label: '✅ Practice Solutions', shortLabel: 'Prac Sol' },
  ];

  let activeBcomSubjectId = 'corp';
  let activeSscPracticeSub = 'Maths';
  let activeSscPracticeKind = 'all';
  let activeBcomPracticeKind = 'all';
  let sscPracticeOpen = true;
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

  function getChaptersFor(track, subjectId) {
    const tMap = SYLLABUS_CHAPTERS[track === 'ssc' ? 'ssc' : 'bcom'] || {};
    return tMap[subjectId] || ['Full Paper / Mixed'];
  }

  function getTabIdForItem(item) {
    const isSol = isSolutionItem(item);
    const cat = (item.category === 'pyq' || /\b(pyq|previous\s*year|shift|held\s*on|tier|hons|dsc)\b/i.test(String(item.title || '') + ' ' + String(item.details || '')))
      ? 'pyq' : (item.category || 'practice');
    if (cat === 'pyq') return isSol ? 'pyq_sol' : 'pyq_paper';
    return isSol ? 'prac_sol' : 'prac_paper';
  }

  // ---- Tombstone / Delete Store ----
  function loadDeletedPracticeIds() {
    try {
      const raw = localStorage.getItem(PRACTICE_DELETED_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) { return []; }
  }

  function saveDeletedPracticeIds(ids) {
    try {
      localStorage.setItem(PRACTICE_DELETED_KEY, JSON.stringify(Array.from(new Set(ids)).slice(-300)));
    } catch (_) {}
  }

  function deletePracticeItem(itemId) {
    if (!isAbhishek() || !itemId) return;
    if (!window.confirm('Delete this PDF from StudyDuo (both your phone and Riya\'s)?')) return;
    const local = loadLocalPractice().filter(function (p) { return p.id !== itemId; });
    saveLocalPractice(local);
    serverPracticePapers = (serverPracticePapers || []).filter(function (p) { return p.id !== itemId; });
    const del = loadDeletedPracticeIds();
    del.push(itemId);
    saveDeletedPracticeIds(del);
    try { queueUpload('/v2/practice', { id: itemId, track: 'bcom', subject: 'General', year: '', kind: 'paper', details: DELETED_TOMBSTONE, title: DELETED_TOMBSTONE, paperUrl: '', solutionUrl: '', source: 'drive', addedAtMs: Date.now() }); } catch (_) {}
    renderSscPracticeCards();
    renderPracticeCards();
    renderDynamicPyqRadar();
  }

  // ---- Lazy loaders for pdf.js (deep text reader) & pdf-lib (in-app PDF splitter) ----
  let pdfJsPromise = null;
  function loadScriptAny(urls, globalName) {
    return urls.reduce(function (chain, src) {
      return chain.catch(function () {
        return new Promise(function (resolve, reject) {
          const s = document.createElement('script');
          s.src = src;
          s.onload = function () { if (window[globalName]) resolve(src); else reject(new Error(globalName)); };
          s.onerror = function () { s.remove(); reject(new Error('Could not load PDF library (offline)')); };
          document.head.appendChild(s);
        });
      });
    }, Promise.reject(new Error('start')));
  }

  function ensurePdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    const cdn = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
    return loadScriptAny(['./vendor/pdf.min.js', cdn + 'pdf.min.js'], 'pdfjsLib').then(function (src) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = src.replace('pdf.min.js', 'pdf.worker.min.js');
      return window.pdfjsLib;
    });
  }

  function ensurePdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    return loadScriptAny(['https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js', 'https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js'], 'PDFLib')
      .then(function () { return window.PDFLib; });
  }

  // Reads every page (so a split never loses the end), keeps line breaks, frees memory.
  async function readPdfText(file) {
    const pdfjs = await ensurePdfJs();
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const doc = await task.promise;
    const pages = [];
    let info = '';
    try {
      try { const md = await doc.getMetadata(); info = [md.info && md.info.Title, md.info && md.info.Subject].filter(Boolean).join(' '); } catch (_) {}
      for (let p = 1; p <= Math.min(doc.numPages, 300); p++) {
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        pages.push(tc.items.map(function (it) { return (it.str || '') + (it.hasEOL ? '\n' : ' '); }).join(''));
        page.cleanup();
      }
      return { pages: pages, info: info, total: doc.numPages };
    } finally {
      await task.destroy();
    }
  }

  function stripCoachingNoise(text) {
    return String(text || '')
      .replace(/(copyright|©)[^\n]{0,25}?\b20\d{2}\b[ \t]*(adda247|testbook|oliveboard)?/gi, ' ')
      .replace(/\b(adda247|testbook|oliveboard)\b[ \t.|,-]{0,4}20\d{2}\b/gi, ' ');
  }

  const TEACHERS = [
    { re: /gagan\s*pratap|aditya\s*ranjan/i, track: 'ssc', subject: 'Maths' },
    { re: /neetu\s*(ma'?am|mam|singh)|rani\s*(ma'?am|mam)/i, track: 'ssc', subject: 'English' },
    { re: /piyush\s*var?shney/i, track: 'ssc', subject: 'Reasoning' },
    { re: /\bparmar\b/i, track: 'ssc', subject: 'GK' },
    { re: /hemal\s*sir|chapter\s*commerce/i, track: 'bcom' },
  ];

  function scoreChapterInSubject(text, track, subject) {
    const chMap = (CHAPTER_SIGNALS[track] || CHAPTER_SIGNALS.ssc)[subject] || {};
    const specificBoost = { 'Complementary Angles': 4, 'Height & Distance': 3, 'Cloze Test': 3 };
    let bestCh = null, bestScore = 0;
    Object.keys(chMap).forEach(function (chName) {
      const m = text.match(chMap[chName]);
      if (m && m.length) {
        const sc = m.length * (specificBoost[chName] || 1);
        if (sc > bestScore) { bestScore = sc; bestCh = chName; }
      }
    });
    return bestCh ? { chapter: bestCh, score: bestScore } : null;
  }

  // Classify question by question using line-start markers so inline "for Q.1" never splits a question.
  function classifyQuestions(body, track, subject) {
    const re = /(?:^|\n)[ \t]*(?:Q[ \t]*\.?[ \t]*|Question[ \t]+|प्रश्न[ \t]*)(\d{1,3})(?![\d.]\d)[ \t]*[.):]?(?=\s|$)/gi;
    const starts = [];
    let m;
    while ((m = re.exec(body))) starts.push(m.index + (m[0][0] === '\n' ? 1 : 0));
    const qs = [];
    for (let i = 0; i < starts.length; i++) {
      qs.push(body.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : body.length));
    }
    if (qs.length < 4) return null;
    const count = {};
    let matched = 0;
    qs.forEach(function (q) {
      const top = scoreChapterInSubject(q.slice(0, 900), track, subject);
      if (top) {
        matched++;
        count[top.chapter] = (count[top.chapter] || 0) + 1;
      }
    });
    const ranked = Object.keys(count).map(function (c) { return { chapter: c, score: count[c] }; })
      .sort(function (a, b) { return b.score - a.score; });
    const share = ranked.length ? ranked[0].score / qs.length : 0;
    const matchedShare = (ranked.length && matched > 0) ? ranked[0].score / matched : 0;
    const isSingle = share >= 0.60 || (matched >= 3 && matchedShare >= 0.75 && (matched / qs.length) >= 0.50);
    return {
      total: qs.length,
      matched: matched,
      share: share,
      chapter: (ranked.length && isSingle) ? ranked[0].chapter : 'Full Paper / Mixed',
      top: ranked.slice(0, 3),
    };
  }

  // ---- Question-by-question section finder (SSC mixed papers) ----
  const SECTION_IDS = ['English', 'Reasoning', 'Maths', 'GK'];
  // [weight, pattern]. Each pattern counts at most 3 times per question.
  const SECTION_CUES = {
    English: [
      [4, /\b(synonym|antonym|idiom|passive|active (voice|form)|(in)?direct (speech|voice|form)|narration|spelt|misspel|spelling|one[- ]word|grammatical|cloze|homonym|homophone)/gi],
      [3, /\b(fill in the blank|underlined|highlighted (part|word|segment)|most appropriate|rearrange the (following )?(sentence|part)|read the (following )?passage|according to the passage|substitute)/gi],
      [1, /\b(sentence|passage|preposition|tense|verb|noun|adjective|adverb|phrase|meaning)\b/gi],
    ],
    Reasoning: [
      [4, /\b(code language|coded as|is written as|venn|syllogism|mirror image|water image|paper (is )?folded|odd (one|letter|number|word|pair)|blood relation|dictionary order|seating|related to the)\b/gi],
      [3, /\b(series|missing (term|number)|next (term|number)|conclusions?|statements?\s*:|inference|assumption|arranged alphabetically|facing (north|south|east|west|the cent)|turns? (left|right)|interchang|from the (left|right) end|to the (left|right) of)/gi],
      [2, /(\blogic\s*:|::|\b(how is .{1,30} related)|\b(father|mother|sister|brother|daughter)\b|[A-Z]\s*[+\-]\s*\d\s*=\s*[A-Z])/gi],
    ],
    Maths: [
      [4, /\b(simple interest|compound interest|cost price|selling price|marked price|profit|discount|lcm|hcf|divisible|square root|triangle|circle|radius|diameter|hemisphere|cylinder|cone|sphere|perimeter|km\/?h|speed|average|ratio)\b/gi],
      [3, /(₹|\bRs\.?\s*\d|\d\s*%|θ|√|[²³]|\b(sin|cos|tan|cot|sec|cosec)\b|\b(area|volume) of\b)/g],
      [1, /(\bformula used\b|\bfind the value\b|\bequation\b|\d+\s*(cm|km|kg|litres?)\b|\d\s*[×÷]\s*\d)/gi],
    ],
    GK: [
      [3, /\b(which (state|country|city|river|article|amendment|organi[sz]ation|schedule|ministry)|was (launched|established|founded|introduced|inaugurated|awarded)|who (was|became|won|wrote|founded|among)|constitution|parliament|dynasty|mughal|festival|folk dance|classical dance|olympi|yojana|scheme|RBI|GDP|census|vitamin|chemical|planet|disease|SI unit)\b/gi],
      [2, /\b(India|Indian)\b/g],
      [1, /\b(national|award|trophy|mission|ministry|sport|player|headquarter|element|gas|Act,? (19|20)\d\d)\b/gi],
    ],
  };
  // pdf.js breaks Hindi words apart and moves vowel signs, so compare consonants only.
  function hindiKey(text) { return String(text || '').replace(/[^\u0905-\u0939\u0958-\u0961]/g, ''); }
  const HINDI_CUES = {
    English: ['पर्यायवाची', 'विलोम', 'मुहावरा'],
    Reasoning: ['कूटबद्ध', 'श्रृंखला', 'लुप्त पद', 'निष्कर्ष', 'कथन', 'अक्षर', 'विषम', 'संबंधित', 'दर्पण', 'आरेख', 'दिशा'],
    Maths: ['प्रतिशत', 'अनुपात', 'औसत', 'क्षेत्रफल', 'त्रिभुज', 'आयतन', 'त्रिज्या', 'ब्याज', 'क्रय मूल्य', 'विक्रय', 'विभाज्य', 'समीकरण', 'चाल'],
    GK: ['भारत', 'राज्य', 'संविधान', 'अनुच्छेद', 'योजना', 'नृत्य', 'त्योहार', 'पुरस्कार', 'मंत्रालय', 'किस वर्ष', 'भारतीय'],
  };
  function sectionScores(text) {
    const out = {};
    const hk = /[\u0900-\u097F]/.test(text) ? hindiKey(text) : '';
    SECTION_IDS.forEach(function (id) {
      let total = 0;
      SECTION_CUES[id].forEach(function (cue) {
        const m = text.match(cue[1]);
        if (m) total += cue[0] * Math.min(3, m.length);
      });
      if (hk) HINDI_CUES[id].forEach(function (w) {
        const k = hindiKey(w);
        if (k.length >= 3 && hk.indexOf(k) !== -1) total += 2;
      });
      out[id] = total;
    });
    return out;
  }

  // Finds "Q.1", "Q 1", "Question 1" at line starts and keeps the page of each.
  function listQuestions(pageTexts) {
    const qs = [];
    const tails = [];
    const re = /(^|\n)[ \t]*(?:Q[ \t]*\.?[ \t]*|Question[ \t]+|प्रश्न[ \t]*)(\d{1,3})(?![\d.]\d)[ \t]*[.):]?(?=\s|$)/gi;
    pageTexts.forEach(function (raw, i) {
      const text = stripCoachingNoise(raw).replace(/Copyright[^\n]*\n?/gi, '');
      let m, from = 0;
      re.lastIndex = 0;
      const found = [];
      while ((m = re.exec(text))) found.push({ at: m.index + m[1].length, num: Number(m[2]) });
      // Text above the first question on a page belongs to the question before it.
      const lead = found.length ? text.slice(0, found[0].at) : text;
      tails[i + 1] = lead.replace(/\s+/g, '').length;
      if (qs.length) qs[qs.length - 1].text += '\n' + lead;
      found.forEach(function (f, k) {
        from = f.at;
        qs.push({ num: f.num, page: i + 1, text: text.slice(from, k + 1 < found.length ? found[k + 1].at : text.length) });
      });
    });
    return { qs: qs, tails: tails };
  }

  // Best split of the question list into one unbroken run per subject.
  function segmentSections(qs) {
    const n = qs.length;
    const S = qs.map(function (q) { return sectionScores(q.text.slice(0, 800)); });
    const blockStart = qs.map(function (q, i) {
      return i > 0 && ((q.num - 1) % 25 === 0 || q.num < qs[i - 1].num || (q.num - qs[i - 1].num) > 3);
    });
    function emit(i, k) {
      let sum = 0;
      SECTION_IDS.forEach(function (id) { sum += S[i][id]; });
      return Math.log((S[i][SECTION_IDS[k]] + 0.6) / (sum + 2.4));
    }
    let cur = {};
    for (let k = 0; k < 4; k++) cur[k + ',' + (1 << k)] = { v: emit(0, k), path: [k] };
    for (let i = 1; i < n; i++) {
      const next = {};
      Object.keys(cur).forEach(function (key) {
        const parts = key.split(',').map(Number), k = parts[0], mask = parts[1], node = cur[key];
        for (let j = 0; j < 4; j++) {
          if (j !== k && (mask & (1 << j))) continue;
          const v = node.v + emit(i, j) - (j === k ? 0 : (blockStart[i] ? 1.5 : 8));
          const nk = j + ',' + (mask | (1 << j));
          if (!next[nk] || v > next[nk].v) next[nk] = { v: v, path: node.path.concat(j) };
        }
      });
      cur = next;
    }
    const best = Object.keys(cur).reduce(function (a, b) { return cur[b].v > cur[a].v ? b : a; });
    const segs = [];
    cur[best].path.forEach(function (k, i) {
      const last = segs[segs.length - 1];
      if (last && last.subject === SECTION_IDS[k]) last.to = i;
      else segs.push({ subject: SECTION_IDS[k], from: i, to: i, block: i === 0 || blockStart[i] });
    });
    // Adaptive minimum section length: 8 Qs on full 100-Q papers, 3-4 Qs on shorter mixed sets.
    const minSegLen = n >= 40 ? 8 : Math.max(3, Math.floor(n / 6));
    for (let g = segs.length - 1; g >= 0 && segs.length > 1; g--) {
      if (segs[g].to - segs[g].from + 1 >= minSegLen) continue;
      if (g > 0) segs[g - 1].to = segs[g].to; else segs[1].from = segs[0].from;
      segs.splice(g, 1);
    }
    segs.forEach(function (seg) {
      let seen = 0, agree = 0;
      for (let i = seg.from; i <= seg.to; i++) {
        const own = S[i][seg.subject];
        const max = Math.max(S[i].English, S[i].Reasoning, S[i].Maths, S[i].GK);
        if (max > 0) { seen++; if (own === max) agree++; }
      }
      const len = seg.to - seg.from + 1;
      seg.coverage = seen / len;
      seg.agreement = seen ? agree / seen : 0;
    });
    return segs;
  }

  // One chapter name only when >=60% of a section's questions agree on it.
  function chapterOfQuestions(qs, track, subject) {
    const count = {};
    qs.forEach(function (q) {
      const top = scoreChapterInSubject(q.text.slice(0, 900), track, subject);
      if (top) count[top.chapter] = (count[top.chapter] || 0) + 1;
    });
    const top = Object.keys(count).sort(function (a, b) { return count[b] - count[a]; })[0];
    const share = top ? count[top] / qs.length : 0;
    return { chapter: share >= 0.60 ? top : 'Full Paper / Mixed', unsure: qs.length < 4 || (share >= 0.35 && share < 0.60) };
  }

  // ---- ULTRA-POWERFUL MULTI-SIGNAL DETECTOR (Filename + Full PDF Content + Page-by-Page Breakdown) ----
  function scoreSubjectAndChapter(text, track, fnameHint) {
    const combined = (fnameHint ? (fnameHint + ' ' + fnameHint + ' ' + fnameHint + ' ') : '') + (text || '');
    const subjSignals = CHAPTER_SIGNALS[track] || CHAPTER_SIGNALS.ssc;
    const subjScores = {};
    const chapScoresBySubj = {};

    // Direct subject-name boosts
    const subjDirect = track === 'ssc' ? {
      Maths: /\b(math|maths|quantitative aptitude|arithmetic|mensuration|trigonometry|algebra|geometry|find the value|cm²|sq\.\s*cm|sin\s|cos\s|tan\s)\b/gi,
      English: /\b(english|synonym|antonym|idiom|passive voice|indirect speech|cloze test|grammatical error|correctly spelt|one-?word|most appropriate)\b/gi,
      Reasoning: /\b(reasoning|general intelligence|mirror image|paper.*folded|syllogism|blood relation|coding-?decoding|venn diagram|odd one out|seating arrangement|related to the third|certain code language)\b/gi,
      GK: /\b(general awareness|general knowledge|\bgk\b|constitution|article \d+|ramsar|festival|dynasty|river|parliament|commonwealth|brics|dadasaheb|military exercise|vitamin|rbi)\b/gi,
    } : {
      corp: /\b(corporate accounting|forfeiture|amalgamation|goodwill|schedule iii|internal reconstruction|buy-?back|debenture|holding company|as-?14)\b/gi,
      tax: /\b(income tax|assessee|residential status|salary|house property|capital gain|pgbp|80c|section 24|assessment year)\b/gi,
      dig: /\b(digital fluency|spreadsheet|excel|cloud computing|cybersecurity|operating system|phishing)\b/gi,
      env: /\b(environmental|ecosystem|biodiversity|pollution|climate change|sustainable development|wildlife protection)\b/gi,
      gs: /\b(gender studies|patriarchy|feminis|women rights|sociali[sz]ation|domestic violence act)\b/gi,
      mffi: /\b(microfinance|shg|self help group|nabard|financial inclusion|jlg|microcredit)\b/gi,
    };

    Object.keys(subjSignals).forEach(function (subjId) {
      let total = 0;
      const dMatch = combined.match(subjDirect[subjId]);
      if (dMatch) total += dMatch.length * 4;

      const chMap = subjSignals[subjId];
      const cScores = {};
      const specificBoost = { 'Complementary Angles': 4, 'Height & Distance': 3, 'Cloze Test': 3 };
      Object.keys(chMap).forEach(function (chName) {
        const m = combined.match(chMap[chName]);
        const cnt = m ? m.length : 0;
        if (cnt > 0) {
          cScores[chName] = cnt * (specificBoost[chName] || 1);
          total += cnt * 2;
        }
      });
      subjScores[subjId] = total;
      chapScoresBySubj[subjId] = cScores;
    });

    // Pick top subject
    let bestSubj = Object.keys(subjScores)[0];
    let bestSubjScore = -1;
    Object.keys(subjScores).forEach(function (k) {
      if (subjScores[k] > bestSubjScore) {
        bestSubjScore = subjScores[k];
        bestSubj = k;
      }
    });

    // Rank chapters inside bestSubj
    const cScores = chapScoresBySubj[bestSubj] || {};
    const rankedChapters = Object.keys(cScores)
      .map(function (ch) { return { chapter: ch, score: cScores[ch] }; })
      .sort(function (a, b) { return b.score - a.score; });

    // If >= 4 different chapters have substantial hits, it's a Full Paper / Mixed subject paper
    let topChapter = 'Full Paper / Mixed';
    if (rankedChapters.length > 0) {
      const top = rankedChapters[0];
      const strongOthers = rankedChapters.slice(1).filter(function (x) { return x.score >= Math.max(2, top.score * 0.45); });
      if (strongOthers.length >= 3) {
        topChapter = 'Full Paper / Mixed';
      } else {
        topChapter = top.chapter;
      }
    }

    return {
      subject: bestSubj,
      subjectScore: bestSubjScore,
      chapter: topChapter,
      topChapters: rankedChapters.slice(0, 3),
      allSubjectScores: subjScores,
    };
  }

  function autoDetectPaperMeta(rawName, defaultTrack, fallbackSubject, pdfText, pageTexts) {
    const cleaned = String(rawName || '')
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[_\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const low = cleaned.toLowerCase();
    const body = String(pdfText || '');
    const bodyClean = stripCoachingNoise(body);
    const fullText = cleaned + '\n' + bodyClean;

    // 1. Detect Track (SSC vs B.Com)
    let sscPts = (fullText.match(/\b(ssc|chsl|cgl|mts|tier\s*[12i]|reasoning|general awareness|general intelligence|adda247|testbook|shift\s*\d)\b/gi) || []).length * 3;
    let bcomPts = (fullText.match(/\b(b\.?com|nbu|north bengal|corporate accounting|income tax|digital fluency|environmental education|gender studies|microfinance|idc|dsc|semester\s*[1-6]|sem\s*[1-6]|hons|amalgamation|goodwill|schedule iii)\b/gi) || []).length * 3;
    if (/\b(ssc|chsl|cgl|mts)\b/i.test(low)) sscPts += 12;
    if (/\b(b\.?com|nbu|corp|tax|dig|env|gender|micro|mffi)\b/i.test(low)) bcomPts += 12;

    let track = defaultTrack === 'ssc' ? 'ssc' : 'bcom';
    if (sscPts > bcomPts && sscPts >= 3) track = 'ssc';
    else if (bcomPts > sscPts && bcomPts >= 3) track = 'bcom';

    // 2. Detect Category (PYQ vs Practice) — explicit Practice/Mock markers outrank generic Tier-I
    const pyqStrong = (fullText.match(/\b(pyq|previous\s*year|held\s*on|similar\s*paper|shift\s*\d|s[1-4]\b|cbcs|hons\s*(?:exam(?:ination)?\s*)?20\d{2}|dsc\s*(?:exam(?:ination)?\s*)?20\d{2}|exam(?:ination)?\s*paper)\b/gi) || []).length;
    const pyqWeak = (fullText.match(/\b(tier\s*[12i])\b/gi) || []).length;
    const pyqPts = pyqStrong * 3 + pyqWeak;
    const pracStrong = (fullText.match(/\b(practice\s*set|practice\s*paper|practice\s*mock|practice\s*sheet|practice\s*test|model\s*practice|mock\s*test|mock\s*\d+|model\s*paper|sample\s*paper|worksheet|assignment|prac(?:tice)?\s*(?:sol|paper|set|mock))\b/gi) || []).length;
    const pracPts = pracStrong * 3;
    const category = (pracPts > pyqPts) ? 'practice' : (pyqPts > 0 ? 'pyq' : 'pyq');

    // 3. Detect Kind (Paper vs Solution) using BOTH filename and deep content density
    const fnameSol = /\b(sol|soln|solution|solutions|ans|answer|answers|key|solved)\b/i.test(low);
    const fnamePaper = /\b(paper|que|question|questions)\b/i.test(low) && !fnameSol;
    const bodySolHits = (bodyClean.match(/(?:^|\n|\s)(?:Answer\s*:|Sol\s*:|Solution\s*:|Explanation\s*:|Correct\s*Answer\s*:|Final\s*Answer\s*:|Working\s*Notes?\s*:|Ans\s*[.:]\s*\(?[a-d1-4]\))/gi) || []).length;
    let kind = 'paper';
    if (fnameSol || bodySolHits >= 3) kind = 'solution';
    else if (fnamePaper) kind = 'paper';

    // 4. Detect Year (preferring filename or "Held on ... 2025", ignoring copyright lines)
    let year = '';
    const fnYr = cleaned.match(/\b(201[5-9]|202[0-9]|2030)\b/);
    const heldYr = bodyClean.match(/(?:held\s*on|exam|paper|hons|dsc|chsl|cgl|sem)[^\n]{0,30}\b(201[5-9]|202[0-9]|2030)\b/i);
    const anyYr = bodyClean.slice(0, 1500).match(/\b(201[5-9]|202[0-9]|2030)\b/);
    if (fnYr) year = fnYr[1];
    else if (heldYr) year = heldYr[1];
    else if (anyYr) year = anyYr[1];
    else year = String(new Date().getFullYear());

    // 5. Score Subject & Chapter
    const header = bodyClean.slice(0, 300);
    const scored = scoreSubjectAndChapter(bodyClean, track, (cleaned + ' ' + header).trim());
    let subject = scored.subjectScore > 0 ? scored.subject : (fallbackSubject || (track === 'ssc' ? 'Maths' : 'corp'));
    let chapter = scored.chapter || 'Full Paper / Mixed';

    // Check explicit filename subject override if body was empty
    if (!bodyClean) {
      if (track === 'ssc') {
        if (/\b(math|maths|quant)\b/i.test(low)) subject = 'Maths';
        else if (/\b(eng|english)\b/i.test(low)) subject = 'English';
        else if (/\b(gk|gs|general\s*knowledge)\b/i.test(low)) subject = 'GK';
        else if (/\b(reason|reasoning)\b/i.test(low)) subject = 'Reasoning';
      } else {
        if (/\b(corp|corporate|acc)\b/i.test(low)) subject = 'corp';
        else if (/\b(tax|income\s*tax)\b/i.test(low)) subject = 'tax';
        else if (/\b(dig|digital)\b/i.test(low)) subject = 'dig';
        else if (/\b(env|evs|environment)\b/i.test(low)) subject = 'env';
        else if (/\b(gender|gs)\b/i.test(low)) subject = 'gs';
        else if (/\b(micro|mffi)\b/i.test(low)) subject = 'mffi';
      }
    }

    const teacher = TEACHERS.find(function (x) { return x.re.test(fullText.slice(0, 600)); });
    if (teacher) {
      track = teacher.track;
      if (teacher.subject) subject = teacher.subject;
      else if (!getChaptersFor(track, subject)[1]) subject = 'corp';
      const again = scoreSubjectAndChapter(bodyClean, track, cleaned);
      chapter = again.subject === subject ? again.chapter : 'Full Paper / Mixed';
    }
    const questions = classifyQuestions(bodyClean, track, subject);
    if (questions) chapter = questions.chapter;

    // 6. Page-by-page Multi-Subject Split Detection (for combined PDFs!)
    const splitPlan = [];
    const unsure = {};
    const havePages = Array.isArray(pageTexts) && pageTexts.length > 0;
    const listed = (havePages && track === 'ssc') ? listQuestions(pageTexts) : { qs: [], tails: [] };
    const byQuestion = listed.qs.length >= 8;
    if (byQuestion) {
      const qs = listed.qs;
      const segs = segmentSections(qs);
      if (segs.length === 1) {
        if (!teacher && segs[0].coverage >= 0.3 && segs[0].agreement >= 0.6 && segs[0].subject !== subject) {
          subject = segs[0].subject;
          chapter = chapterOfQuestions(qs, track, subject).chapter;
          unsure.subject = true;
        }
        if (segs[0].agreement < 0.5) unsure.subject = true;
      } else {
        const isAd = function (p) { const t = stripCoachingNoise(pageTexts[p - 1]); return /test\s*prime/i.test(t) && t.length < 400; };
        segs.forEach(function (seg, g) {
          const nextSeg = segs[g + 1];
          const first = g === 0 ? 1 : qs[seg.from].page;
          let last = pageTexts.length;
          if (nextSeg) {
            const np = qs[nextSeg.from].page;
            // Keep the page that carries the end of this section's last answer.
            last = Math.max(qs[seg.to].page, (listed.tails[np] > 30) ? np : np - 1);
          }
          const pgs = [];
          for (let p = first; p <= last; p++) if (!isAd(p)) pgs.push(p);
          const ch = chapterOfQuestions(qs.slice(seg.from, seg.to + 1), track, seg.subject);
          if (ch.unsure) unsure.chapter = true;
          if (!seg.block || seg.agreement < 0.6 || seg.coverage < 0.3) unsure.split = true;
          splitPlan.push({
            subject: seg.subject,
            subjectName: getSubjectName(track, seg.subject),
            chapter: ch.chapter,
            pages: pgs,
            rangeLabel: 'p.' + pgs[0] + '–' + pgs[pgs.length - 1] + ' (' + pgs.length + 'p)',
          });
        });
        subject = splitPlan[0].subject;
        chapter = 'Full Paper / Mixed';
        // An unreadable page only matters if question numbers go missing around it.
        pageTexts.forEach(function (t, i) {
          if (String(t || '').replace(/\s+/g, '').length >= 20) return;
          const before = qs.filter(function (q) { return q.page < i + 1; }).pop();
          const after = qs.find(function (q) { return q.page > i + 1; });
          if (before && after && after.num !== before.num + 1 && after.num !== 1) unsure.split = true;
        });
      }
    }
    // Fallback when questions are not numbered in a way we can read (and for B.Com).
    if (!byQuestion && havePages && pageTexts.length >= 4) {
      const pageSubjects = [];
      for (let i = 0; i < pageTexts.length; i++) {
        const pt = stripCoachingNoise(pageTexts[i]);
        if (/test\s*prime/i.test(pt) && pt.length < 400) {
          pageSubjects.push({ page: i + 1, subject: null, chapter: null, ad: true });
          continue;
        }
        const ps = scoreSubjectAndChapter(pt, track, '');
        pageSubjects.push({
          page: i + 1,
          subject: ps.subjectScore >= 4 ? ps.subject : (pageSubjects.length ? pageSubjects[pageSubjects.length - 1].subject : subject),
          chapter: ps.chapter,
          ad: false,
        });
      }
      // Group contiguous non-ad pages by subject
      const groups = [];
      pageSubjects.forEach(function (ps) {
        if (ps.ad || !ps.subject) return;
        const last = groups[groups.length - 1];
        if (last && last.subject === ps.subject) {
          last.pages.push(ps.page);
        } else {
          groups.push({ subject: ps.subject, pages: [ps.page] });
        }
      });
      // A one-page blip joins the section before it, so no page is dropped.
      for (let g = groups.length - 1; g >= 0 && groups.length > 1; g--) {
        if (groups[g].pages.length > 1) continue;
        const to = groups[g - 1] || groups[g + 1];
        to.pages = to.pages.concat(groups[g].pages);
        groups.splice(g, 1);
      }
      const bySubj = {};
      groups.forEach(function (g) {
        if (!bySubj[g.subject]) bySubj[g.subject] = [];
        bySubj[g.subject] = bySubj[g.subject].concat(g.pages);
      });
      const distinctSubjs = Object.keys(bySubj);
      if (distinctSubjs.length >= 2) {
        distinctSubjs.forEach(function (s) {
          const pgs = bySubj[s].sort(function (a, b) { return a - b; });
          const joined = pgs.map(function (p) { return pageTexts[p - 1] || ''; }).join('\n');
          const sc = scoreSubjectAndChapter(joined, track, '');
          splitPlan.push({
            subject: s,
            subjectName: getSubjectName(track, s),
            chapter: sc.chapter || 'Full Paper / Mixed',
            pages: pgs,
            rangeLabel: 'p.' + pgs[0] + '–' + pgs[pgs.length - 1] + ' (' + pgs.length + 'p)',
          });
        });
        unsure.split = true;
      }
    }

    // 7. Extract Basic Details (Shift / Date / Set / Mock / Tier)
    const detailTokens = [];
    const patterns = [
      /\b(\d{1,2}\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))\b/i,
      /\b(Shift\s*[-#]?\s*\d+|S[1-4])\b/i,
      /\b(Set\s*[-#]?\s*\d+[A-Z]?)\b/i,
      /\b(Mock\s*[-#]?\s*\d+)\b/i,
      /\b(Tier\s*[-#]?\s*[12I])\b/i,
    ];
    patterns.forEach(function (re) {
      const m = (cleaned + ' ' + bodyClean.slice(0, 600)).match(re);
      if (m && m[1]) {
        const val = m[1].replace(/\s+/g, ' ').trim();
        if (!detailTokens.some(function (t) { return t.toLowerCase() === val.toLowerCase(); })) {
          detailTokens.push(val);
        }
      }
    });
    const details = detailTokens.join(', ');

    // 8. What the detector is not sure about. Anything listed here is shown as "check this".
    const readable = bodyClean.replace(/\s+/g, '').length >= 150;
    if (sscPts === bcomPts || Math.max(sscPts, bcomPts) < 3) unsure.track = true;
    if (!fnYr && !heldYr && !anyYr) unsure.year = true;
    if (pyqPts === pracPts) unsure.type = true;
    if (fnamePaper && bodySolHits >= 3 && bodySolHits < 10) unsure.type = true;
    if (!fnameSol && !fnamePaper && bodySolHits > 0 && bodySolHits < 3) unsure.type = true;
    if (scored.subjectScore < 6) unsure.subject = true;
    if (questions && questions.share >= 0.35 && questions.share < 0.60 && splitPlan.length < 2) unsure.chapter = true;
    if (!questions && !byQuestion && splitPlan.length < 2) {
      const tc = scored.topChapters || [];
      if (tc.length === 0 || (tc.length >= 2 && tc[0].score < tc[1].score * 1.4)) unsure.chapter = true;
    }
    if (!readable) {
      unsure.type = unsure.subject = unsure.chapter = true;
      if (!fnYr) unsure.year = true;
    }
    const check = ['track', 'type', 'year', 'subject', 'chapter', 'split'].filter(function (k) { return unsure[k]; });

    const subjFull = getSubjectName(track, subject);
    const catLbl = category === 'pyq' ? (kind === 'solution' ? 'PYQ Solution' : 'PYQ') : (kind === 'solution' ? 'Practice Solution' : 'Practice Paper');
    const chShort = chapter && chapter !== 'Full Paper / Mixed' ? (' • ' + chapter) : '';
    const title = subjFull + ' - ' + year + ' - ' + catLbl + chShort + (details ? (' (' + details + ')') : '');

    return {
      track: track,
      category: category,
      kind: kind,
      subject: subject,
      subjectName: subjFull,
      chapter: chapter,
      year: year,
      details: details,
      title: title,
      check: check,
      scanned: havePages && !readable,
      signals: (bodySolHits + ' solution markers') + (questions ? (' • ' + questions.total + ' questions, ' + Math.round(questions.share * 100) + '% top chapter') : '') + (teacher ? ' • teacher match' : ''),
      bodyScanned: bodyClean.length > 50,
      topChapters: (questions ? questions.top : scored.topChapters) || [],
      splitPlan: splitPlan,
      pageCount: Array.isArray(pageTexts) ? pageTexts.length : 0,
    };
  }
  window.__sd2AutoDetectPaper = autoDetectPaperMeta;

  const CHECK_LABELS = { track: 'SSC / B.Com', type: 'PYQ, practice or solution', year: 'year', subject: 'subject', chapter: 'chapter', split: 'page ranges' };
  function checkText(keys) {
    return (keys || []).map(function (k) { return CHECK_LABELS[k] || k; }).join(', ');
  }

  function loadLocalPractice() {
    try {
      const raw = localStorage.getItem(PRACTICE_LOCAL_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) { return []; }
  }

  function saveLocalPractice(list) {
    try {
      localStorage.setItem(PRACTICE_LOCAL_KEY, JSON.stringify(list.slice(-250)));
    } catch (_) {}
  }

  function getAllPracticePapers() {
    const deletedSet = new Set(loadDeletedPracticeIds());
    (serverPracticePapers || []).forEach(function (p) {
      if (p && p.id && (p.title === DELETED_TOMBSTONE || p.details === DELETED_TOMBSTONE)) {
        deletedSet.add(p.id);
      }
    });
    const merged = [];
    const seen = new Set();
    const sources = [].concat(serverPracticePapers || [], loadLocalPractice() || [], bundledPracticePapers || []);
    sources.forEach(function (p) {
      if (!p || !p.title) return;
      if (p.title === DELETED_TOMBSTONE || p.details === DELETED_TOMBSTONE) return;
      if (p.id && deletedSet.has(p.id)) return;
      p = unpackPracticeItem(p);
      const key = p.id || (String(p.track || 'bcom') + '|' + String(p.subject || '').toLowerCase() + '|' + String(p.title).toLowerCase());
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(p);
    });
    merged.sort(function (a, b) {
      const yDiff = Number(b.year || 0) - Number(a.year || 0);
      if (yDiff !== 0) return yDiff;
      return String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base', numeric: true });
    });
    return merged;
  }

  function isSolutionItem(item) {
    return item.kind === 'solution' || (!!item.solutionUrl && !item.paperUrl);
  }

  function renderPracticeCardHtml(item) {
    const isSol = isSolutionItem(item);
    const isPhone = item.source === 'phone';
    const openUrl = item.solutionUrl || item.paperUrl || '';
    return (
      '<div class="sd2-prac-card" data-sd2-card-id="' + escapeHtml(item.id || '') + '">' +
      '  <div class="sd2-prac-meta" style="justify-content:space-between;align-items:center;">' +
      '    <div style="display:flex;flex-wrap:wrap;gap:4px;">' +
      (item.year ? '<span class="sd2-prac-tag sd2-prac-tag-yr">' + escapeHtml(item.year) + '</span>' : '') +
      '      <span class="sd2-prac-tag ' + (isSol ? 'sd2-prac-tag-sol' : '') + '">' + (isSol ? '✓ Solution' : '📄 Paper') + '</span>' +
      (item.details ? '<span class="sd2-prac-tag">' + escapeHtml(item.details) + '</span>' : '') +
      (isPhone ? '<span class="sd2-prac-tag">📱 Phone</span>' : '<span class="sd2-prac-tag">☁️ Drive</span>') +
      '    </div>' +
      (isAbhishek() && item.id
        ? '<button type="button" class="sd2-del-btn" data-sd2-del="' + escapeHtml(item.id) + '" title="Delete file">🗑️</button>'
        : '') +
      '  </div>' +
      '  <div style="font-size:12px;font-weight:800;color:#fff;line-height:1.35;">' + escapeHtml(item.title) + '</div>' +
      '  <div class="sd2-prac-btns">' +
      (openUrl
        ? '<a class="sd2-prac-btn ' + (isSol ? 'sd2-prac-sol' : 'sd2-prac-paper') + '" href="' + escapeHtml(openUrl) + '" target="_blank" rel="noopener" ' + (isPhone ? ('download="' + escapeHtml(item.title) + '.pdf"') : '') + '>' + (isSol ? '✓ Open Solution' : '📄 Open Paper') + '</a>'
        : '') +
      '  </div>' +
      '</div>'
    );
  }

  // ---- Hierarchical Track Hub Renderer (4 Tabs -> Year -> Subject -> Ordered Chapters) ----
  function renderHierarchicalHub(track, mountEl) {
    if (!mountEl) return;
    const st = hubState[track];
    const subjects = track === 'ssc' ? SSC_SUBJECTS : BCOM_SUBJECTS;
    const allTrack = getAllPracticePapers().filter(function (p) { return (p.track || 'bcom') === track; });

    // 1. Tab counts
    const tabCounts = {};
    TAB_DEFS.forEach(function (td) { tabCounts[td.id] = 0; });
    allTrack.forEach(function (p) {
      const tid = getTabIdForItem(p);
      tabCounts[tid] = (tabCounts[tid] || 0) + 1;
    });
    const inTab = allTrack.filter(function (p) { return getTabIdForItem(p) === st.tab; });

    // 2. Year pills (shared across ALL 4 tabs so adding a year creates all tabs/subjects/chapters for it!)
    const yearSet = new Set(['2026', '2025', '2024', '2023']);
    loadCustomYears(track).forEach(function (y) { yearSet.add(String(y)); });
    allTrack.forEach(function (p) { if (p.year) yearSet.add(String(p.year)); });
    const years = Array.from(yearSet).sort(function (a, b) { return Number(b) - Number(a); });
    const inYear = st.year === 'All' ? inTab : inTab.filter(function (p) { return String(p.year || '') === st.year; });

    // 3. Subject counts
    const subjCounts = {};
    subjects.forEach(function (s) { subjCounts[s.id] = 0; });
    inYear.forEach(function (p) {
      const sid = String(p.subject || '').toLowerCase();
      const match = subjects.find(function (s) { return s.id.toLowerCase() === sid || s.name.toLowerCase() === sid; });
      if (match) subjCounts[match.id] = (subjCounts[match.id] || 0) + 1;
    });

    const curSubj = subjects.find(function (s) { return s.id === st.subject; }) || subjects[0];
    st.subject = curSubj.id;
    const inSubj = inYear.filter(function (p) {
      const ps = String(p.subject || '').toLowerCase();
      return ps === curSubj.id.toLowerCase() || ps === curSubj.name.toLowerCase();
    });

    // 4. Chapters in exact syllabus sequence
    const chapters = getChaptersFor(track, curSubj.id);
    const byChapter = {};
    chapters.forEach(function (ch) { byChapter[ch] = []; });
    inSubj.forEach(function (p) {
      const ch = p.chapter && byChapter[p.chapter] ? p.chapter : chapters[0];
      byChapter[ch].push(p);
    });

    const activeTabDef = TAB_DEFS.find(function (t) { return t.id === st.tab; }) || TAB_DEFS[0];

    let html = '';
    // Row 1: 4 Category Tabs
    html += '<div class="sd2-hub-tabs">';
    TAB_DEFS.forEach(function (td) {
      const lbl = (track === 'ssc' ? 'SSC ' : 'B.Com ') + td.label.replace(/^[^\w]+/, '');
      const icon = td.label.split(' ')[0];
      html += '<button type="button" class="sd2-hub-tab ' + (td.id === st.tab ? 'sd2-active' : '') + '" data-hub-track="' + track + '" data-hub-tab="' + td.id + '">' +
        icon + ' ' + escapeHtml(td.shortLabel) + ' <span class="sd2-cnt">' + (tabCounts[td.id] || 0) + '</span></button>';
    });
    html += '</div>';

    // Row 2: Year Pills
    html += '<div class="sd2-year-pills">';
    html += '<button type="button" class="sd2-yr-pill ' + (st.year === 'All' ? 'sd2-active' : '') + '" data-hub-track="' + track + '" data-hub-yr="All">All Years (' + inTab.length + ')</button>';
    years.forEach(function (yr) {
      const yCnt = inTab.filter(function (p) { return String(p.year || '') === yr; }).length;
      html += '<button type="button" class="sd2-yr-pill ' + (st.year === yr ? 'sd2-active' : '') + '" data-hub-track="' + track + '" data-hub-yr="' + yr + '">' + yr + (yCnt ? (' (' + yCnt + ')') : '') + '</button>';
    });
    if (isAbhishek()) {
      html += '<button type="button" class="sd2-yr-pill sd2-yr-add" data-hub-add-yr="' + track + '">+ Year</button>';
    }
    html += '</div>';

    // Row 3: Subject Tabs
    html += '<div class="sd2-sub-pills" style="margin-bottom:8px;">';
    subjects.forEach(function (s) {
      html += '<button type="button" class="sd2-sub-pill ' + (s.id === curSubj.id ? 'sd2-active' : '') + '" data-hub-track="' + track + '" data-hub-sub="' + s.id + '">' +
        escapeHtml(s.label) + ' <span class="sd2-cnt">' + (subjCounts[s.id] || 0) + '</span></button>';
    });
    html += '</div>';

    // Row 4: Ordered Syllabus Chapters
    html += '<div class="sd2-ch-list">';
    chapters.forEach(function (ch, idx) {
      const items = byChapter[ch] || [];
      const chKey = track + '|' + st.tab + '|' + curSubj.id + '|' + ch;
      const isOpen = (chKey in st.expandedChapters) ? st.expandedChapters[chKey] : (items.length > 0);
      const numBadge = idx === 0 ? 'ALL' : String(idx).padStart(2, '0');
      html += '<div class="sd2-ch-row ' + (items.length > 0 ? 'sd2-ch-has' : '') + '">';
      html += '  <div class="sd2-ch-head" data-hub-track="' + track + '" data-hub-chkey="' + escapeHtml(chKey) + '">';
      html += '    <div style="display:flex;align-items:center;gap:7px;min-width:0;">';
      html += '      <span class="sd2-ch-num">' + numBadge + '</span>';
      html += '      <span class="sd2-ch-name">' + escapeHtml(ch) + '</span>';
      html += '    </div>';
      html += '    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">';
      html += '      <span class="sd2-ch-badge ' + (items.length > 0 ? 'sd2-ch-badge-on' : '') + '">' + items.length + '</span>';
      if (isAbhishek()) {
        html += '      <button type="button" class="sd2-ch-add" data-hub-add-track="' + track + '" data-hub-add-sub="' + escapeHtml(curSubj.id) + '" data-hub-add-cat="' + activeTabDef.category + '" data-hub-add-kind="' + activeTabDef.kind + '" data-hub-add-ch="' + escapeHtml(ch) + '" title="Add PDF to this chapter">+</button>';
      }
      html += '      <span style="font-size:9px;color:#64748b;">' + (isOpen ? '▲' : '▼') + '</span>';
      html += '    </div>';
      html += '  </div>';
      if (isOpen) {
        html += '  <div class="sd2-ch-body">';
        if (items.length === 0) {
          html += '<div class="sd2-ch-empty">No ' + escapeHtml(activeTabDef.shortLabel) + ' uploaded for this chapter yet.</div>';
        } else {
          html += items.map(renderPracticeCardHtml).join('');
        }
        html += '  </div>';
      }
      html += '</div>';
    });
    html += '</div>';

    mountEl.innerHTML = html;
  }

  function bindHubEvents(mountEl) {
    if (!mountEl || mountEl._sd2HubBound) return;
    mountEl._sd2HubBound = true;
    mountEl.addEventListener('click', function (e) {
      const delBtn = e.target.closest('[data-sd2-del]');
      if (delBtn) {
        e.stopPropagation();
        deletePracticeItem(delBtn.dataset.sd2Del);
        return;
      }
      const addChBtn = e.target.closest('[data-hub-add-ch]');
      if (addChBtn) {
        e.stopPropagation();
        openAddPaperModal(
          addChBtn.dataset.hubAddTrack,
          addChBtn.dataset.hubAddSub,
          addChBtn.dataset.hubAddKind,
          addChBtn.dataset.hubAddCat,
          addChBtn.dataset.hubAddCh
        );
        return;
      }
      const tabBtn = e.target.closest('[data-hub-tab]');
      if (tabBtn) {
        const tr = tabBtn.dataset.hubTrack;
        hubState[tr].tab = tabBtn.dataset.hubTab;
        if (tr === 'ssc') renderSscPracticeCards(); else renderPracticeCards();
        return;
      }
      const addYrBtn = e.target.closest('[data-hub-add-yr]');
      if (addYrBtn) {
        const tr = addYrBtn.dataset.hubAddYr;
        const entered = window.prompt('Enter Year (e.g. 2022, 2021, 2027) — creates all 4 tabs, subjects & chapters for this year:', '2022');
        if (entered && addCustomYear(tr, entered.trim())) {
          hubState[tr].year = entered.trim();
          if (tr === 'ssc') renderSscPracticeCards(); else renderPracticeCards();
        }
        return;
      }
      const yrBtn = e.target.closest('[data-hub-yr]');
      if (yrBtn) {
        const tr = yrBtn.dataset.hubTrack;
        hubState[tr].year = yrBtn.dataset.hubYr;
        if (tr === 'ssc') renderSscPracticeCards(); else renderPracticeCards();
        return;
      }
      const subBtn = e.target.closest('[data-hub-sub]');
      if (subBtn) {
        const tr = subBtn.dataset.hubTrack;
        hubState[tr].subject = subBtn.dataset.hubSub;
        if (tr === 'bcom') {
          activeBcomSubjectId = subBtn.dataset.hubSub;
          const topBar = document.getElementById('sd2BcomSubjectBar');
          if (topBar) topBar.querySelectorAll('.sd2-sub-pill').forEach(function (x) {
            x.classList.toggle('sd2-active', x.dataset.sd2Bsub === activeBcomSubjectId);
          });
        }
        if (tr === 'ssc') renderSscPracticeCards(); else renderPracticeCards();
        return;
      }
      const chHead = e.target.closest('[data-hub-chkey]');
      if (chHead) {
        const tr = chHead.dataset.hubTrack;
        const key = chHead.dataset.hubChkey;
        const cur = hubState[tr].expandedChapters[key];
        hubState[tr].expandedChapters[key] = cur === undefined ? true : !cur;
        if (tr === 'ssc') renderSscPracticeCards(); else renderPracticeCards();
      }
    });
  }

  // ---- Add Practice / PYQ Modal with Ultra-Powerful Smart Detector + Auto-Splitter (Abhishek ONLY) ----
  let addModalState = {
    track: 'ssc',
    source: 'phone',
    manualTitleEdited: false,
    pickedFileUrl: '',
    pickedFileName: '',
    pickedFileObj: null,
    lastDetection: null,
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
      '      <div style="font-size:13.5px;font-weight:800;color:#fff;" id="sd2AddModalTitle">⚡ Smart Add PDF (PYQ / Practice)</div>' +
      '      <div style="font-size:10px;color:#6ee7b7;">Reads PDF content → detects Track, Tab, Year, Subject &amp; Chapter</div>' +
      '    </div>' +
      '    <button type="button" id="sd2AddCloseBtn" class="sd2-pbtn sd2-pbtn-close">✕</button>' +
      '  </div>' +
      '  <div class="sd2-act-tabs" style="grid-template-columns:1fr 1fr;margin-bottom:8px;">' +
      '    <button type="button" class="sd2-act-tab sd2-active" id="sd2SrcPhoneBtn">📱 From Phone</button>' +
      '    <button type="button" class="sd2-act-tab" id="sd2SrcDriveBtn">☁️ From Google Drive</button>' +
      '  </div>' +
      '  <div id="sd2SrcPhoneWrap">' +
      '    <label class="sd2-field-label">Pick PDF from Phone (Auto-Scans Inside Content)</label>' +
      '    <input type="file" id="sd2PhoneFileInput" class="sd2-input" accept=".pdf,application/pdf" />' +
      '    <div id="sd2PhoneFileHint" style="font-size:10px;color:#94a3b8;margin-top:3px;">Scans PDF text page-by-page to classify Year, Subject, Chapter &amp; Paper/Solution.</div>' +
      '  </div>' +
      '  <div id="sd2SrcDriveWrap" style="display:none;">' +
      '    <label class="sd2-field-label">Google Drive Share Link</label>' +
      '    <input type="url" id="sd2DriveUrlInput" class="sd2-input" placeholder="https://drive.google.com/file/d/..." />' +
      '    <label class="sd2-field-label">File Name / Description (for Smart Detector)</label>' +
      '    <input type="text" id="sd2DriveNameInput" class="sd2-input" placeholder="e.g. SSC_CHSL_Maths_Trigonometry_2025_PYQ_Sol.pdf" />' +
      '  </div>' +
      '  <div id="sd2DetectPreview" style="display:none;margin-top:8px;padding:9px 10px;border-radius:10px;background:rgba(16,185,129,0.1);border:1px solid rgba(52,211,153,0.35);font-size:10.5px;color:#d1fae5;"></div>' +
      '  <div id="sd2SplitPreview" style="display:none;margin-top:8px;padding:10px;border-radius:10px;background:rgba(99,102,241,0.14);border:1px solid rgba(129,140,248,0.45);font-size:10.5px;color:#e0e7ff;"></div>' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;">' +
      '    <div>' +
      '      <label class="sd2-field-label">Exam / Track</label>' +
      '      <select id="sd2PaperTrack" class="sd2-select"><option value="ssc">SSC CHSL</option><option value="bcom">B.Com 4th Sem</option></select>' +
      '    </div>' +
      '    <div>' +
      '      <label class="sd2-field-label">Tab (PYQ / Practice)</label>' +
      '      <select id="sd2PaperTab" class="sd2-select">' +
      '        <option value="pyq_paper">📜 PYQ Paper</option>' +
      '        <option value="pyq_sol">✓ PYQ Solution</option>' +
      '        <option value="prac_paper">📝 Practice Paper</option>' +
      '        <option value="prac_sol">✅ Practice Solution</option>' +
      '      </select>' +
      '    </div>' +
      '  </div>' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '    <div>' +
      '      <label class="sd2-field-label">Subject</label>' +
      '      <select id="sd2PaperSubject" class="sd2-select"></select>' +
      '    </div>' +
      '    <div>' +
      '      <label class="sd2-field-label">Year</label>' +
      '      <input type="text" id="sd2PaperYear" class="sd2-input" placeholder="2025" maxlength="10" />' +
      '    </div>' +
      '  </div>' +
      '  <label class="sd2-field-label">Chapter (Exact Syllabus Sequence)</label>' +
      '  <select id="sd2PaperChapter" class="sd2-select"></select>' +
      '  <label class="sd2-field-label">Shift / Set / Extra Details</label>' +
      '  <input type="text" id="sd2PaperDetails" class="sd2-input" placeholder="e.g. 13 Nov, Shift 2, Tier 1" />' +
      '  <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px;">' +
      '    <label class="sd2-field-label" style="margin:0;">Final File Name (Auto-Renamed • Editable)</label>' +
      '    <button type="button" id="sd2AutoRenameBtn" style="background:none;border:0;color:#60a5fa;font-size:10.5px;font-weight:700;cursor:pointer;">↻ Auto-Name</button>' +
      '  </div>' +
      '  <input type="text" id="sd2PaperTitle" class="sd2-input" style="margin-top:4px;" />' +
      '  <div id="sd2AddPaperErr" class="sd2-link-err"></div>' +
      '  <div style="display:flex;gap:8px;margin-top:12px;">' +
      '    <button type="button" id="sd2SavePaperBtn" class="sd2-add-btn" style="flex:1;padding:10px;">Save to Selected Tab &amp; Chapter</button>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(mod);

    mod.addEventListener('click', function (e) {
      if (e.target === mod) { closeAddPaperModal(); closeUniversalAddModal(); }
    });
    document.getElementById('sd2AddCloseBtn').addEventListener('click', closeAddPaperModal);

    const srcPhoneBtn = document.getElementById('sd2SrcPhoneBtn');
    const srcDriveBtn = document.getElementById('sd2SrcDriveBtn');
    const srcPhoneWrap = document.getElementById('sd2SrcPhoneWrap');
    const srcDriveWrap = document.getElementById('sd2SrcDriveWrap');
    const detectPrev = document.getElementById('sd2DetectPreview');
    const splitPrev = document.getElementById('sd2SplitPreview');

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
    const tabSel = document.getElementById('sd2PaperTab');
    const subjSel = document.getElementById('sd2PaperSubject');
    const chapSel = document.getElementById('sd2PaperChapter');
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
      populateChapters(track, subjSel.value);
    }

    function populateChapters(track, subjId, selectedChap) {
      const chs = getChaptersFor(track, subjId);
      chapSel.innerHTML = chs.map(function (c, i) {
        const prefix = i === 0 ? '00 • ' : (String(i).padStart(2, '0') + ' • ');
        return '<option value="' + escapeHtml(c) + '">' + escapeHtml(prefix + c) + '</option>';
      }).join('');
      if (selectedChap && chs.indexOf(selectedChap) !== -1) {
        chapSel.value = selectedChap;
      }
    }

    function rebuildAutoTitle(force) {
      if (addModalState.manualTitleEdited && !force) return;
      const subjName = getSubjectName(trackSel.value, subjSel.value);
      const yr = (yearInp.value || '').trim() || String(new Date().getFullYear());
      const td = TAB_DEFS.find(function (t) { return t.id === tabSel.value; }) || TAB_DEFS[0];
      const ch = chapSel.value && chapSel.value !== 'Full Paper / Mixed' ? (' • ' + chapSel.value) : '';
      const det = (detInp.value || '').trim();
      titleInp.value = subjName + ' - ' + yr + ' - ' + td.shortLabel + ch + (det ? (' (' + det + ')') : '');
    }

    function pageRanges(pages) {
      const out = [];
      pages.slice().sort(function (a, b) { return a - b; }).forEach(function (p) {
        const last = out[out.length - 1];
        if (last && p === last[1] + 1) last[1] = p; else out.push([p, p]);
      });
      return out.map(function (r) { return r[0] === r[1] ? r[0] : r[0] + '-' + r[1]; }).join(', ');
    }

    function parseRanges(str, max) {
      const pages = [];
      String(str).split(',').forEach(function (part) {
        const m = /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/.exec(part);
        const from = m ? Number(m[1]) : 0;
        const to = m ? Number(m[2] || m[1]) : 0;
        if (!m || from < 1 || to < from || to > max) throw new Error('Check the page numbers: ' + part);
        for (let p = from; p <= to; p++) pages.push(p);
      });
      return pages;
    }

    function renderDetectionBoxes(meta) {
      addModalState.lastDetection = meta;
      const td = TAB_DEFS.find(function (t) { return t.category === meta.category && t.kind === meta.kind; }) || TAB_DEFS[0];
      if (detectPrev) {
        const topCh = (meta.topChapters || []).map(function (c) { return c.chapter; }).join(', ');
        detectPrev.style.display = '';
        detectPrev.innerHTML =
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">' +
          '  <strong>⚡ Smart Detector</strong>' +
          '  <span style="font-size:9.5px;background:rgba(16,185,129,0.25);padding:2px 6px;border-radius:6px;">' + (meta.bodyScanned ? ('PDF Scanned • ' + meta.pageCount + 'p') : 'Filename Scan') + '</span>' +
          '</div>' +
          '<div>Route: <strong>' + (meta.track === 'ssc' ? 'SSC' : 'B.Com') + ' → ' + escapeHtml(td.shortLabel) + ' → ' + escapeHtml(meta.year) + ' → ' + escapeHtml(meta.subjectName) + ' → ' + escapeHtml(meta.chapter) + '</strong></div>' +
          (meta.check.length ? '<div role="alert" style="margin-top:4px;color:#fbbf24;font-weight:800;">⚠️ Check this: ' + escapeHtml(checkText(meta.check)) + '</div>' : '') +
          (meta.scanned ? '<div style="color:#fbbf24;font-size:10px;">This PDF looks scanned, so its text could not be read.</div>' : '') +
          (meta.splitPlan.length >= 2 ? '<div style="color:#fbbf24;font-size:10px;">Mixed paper: use Auto-Split below. Save adds the whole file under one subject.</div>' : '') +
          (topCh ? '<div style="font-size:9.5px;color:#a7f3d0;margin-top:2px;">Detected topics: ' + escapeHtml(topCh) + '</div>' : '') +
          '<div style="font-size:9.5px;color:#94a3b8;margin-top:2px;">Signals: ' + escapeHtml(meta.signals) + '</div>';
      }
      if (splitPrev) {
        if (meta.splitPlan && meta.splitPlan.length >= 2 && addModalState.pickedFileObj) {
          splitPrev.style.display = '';
          splitPrev.innerHTML =
            '<div style="font-weight:800;margin-bottom:4px;">✂️ Multi-Subject PDF Detected (' + meta.splitPlan.length + ' Sections)</div>' +
            '<div style="display:grid;gap:3px;margin-bottom:8px;">' +
            meta.splitPlan.map(function (sp) {
              const list = meta.track === 'ssc' ? SSC_SUBJECTS : BCOM_SUBJECTS;
              return '<div class="sd2-split-row" style="display:flex;gap:6px;">' +
                '<select class="sd2-select" style="flex:1;min-width:0;">' + list.map(function (s) {
                  return '<option value="' + escapeHtml(s.id) + '"' + (s.id === sp.subject ? ' selected' : '') + '>' + escapeHtml(s.name) + '</option>';
                }).join('') + '</select>' +
                '<input class="sd2-select" style="width:42%;" aria-label="Pages" value="' + pageRanges(sp.pages) + '">' +
                '</div>';
            }).join('') +
            '</div>' +
            '<button type="button" id="sd2AutoSplitBtn" class="sd2-add-btn" style="width:100%;padding:8px;background:linear-gradient(135deg,#6366f1,#4f46e5);">⚡ Auto-Split &amp; Add All ' + meta.splitPlan.length + ' Subject PDFs</button>';
          const splitBtn = document.getElementById('sd2AutoSplitBtn');
          if (splitBtn) {
            splitBtn.addEventListener('click', function () { runAutoSplitAndSave(meta); });
          }
        } else {
          splitPrev.style.display = 'none';
          splitPrev.innerHTML = '';
        }
      }
    }

    async function runAutoSplitAndSave(meta) {
      const btn = document.getElementById('sd2AutoSplitBtn');
      const errBox = document.getElementById('sd2AddPaperErr');
      if (!addModalState.pickedFileObj || !meta || !meta.splitPlan || meta.splitPlan.length < 2) return;
      try {
        if (meta.check.indexOf('split') !== -1 && !window.confirm('Check this: the detector is not sure about these page ranges. Have you checked them?')) return;
        if (btn) { btn.disabled = true; btn.textContent = '⏳ Splitting PDF pages...'; }
        const PDFLib = await ensurePdfLib();
        const bytes = await addModalState.pickedFileObj.arrayBuffer();
        const srcDoc = await PDFLib.PDFDocument.load(bytes);
        const td = TAB_DEFS.find(function (t) { return t.id === tabSel.value; }) || TAB_DEFS[0];
        const yr = (yearInp.value || '').trim() || meta.year;
        const det = (detInp.value || '').trim() || meta.details;
        const local = loadLocalPractice();
        // Check every row before saving anything.
        const plan = Array.from(document.querySelectorAll('#sd2SplitPreview .sd2-split-row')).map(function (row, i) {
          const subject = row.querySelector('select').value;
          const sp = meta.splitPlan[i];
          return {
            subject: subject,
            subjectName: getSubjectName(trackSel.value, subject),
            chapter: subject === sp.subject ? sp.chapter : 'Full Paper / Mixed',
            pages: parseRanges(row.querySelector('input').value, srcDoc.getPageCount()),
          };
        });

        for (let i = 0; i < plan.length; i++) {
          const sp = plan[i];
          if (btn) btn.textContent = '⏳ Creating ' + sp.subjectName + ' (' + (i + 1) + '/' + plan.length + ')...';
          const outDoc = await PDFLib.PDFDocument.create();
          const indices = sp.pages.map(function (p) { return p - 1; }).filter(function (idx) { return idx >= 0 && idx < srcDoc.getPageCount(); });
          const copied = await outDoc.copyPages(srcDoc, indices);
          copied.forEach(function (pg) { outDoc.addPage(pg); });
          const outBytes = await outDoc.save();
          const blob = new Blob([outBytes], { type: 'application/pdf' });
          const fName = (td.kind === 'solution' ? 'SOL_' : 'PAPER_') + sp.subject + '_' + yr + '.pdf';
          const fileObj = new File([blob], fName, { type: 'application/pdf' });
          const ref = await stashFile(fileObj);
          const itemTitle = sp.subjectName + ' - ' + yr + ' - ' + td.shortLabel + (det ? (' (' + det + ')') : '');
          const item = {
            id: 'pp_' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 5),
            track: trackSel.value,
            category: td.category,
            kind: td.kind,
            subject: sp.subject,
            chapter: sp.chapter || 'Full Paper / Mixed',
            year: yr,
            details: det,
            title: itemTitle,
            source: 'phone',
            paperUrl: td.kind === 'paper' ? ref : '',
            solutionUrl: td.kind === 'solution' ? ref : '',
            addedBy: 'Abhishek',
            addedAtMs: Date.now(),
          };
          local.push(item);
          queueUpload('/v2/practice', item);
        }
        saveLocalPractice(local);
        addCustomYear(trackSel.value, yr);
        hubState[trackSel.value].tab = td.id;
        hubState[trackSel.value].year = yr;
        closeAddPaperModal();
        closeUniversalAddModal();
        renderSscPracticeCards();
        renderPracticeCards();
        enqueueEvent('pdf', trackSel.value === 'ssc' ? 'SSC' : 'B.Com', 'Auto-split ' + meta.splitPlan.length + ' PDFs');
      } catch (e) {
        if (errBox) errBox.textContent = 'Auto-split failed: ' + (e && e.message ? e.message : 'Error');
        if (btn) { btn.disabled = false; btn.textContent = '⚡ Retry Auto-Split'; }
      }
    }

    function applyAutoDetect(rawName, pdfText, pageTexts) {
      if (!rawName && !pdfText) return;
      const meta = autoDetectPaperMeta(rawName, trackSel.value, subjSel.value, pdfText, pageTexts);
      trackSel.value = meta.track;
      const td = TAB_DEFS.find(function (t) { return t.category === meta.category && t.kind === meta.kind; }) || TAB_DEFS[0];
      tabSel.value = td.id;
      populateSubjects(meta.track, meta.subject);
      populateChapters(meta.track, meta.subject, meta.chapter);
      yearInp.value = meta.year;
      detInp.value = meta.details;
      addModalState.manualTitleEdited = false;
      titleInp.value = meta.title;
      renderDetectionBoxes(meta);
    }

    trackSel.addEventListener('change', function () { populateSubjects(trackSel.value); rebuildAutoTitle(false); });
    subjSel.addEventListener('change', function () { populateChapters(trackSel.value, subjSel.value); rebuildAutoTitle(false); });
    [tabSel, chapSel, yearInp, detInp].forEach(function (el) {
      el.addEventListener('input', function () { rebuildAutoTitle(false); });
      el.addEventListener('change', function () { rebuildAutoTitle(false); });
    });
    titleInp.addEventListener('input', function () { addModalState.manualTitleEdited = true; });
    document.getElementById('sd2AutoRenameBtn').addEventListener('click', function () {
      addModalState.manualTitleEdited = false;
      rebuildAutoTitle(true);
    });

    phoneInp.addEventListener('change', async function () {
      const f = phoneInp.files && phoneInp.files[0];
      if (!f) return;
      addModalState.pickedFileName = f.name;
      addModalState.pickedFileObj = f;
      addModalState.pickedFileUrl = '';
      const hint = document.getElementById('sd2PhoneFileHint');
      if (hint) hint.textContent = '🔍 Reading PDF content page-by-page...';

      // Fast pass on filename first
      applyAutoDetect(f.name, '', []);

      addModalState.pickedFileUrl = '';
      // Deep pass: read PDF text via pdf.js
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        try {
          const pdf = await readPdfText(f);
          if (addModalState.pickedFileObj !== f) return;
          applyAutoDetect(f.name + ' ' + pdf.info, pdf.pages.join('\n'), pdf.pages);
          if (pdf.total > pdf.pages.length) document.getElementById('sd2SplitPreview').style.display = 'none';
        } catch (err) {
          if (hint) hint.textContent = '⚠️ Deep scan skipped (offline/image PDF) — using smart filename detection.';
        }
      }

      stashFile(f).then(function (ref) {
        addModalState.pickedFileUrl = ref;
        if (hint) hint.textContent = '✓ "' + f.name + '" ready. Tap Save (or Auto-Split above).';
      }).catch(function (e) { if (hint) hint.textContent = e.message; });
    });

    driveNameInp.addEventListener('input', function () {
      if ((driveNameInp.value || '').trim().length >= 4) {
        applyAutoDetect(driveNameInp.value.trim(), '', []);
      }
    });

    document.getElementById('sd2SavePaperBtn').addEventListener('click', function () {
      if (!isAbhishek()) return;
      const errBox = document.getElementById('sd2AddPaperErr');
      const track = trackSel.value;
      const td = TAB_DEFS.find(function (t) { return t.id === tabSel.value; }) || TAB_DEFS[0];
      const subject = subjSel.value;
      const chapter = chapSel.value || 'Full Paper / Mixed';
      const year = (yearInp.value || '').trim() || String(new Date().getFullYear());
      const details = (detInp.value || '').trim();
      const title = (titleInp.value || '').trim();

      let fileUrl = '';
      if (addModalState.source === 'phone') {
        fileUrl = addModalState.pickedFileUrl;
        if (!fileUrl) { if (errBox) errBox.textContent = 'Please select a PDF from your phone first.'; return; }
      } else {
        fileUrl = (document.getElementById('sd2DriveUrlInput').value || '').trim();
        if (!/^https?:\/\//i.test(fileUrl)) { if (errBox) errBox.textContent = 'Please paste a valid Google Drive link.'; return; }
      }
      if (!title) { if (errBox) errBox.textContent = 'Please enter a file name.'; return; }
      if (errBox) errBox.textContent = '';

      const item = {
        id: 'pp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        track: track,
        category: td.category,
        kind: td.kind,
        subject: subject,
        chapter: chapter,
        year: year,
        details: details,
        title: title,
        source: addModalState.source,
        paperUrl: td.kind === 'paper' ? fileUrl : '',
        solutionUrl: td.kind === 'solution' ? fileUrl : '',
        addedBy: 'Abhishek',
        addedAtMs: Date.now(),
      };

      const local = loadLocalPractice();
      local.push(item);
      saveLocalPractice(local);
      queueUpload('/v2/practice', item);

      addCustomYear(track, year);
      // Jump view to the exact tab/subject/chapter where it was saved
      hubState[track].tab = td.id;
      hubState[track].year = year;
      hubState[track].subject = subject;
      hubState[track].expandedChapters[track + '|' + td.id + '|' + subject + '|' + chapter] = true;

      closeAddPaperModal();
      closeUniversalAddModal();
      renderPracticeCards();
      renderSscPracticeCards();
      enqueueEvent('pdf', track === 'ssc' ? 'SSC' : 'B.Com', 'Added ' + title);
    });

    mod._populateSubjects = populateSubjects;
    mod._populateChapters = populateChapters;
    mod._setSource = setSource;
    mod._rebuildAutoTitle = rebuildAutoTitle;
    return mod;
  }

  function openAddPaperModal(track, subjectId, defaultKind, defaultCategory, defaultChapter) {
    if (!isAbhishek()) return;
    const mod = ensureAddPaperModal();
    const tr = track === 'ssc' ? 'ssc' : 'bcom';
    const kind = defaultKind === 'solution' ? 'solution' : 'paper';
    const cat = defaultCategory === 'practice' ? 'practice' : 'pyq';
    const tabId = (cat === 'pyq') ? (kind === 'solution' ? 'pyq_sol' : 'pyq_paper') : (kind === 'solution' ? 'prac_sol' : 'prac_paper');

    addModalState.track = tr;
    addModalState.manualTitleEdited = false;
    addModalState.pickedFileUrl = '';
    addModalState.pickedFileName = '';
    addModalState.pickedFileObj = null;

    document.getElementById('sd2PaperTrack').value = tr;
    document.getElementById('sd2PaperTab').value = tabId;
    mod._populateSubjects(tr, subjectId || (tr === 'ssc' ? 'Maths' : 'corp'));
    mod._populateChapters(tr, document.getElementById('sd2PaperSubject').value, defaultChapter || 'Full Paper / Mixed');
    document.getElementById('sd2PaperYear').value = String(new Date().getFullYear());
    document.getElementById('sd2PaperDetails').value = '';
    document.getElementById('sd2PhoneFileInput').value = '';
    document.getElementById('sd2DriveUrlInput').value = '';
    document.getElementById('sd2DriveNameInput').value = '';
    document.getElementById('sd2PhoneFileHint').textContent = 'Scans PDF text page-by-page to classify Year, Subject, Chapter & Paper/Solution.';
    document.getElementById('sd2DetectPreview').style.display = 'none';
    document.getElementById('sd2SplitPreview').style.display = 'none';
    document.getElementById('sd2AddPaperErr').textContent = '';
    mod._setSource('phone');
    mod._rebuildAutoTitle(true);
    mod.classList.add('sd2-show');
  }

  function closeAddPaperModal() {
    const mod = document.getElementById('sd2AddPaperModal');
    if (mod) mod.classList.remove('sd2-show');
  }

  // ---- SSC PYQs & Practice Hub (#sd2SscPracticeBar inside #view-ssc) ----
  function renderSscPracticeCards() {
    if (typeof renderLibrary === 'function') renderLibrary();
    const wrap = document.getElementById('sd2SscPracticeList');
    if (!wrap) return;
    bindHubEvents(wrap);
    renderHierarchicalHub('ssc', wrap);
  }

  function setupSscPracticeBar() {
    const viewSsc = document.getElementById('view-ssc');
    if (!viewSsc || document.getElementById('sd2SscPracticeBar')) return;

    const bar = document.createElement('div');
    bar.id = 'sd2SscPracticeBar';
    bar.innerHTML =
      '<div class="sd2-ssc-head-row" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;">' +
      '  <button type="button" id="sd2SscPracToggle" style="background:none;border:0;color:#fff;font-size:12.5px;font-weight:800;cursor:pointer;display:flex;align-items:center;gap:6px;padding:0;">' +
      '    <span>📚 SSC PYQs &amp; Practice Hub</span>' +
      '    <span id="sd2SscPracCaret" style="font-size:10px;color:#94a3b8;">▲</span>' +
      '  </button>' +
      (isAbhishek()
        ? '<button type="button" id="sd2SscAddSmartBtn" class="sd2-add-btn">⚡ + Add / Smart Detect</button>'
        : '<span style="font-size:9.5px;color:#94a3b8;font-weight:700;">🔒 Read-Only</span>') +
      '</div>' +
      '<div id="sd2SscPracBody" style="margin-top:8px;">' +
      '  <div id="sd2SscFormulaList" class="space-y-2 mb-2"></div>' +
      '  <div id="sd2SscPracticeList"></div>' +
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

    const addSmart = document.getElementById('sd2SscAddSmartBtn');
    if (addSmart) {
      addSmart.addEventListener('click', function () {
        const td = TAB_DEFS.find(function (t) { return t.id === hubState.ssc.tab; }) || TAB_DEFS[0];
        openAddPaperModal('ssc', hubState.ssc.subject, td.kind, td.category);
      });
    }

    renderSscPracticeCards();
  }

  // ---- B.Com Subject-First Hub + PYQs & Practice Hierarchical Hub ----
  function applyBcomSubjectFilter() {
    const subj = BCOM_SUBJECTS.find(function (s) { return s.id === activeBcomSubjectId; }) || BCOM_SUBJECTS[0];
    hubState.bcom.subject = subj.id;

    const sylBtn = document.querySelector('#sdBcomSylPills [data-sdbcom-sub="' + subj.id + '"]');
    if (sylBtn) sylBtn.click();

    const grid = document.getElementById('bcomVideoGrid');
    const unitPillsWrap = document.getElementById('bcomUnitPills');
    if (unitPillsWrap) {
      unitPillsWrap.querySelectorAll('.bcom-unit-pill').forEach(function (p) {
        const u = p.dataset.unit;
        if (u === 'All') p.style.display = subj.units.length > 1 ? '' : 'none';
        else p.style.display = subj.units.includes(u) ? '' : 'none';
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
        emptyNote.innerHTML = 'No lectures added yet for <strong>' + escapeHtml(subj.name) + '</strong>.<br><span style="font-size:10px;color:#64748b;">Switch to Corp. A/c or Income Tax above.</span>';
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
    syncUniversalAddButtons();
    renderDynamicPyqRadar();
  }

  function renderPracticeCards() {
    if (typeof renderLibrary === 'function') renderLibrary();
    const container = document.getElementById('sd2PracticeList');
    if (!container) return;
    bindHubEvents(container);
    renderHierarchicalHub('bcom', container);
    if (typeof renderDynamicPyqRadar === 'function') renderDynamicPyqRadar();
  }

  function setupBcomPhase4() {
    const viewBcom = document.getElementById('view-bcom');
    if (!viewBcom) return;

    if (!document.getElementById('sd2BcomSubjectBar')) {
      const subBar = document.createElement('div');
      subBar.id = 'sd2BcomSubjectBar';
      subBar.innerHTML =
        '<div style="font-size:10.5px;font-weight:800;color:#94a3b8;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.04em;">Select B.Com Subject</div>' +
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
      pBtn.textContent = '📚 PYQs & Practice';
      btnBar.appendChild(pBtn);

      const desiredOrder = ['syllabus', 'videos', 'practice', 'radar', 'pdfs', 'routine'];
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
        '      <div class="text-xs font-bold text-white">📚 B.Com PYQs &amp; Practice Hub</div>' +
        '      <div class="text-[11px] text-slate-400">' + (isAbhishek() ? 'Year → Subject → Syllabus Chapters • Smart PDF Detector' : 'Read-only (Only Abhishek can add)') + '</div>' +
        '    </div>' +
        (isAbhishek()
          ? '<button type="button" id="sd2BcomAddSmartBtn" class="sd2-add-btn">⚡ + Add / Smart Detect</button>'
          : '') +
        '  </div>' +
        '  <div id="sd2PracticeList"></div>' +
        '</div>';
      viewBcom.appendChild(panel);

      const bcomAddSmart = document.getElementById('sd2BcomAddSmartBtn');
      if (bcomAddSmart) {
        bcomAddSmart.addEventListener('click', function () {
          const td = TAB_DEFS.find(function (t) { return t.id === hubState.bcom.tab; }) || TAB_DEFS[0];
          openAddPaperModal('bcom', hubState.bcom.subject, td.kind, td.category);
        });
      }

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
        let gmoT = null;
        const gmo = new MutationObserver(function () {
          if (injectingNative) return;
          if (gmoT) clearTimeout(gmoT);
          gmoT = setTimeout(applyBcomSubjectFilter, 250);
        });
        gmo.observe(grid, { childList: true });
      }
      loadPracticeData();
    }

    setTimeout(applyBcomSubjectFilter, 120);
  }

  let bundledPracticeLoaded = false;
  let lastServerPracticeSig = '';
  let practiceReqSeq = 0;
  function loadPracticeData() {
    if (!bundledPracticeLoaded) {
      bundledPracticeLoaded = true;
      fetch('./practice.json')
        .then(function (r) { return r.json(); })
        .then(function (data) {
          bundledPracticePapers = (data && Array.isArray(data.papers)) ? data.papers : [];
          renderPracticeCards();
          renderSscPracticeCards();
          renderDynamicPyqRadar();
        })
        .catch(function () {
          bundledPracticePapers = [];
          renderPracticeCards();
          renderSscPracticeCards();
        });
    }

    if (navigator.onLine) {
      const seq = ++practiceReqSeq;
      return apiFetch('/v2/practice', 'GET')
        .then(function (r) {
          if (seq !== practiceReqSeq) return false;
          if (r && r.ok && Array.isArray(r.papers)) {
            let sig = '';
            try { sig = JSON.stringify(r.papers); } catch (_) { sig = String(Date.now()); }
            if (sig !== lastServerPracticeSig) {
              lastServerPracticeSig = sig;
              serverPracticePapers = r.papers;
              renderPracticeCards();
              renderSscPracticeCards();
              renderDynamicPyqRadar();
            }
            return true;
          }
          return false;
        })
        .catch(function () { return false; });
    }
    return Promise.resolve(false);
  }


  // ---- Automatic Lock-Screen Role Sync (zero in-app switcher!) ----
  let lastKnownUser = detectUser();

  function refreshRoleGatedUi() {
    const curUser = detectUser();
    const isAbhi = curUser === 'abhishek';
    if (!isAbhi) {
      closeAddPaperModal();
      closeUniversalAddModal();
    }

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
    const targets = [document.getElementById('loginScreen'), document.getElementById('appShell')].filter(Boolean);
    if (!targets.length) return;
    let obsTimer = null;
    let lastLoginHidden = (function () {
      const ls = document.getElementById('loginScreen');
      return !!(ls && ls.classList.contains('hidden'));
    })();
    const mo = new MutationObserver(function () {
      if (obsTimer) clearTimeout(obsTimer);
      obsTimer = setTimeout(function () {
        const cur = detectUser();
        const ls = document.getElementById('loginScreen');
        const loginHidden = !!(ls && ls.classList.contains('hidden'));
        if (cur !== lastKnownUser) {
          lastLoginHidden = loginHidden;
          refreshRoleGatedUi();
        } else if (loginHidden !== lastLoginHidden) {
          lastLoginHidden = loginHidden;
          if (loginHidden) {
            autoLinkOnDialerUnlock();
            indexCatalogVideos(true);
            refreshRoleGatedUi();
          } else {
            applyPermanentProfileLock();
          }
        }
      }, 120);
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

  const LECTURE_DELETED_KEY = 'sd2_lectures_deleted_v1';
  function loadDeletedLectureIds() {
    try { return JSON.parse(localStorage.getItem(LECTURE_DELETED_KEY) || '[]'); } catch (_) { return []; }
  }
  function saveDeletedLectureIds(ids) {
    try { localStorage.setItem(LECTURE_DELETED_KEY, JSON.stringify(Array.from(new Set(ids)).slice(-300))); } catch (_) {}
  }
  function deleteAddedContentItem(itemId, title) {
    if (!isAbhishek() || !itemId) return;
    if (!window.confirm('Delete "' + (title || 'this lecture') + '" from StudyDuo?')) return;
    const local = loadLocalContent().filter(function (x) { return x.id !== itemId; });
    saveLocalContent(local);
    serverContentItems = (serverContentItems || []).filter(function (x) { return x.id !== itemId; });
    const del = loadDeletedLectureIds();
    del.push(itemId);
    saveDeletedLectureIds(del);
    try { queueUpload('/v2/content', { id: itemId, area: 'lecture', track: 'bcom', subject: '', unit: '', seq: 0, year: '', kind: 'paper', channel: '', details: DELETED_TOMBSTONE, title: DELETED_TOMBSTONE, url: '', paperUrl: '', solutionUrl: '', source: 'drive', addedAtMs: Date.now() }); } catch (_) {}
    renderAllAddedContent();
    renderDynamicPyqRadar();
    refreshWatchBadges();
  }

  function getAllAddedContent() {
    const deletedSet = new Set(loadDeletedLectureIds());
    (serverContentItems || []).forEach(function (it) {
      if (it && it.id && (it.title === DELETED_TOMBSTONE || it.details === DELETED_TOMBSTONE)) {
        deletedSet.add(it.id);
      }
    });
    const merged = [];
    const seen = new Set();
    [].concat(serverContentItems || [], loadLocalContent() || []).forEach(function (it) {
      if (!it || !it.title) return;
      if (it.title === DELETED_TOMBSTONE || it.details === DELETED_TOMBSTONE) return;
      if (it.id && deletedSet.has(it.id)) return;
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

  let lastServerContentSig = '';
  let contentReqSeq = 0;
  function loadServerContent() {
    if (!navigator.onLine) return Promise.resolve(false);
    const seq = ++contentReqSeq;
    return apiFetch('/v2/content', 'GET')
      .then(function (r) {
        if (seq !== contentReqSeq) return false;
        if (r && r.ok && Array.isArray(r.items)) {
          let sig = '';
          try { sig = JSON.stringify(r.items); } catch (_) { sig = String(Date.now()); }
          if (sig !== lastServerContentSig) {
            lastServerContentSig = sig;
            serverContentItems = r.items;
            indexCatalogVideos(true);
            renderAllAddedContent();
            renderDynamicPyqRadar();
            refreshWatchBadges();
          }
          return true;
        }
        return false;
      })
      .catch(function () { return false; });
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
      ((isAbhishek() && item.id) ? ('<button type="button" class="sd2-del-btn" data-sd2-lec-del="' + escapeHtml(item.id) + '" title="Delete lecture">🗑️</button>') : '') +
      '  <a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer" class="rbx-btn rbx-btn-blue w-9 h-9 text-xs shrink-0 flex items-center justify-center" title="' + escapeHtml(item.title) + '">▶</a>' +
      '</div>';
    const dBtn = div.querySelector('[data-sd2-lec-del]');
    if (dBtn) dBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); deleteAddedContentItem(item.id, item.title); });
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
      '<div class="flex items-center gap-1.5 shrink-0">' +
      ((isAbhishek() && item.id) ? ('<button type="button" class="sd2-del-btn" data-sd2-lec-del="' + escapeHtml(item.id) + '" title="Delete lecture">🗑️</button>') : '') +
      '  <a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer" class="rbx-btn rbx-btn-blue w-9 h-9 text-xs shrink-0 flex items-center justify-center" title="' + escapeHtml(item.title) + '">▶</a>' +
      '</div>';
    const dBtn = div.querySelector('[data-sd2-lec-del]');
    if (dBtn) dBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); deleteAddedContentItem(item.id, item.title); });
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

      // 3. Area-Specific Files (Syllabus / PYQs / Notes / Formulas) rendered natively inside their exact panels
      [
        { area: 'syllabus', panelId: 'bcom-panel-syllabus', track: 'bcom' },
        { area: 'notes', panelId: 'bcom-panel-pdfs', track: 'bcom' },
        { area: 'formula', panelId: 'bcom-panel-pdfs', track: 'bcom' },
        { area: 'syllabus', panelId: 'ssc-panel-syllabus', track: 'ssc' },
        { area: 'notes', panelId: 'sscNotesGrid', track: 'ssc' },
        { area: 'pyq', panelId: 'sscPyqGrid', track: 'ssc' },
        { area: 'formula', panelId: 'sscFormulaGrid', track: 'ssc' },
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

      // Also mirror all SSC added files (syllabus/notes/pyq/formula) into #sscFilesGrid
      const sscFilesGrid = document.getElementById('sscFilesGrid');
      if (sscFilesGrid) {
        sscFilesGrid.querySelectorAll('[data-sd2-area="ssc-all-files"]').forEach(function (n) { n.remove(); });
        const sscAllFiles = all.filter(function (it) {
          return it.track === 'ssc' && it.area !== 'lecture' &&
            (!it.subject || activeSscPracticeSub === 'All' || it.subject === activeSscPracticeSub);
        });
        sscAllFiles.forEach(function (it) {
          const card = buildNativeFileCard(it);
          card.dataset.sd2Area = 'ssc-all-files';
          sscFilesGrid.appendChild(card);
        });
      }

      if (typeof renderDynamicPyqRadar === 'function') renderDynamicPyqRadar();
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


  // ==================== v20270121 CROSS-TAB SMART DETECTOR BRAIN + TAILORED SECTION PROFILES ====================
  const AREA_UI_PROFILES = {
    lecture: {
      icon: '🎬',
      title: 'Smart Add Lecture',
      subtitle: 'YouTube video or playlist • Auto-maps Subject, Unit & PYQ Radar',
      saveText: '🎬 Add Lecture to StudyDuo',
      unitLabel: 'Unit / Chapter',
      unitPh: 'e.g. Unit I / Trigonometry',
      metaLabel: 'Channel / Teacher',
      metaPh: 'e.g. Gagan Pratap / Chapter Commerce',
      titlePh: 'e.g. Unit I — Issue of Shares Lecture 1',
      showLec: true, showFile: false, showUnit: true, showSeq: true, showMeta: true, showKind: false,
    },
    syllabus: {
      icon: '📋',
      title: 'Smart Add Syllabus',
      subtitle: 'Official curriculum PDF • Auto-detects Track, Subject & Sem/Year',
      saveText: '📋 Add Syllabus to StudyDuo',
      unitLabel: 'Semester / Module',
      unitPh: 'e.g. 4th Sem / Tier I & II',
      metaLabel: 'Year / Session',
      metaPh: 'e.g. 2026-27',
      titlePh: 'e.g. NBU B.Com 4th Sem Corporate Accounting Syllabus',
      showLec: false, showFile: true, showUnit: false, showSeq: false, showMeta: true, showKind: false,
    },
    notes: {
      icon: '📝',
      title: 'Smart Add Study Notes',
      subtitle: 'Class notes or revision PDF • Auto-files to Subject & Unit/Chapter',
      saveText: '📝 Add Notes to StudyDuo',
      unitLabel: 'Unit / Chapter',
      unitPh: 'e.g. Unit III Goodwill / Polity',
      metaLabel: 'Year / Source',
      metaPh: 'e.g. Handwritten / 2026',
      titlePh: 'e.g. Unit III Goodwill Valuation Revision Notes',
      showLec: false, showFile: true, showUnit: true, showSeq: true, showMeta: false, showKind: false,
    },
    pyq: {
      icon: '🎯',
      title: 'Smart Add PYQ',
      subtitle: 'Previous year paper or solution • Syncs live to PYQ Radar',
      saveText: '🎯 Add PYQ to StudyDuo',
      unitLabel: 'Unit / Shift / Paper',
      unitPh: 'e.g. Unit I / 13 Nov Shift 2',
      metaLabel: 'Exam Year',
      metaPh: 'e.g. 2026',
      titlePh: 'e.g. NBU 2026 Major Corporate Accounting PYQ',
      showLec: false, showFile: true, showUnit: true, showSeq: false, showMeta: true, showKind: true,
    },
    formula: {
      icon: '📐',
      title: 'Smart Add Formula Sheet',
      subtitle: 'Formulas, identities & shortcuts • Auto-maps Subject & Chapter',
      saveText: '📐 Add Formula Sheet',
      unitLabel: 'Chapter / Topic',
      unitPh: 'e.g. Mensuration 3D / Trigonometry',
      metaLabel: 'Year / Tag',
      metaPh: 'e.g. Quick Sheet',
      titlePh: 'e.g. SSC Maths All Trigonometry Formulas Sheet',
      showLec: false, showFile: true, showUnit: true, showSeq: true, showMeta: false, showKind: false,
    },
    practice: {
      icon: '📄',
      title: 'Smart Add Practice / Mock',
      subtitle: 'Mock tests & practice sets • Auto-detects Set, Year & Paper/Solution',
      saveText: '📄 Add Practice Paper',
      unitLabel: 'Chapter / Set #',
      unitPh: 'e.g. Mock 5 / Full Paper',
      metaLabel: 'Year',
      metaPh: 'e.g. 2026',
      titlePh: 'e.g. SSC CHSL 2026 Maths Mock Test 1',
      showLec: false, showFile: true, showUnit: true, showSeq: false, showMeta: true, showKind: true,
    },
  };

  function detectBcomUnit(text, subject) {
    const low = String(text || '').toLowerCase();
    if (subject === 'corp') {
      if (/\b(unit\s*[-:]?\s*iv\s*[- ]?b|unit\s*4\s*[- ]?b|amalgamation|absorption|as[-\s]?14|purchase\s+consideration)\b/i.test(low)) return 'Unit IV-B';
      if (/\b(unit\s*[-:]?\s*iv\s*[- ]?a|unit\s*4\s*[- ]?a|internal\s+reconstruction|capital\s+reduction)\b/i.test(low)) return 'Unit IV-A';
      if (/\b(unit\s*[-:]?\s*v\b|unit\s*5\b|holding\s+compan(?:y|ies)|consolidated\s+balance|as[-\s]?21|subsidiary|minority\s+interest)\b/i.test(low)) return 'Unit V';
      if (/\b(unit\s*[-:]?\s*iii\b|unit\s*3\b|goodwill|valuation\s+of\s+shares?|super\s+profit|capitalisation\s+method)\b/i.test(low)) return 'Unit III';
      if (/\b(unit\s*[-:]?\s*ii\b|unit\s*2\b|final\s+accounts?|schedule\s*iii|schedule\s*3|proforma\s+balance)\b/i.test(low)) return 'Unit II';
      if (/\b(unit\s*[-:]?\s*i\b|unit\s*1\b|issue\s+of\s+shares?|pro[-\s]?rata|forfeiture|re[-\s]?issue|buy[-\s]?back(?:\s+of\s+shares?)?|bonus\s+shares?|redemption\s+of\s+pref(?:erence)?|debentures?)\b/i.test(low)) return 'Unit I';
    }
    const um = low.match(/\bunit\s*[-:]?\s*(iv\s*[- ]?[ab]|i{1,3}|v|[1-5](?:\s*[- ]?[ab])?)\b/i);
    if (um) {
      const tok = um[1].toUpperCase().replace(/\s+/g, '');
      const numMap = { '1': 'I', '2': 'II', '3': 'III', '4': 'IV', '4A': 'IV-A', '4B': 'IV-B', '5': 'V' };
      return 'Unit ' + (numMap[tok] || tok);
    }
    return '';
  }

  function detectSmartArea(rawText, url, fallbackArea) {
    if (url && parseYouTubeUrl(url)) return 'lecture';
    const low = String(rawText || '').toLowerCase();
    const scores = { lecture: 0, syllabus: 0, notes: 0, pyq: 0, practice: 0, formula: 0 };

    function add(area, re, wt) {
      const m = low.match(re);
      if (m) scores[area] += wt;
    }

    add('formula', /\b(formula|formulas|formulae|cheat\s*sheet|cheatsheet|sutra|identities|short\s*tricks?|shortcuts?|theorem\s*sheet|all\s+formulas?)\b/i, 9);
    add('syllabus', /\b(syllabus|curriculum|course\s*structure|cbcs\s+syllabus|nep\s+syllabus|exam\s+pattern|detailed\s+syllabus|unit[-\s]?wise\s+syllabus)\b/i, 10);
    add('pyq', /\b(pyq|pyqs|previous\s+year|past\s+paper|held\s+on|shift\s*[-#]?\s*[1-4]|s[1-4]\b|tier[-\s]?[12i]\s+paper|hons\s+20\d\d|dsc\s+20\d\d|major\s+20\d\d|question\s+paper\s+20\d\d|solved\s+20\d\d)\b/i, 7);
    add('pyq', /\b(2019|2020|2021|2022|2023|2024|2025|2026)\s*(hons|dsc|major|prog|paper|pyq|solved|tier)\b/i, 6);
    add('practice', /\b(mock\s*test|mock\s*[-#]?\s*\d+|practice\s*set|practice\s*paper|model\s*paper|sample\s*paper|test\s*series|similar\s*paper|expected\s+questions|worksheet|dpp)\b/i, 8);
    add('notes', /\b(notes?|handwritten|class\s+notes|revision\s+notes|summary|capsule|one[-\s]?liner|handout|short\s+notes|lecture\s+notes|book\s+pdf|textbook|study\s+material)\b/i, 7);
    add('lecture', /\b(lecture|lec\s*[-#]?\s*\d+|playlist|one\s+shot|marathon|full\s+video|youtube|youtu\.be|class\s*[-#]?\s*\d+\s+by|part\s*[-#]?\s*\d+\s+video)\b/i, 7);

    let bestArea = fallbackArea || 'notes';
    let bestScore = 0;
    Object.keys(scores).forEach(function (a) {
      if (scores[a] > bestScore) {
        bestScore = scores[a];
        bestArea = a;
      }
    });
    return bestScore > 0 ? bestArea : (fallbackArea || 'notes');
  }

  function smartDetectUniversal(rawText, opts) {
    const o = opts || {};
    const url = String(o.url || '');
    const body = String(o.pdfBody || '');
    const combined = (String(rawText || '') + ' ' + body).trim();
    const low = combined.toLowerCase();

    // 1. High-precision Track + Subject pre-boosts for short titles (lectures, notes, formulas, syllabi)
    let hintTrack = o.currentTrack || '';
    let hintSubj = o.currentSubject || '';
    let strongTrack = '';
    let strongSubj = '';

    const bcomStrong = [
      ['corp', /\b(corporate\s+account(?:ing|s)?|corp\.?\s*a\/c|acfimaj|bmngmaj|comdscb|issue\s+of\s+shares?|forfeiture|pro[-\s]?rata|goodwill\s+valuation|valuation\s+of\s+goodwill|valuation\s+of\s+shares?|amalgamation|as[-\s]?14|holding\s+compan(?:y|ies)|consolidated\s+balance|as[-\s]?21|internal\s+reconstruction|capital\s+reduction|schedule\s*iii|buy[-\s]?back(?:\s+of\s+shares?)?|redemption\s+of\s+pref(?:erence)?)\b/i],
      ['tax', /\b(income\s+tax|residential\s+status|heads?\s+of\s+income|salary\s+income|house\s+property|capital\s+gains?|pgbp|deductions?\s+u\/s|80c\b|80d\b|itr\b|assessment\s+year|previous\s+year\s+tax|agricultural\s+income|tax\s+law)\b/i],
      ['dig', /\b(digital\s+fluency|cloud\s+computing|internet\s+of\s+things|\biot\b|cyber\s*security|big\s+data|artificial\s+intelligence|machine\s+learning|blockchain|e[-\s]?governance|digital\s+literacy|spreadsheet\s+basics)\b/i],
      ['env', /\b(environmental\s+education|env\.?\s*ed|ecosystem|biodiversity|climate\s+change|global\s+warming|greenhouse|pollution\s+control|sustainable\s+development|solid\s+waste|ozone\s+depletion|wildlife\s+conservation)\b/i],
      ['gs', /\b(gender\s+stud(?:y|ies)|gender\s+sensitiz(?:ation|ing)?|patriarchy|feminis[mt]|women\s+empowerment|sex\s+and\s+gender|gender\s+equality|gender\s+stereotypes?|glass\s+ceiling|domestic\s+violence\s+act)\b/i],
      ['mffi', /\b(microfinance|micro[-\s]?finance|self\s+help\s+group|\bshg\b|nabard|grameen\s+bank|financial\s+inclusion|\bmfi\b|microcredit|micro[-\s]?credit|mudra\s+yojana|jlg\b|joint\s+liability\s+group)\b/i],
    ];
    for (let i = 0; i < bcomStrong.length; i++) {
      if (bcomStrong[i][1].test(low)) {
        strongTrack = 'bcom';
        strongSubj = bcomStrong[i][0];
        break;
      }
    }

    if (!strongSubj) {
      const sscStrong = [
        ['Maths', /\b(trigonometry|mensuration|geometry|algebra|number\s+system|percentage|profit\s*(?:&|and)\s*loss|compound\s+interest|simple\s+interest|time\s*(?:&|and)\s*work|pipe\s*(?:&|and)\s*cistern|boat\s*(?:&|and)\s*stream|mixture\s*(?:&|and)\s*alligation|gagan\s+pratap|aditya\s+ranjan|rakesh\s+yadav|abhinay\s+maths|quant(?:itative)?\s+aptitude|ssc\s+maths?|chsl\s+maths?)\b/i],
        ['English', /\b(synonyms?|antonyms?|idioms?\s*(?:&|and)?\s*phrases?|one[-\s]?word\s+substitution|cloze\s+test|active\s*(?:&|and)?\s*passive|direct\s*(?:&|and)?\s*indirect|narration|spot\s+the\s+error|sentence\s+improvement|para[-\s]?jumble|blackbook|neetu\s+singh|rani\s+mam|english\s+grammar|vocabulary|ssc\s+english|chsl\s+english)\b/i],
        ['Reasoning', /\b(coding[-\s]?decoding|syllogism|blood\s+relation|number\s+series|analogy|mirror\s+image|water\s+image|paper\s+folding|dice\s+reasoning|seating\s+arrangement|venn\s+diagram|non[-\s]?verbal|piyush\s+varshney|vikramjeet|ssc\s+reasoning|chsl\s+reasoning|general\s+intelligence)\b/i],
        ['GK', /\b(lucent|parmar\s+ssc|polity|indian\s+constitution|modern\s+history|ancient\s+history|medieval\s+history|geography\s+of\s+india|static\s+gk|current\s+affairs|five\s+year\s+plan|physics\s+gk|biology\s+gk|chemistry\s+gk|general\s+awareness|general\s+knowledge|ssc\s+gk|chsl\s+gk)\b/i],
      ];
      for (let i = 0; i < sscStrong.length; i++) {
        if (sscStrong[i][1].test(low)) {
          strongTrack = 'ssc';
          strongSubj = sscStrong[i][0];
          break;
        }
      }
    }

    if (strongTrack) hintTrack = strongTrack;
    if (strongSubj) hintSubj = strongSubj;

    const base = autoDetectPaperMeta(rawText || '', hintTrack || 'ssc', hintSubj || '', body, o.pageTexts || []);
    const finalTrack = strongTrack || base.track;
    const finalSubj = strongSubj || base.subject;
    const finalArea = o.forceArea ? detectSmartArea(combined, url, o.currentArea) : (o.currentArea || detectSmartArea(combined, url, 'notes'));
    const unit = finalTrack === 'bcom' ? detectBcomUnit(combined, finalSubj) : '';
    const finalKind = (/\b(solution|solutions|solved|answer\s*key|key\s+pdf|ans\s*key)\b/i.test(low) && !/\b(unsolved|question\s+paper\s+only)\b/i.test(low))
      ? 'solution'
      : base.kind;
    const finalCategory = finalArea === 'pyq' ? 'pyq' : (finalArea === 'practice' ? 'practice' : base.category);

    return Object.assign({}, base, {
      area: finalArea,
      track: finalTrack,
      subject: finalSubj,
      subjectName: getSubjectName(finalTrack, finalSubj),
      unit: unit,
      kind: finalKind,
      category: finalCategory,
      isPlaylist: !!(url && parseYouTubeUrl(url) && parseYouTubeUrl(url).list),
    });
  }

  function ensureUniversalAddModal() {
    let mod = document.getElementById('sd2UniAddModal');
    if (mod) return mod;
    mod = document.createElement('div');
    mod.id = 'sd2UniAddModal';
    mod.className = 'sd2-modal-backdrop';
    mod.innerHTML =
      '<div class="sd2-modal-box">' +
      '  <div class="sd2-modal-head">' +
      '    <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">' +
      '      <div id="sd2UniIconBadge" style="width:32px;height:32px;border-radius:10px;background:rgba(59,130,246,0.2);border:1px solid rgba(99,102,241,0.45);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;">⚡</div>' +
      '      <div style="min-width:0;">' +
      '        <div id="sd2UniModalTitle" style="font-size:13.5px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">+ Add to StudyDuo</div>' +
      '        <div id="sd2UniModalSub" style="font-size:10px;color:#6ee7b7;">Abhishek only • Smart Detect tailored to this section</div>' +
      '      </div>' +
      '    </div>' +
      '    <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">' +
      '      <button type="button" id="sd2UniSettingsBtn" class="sd2-pbtn" title="Switch Section / Track" style="padding:4px 8px;font-size:12px;">⚙️</button>' +
      '      <button type="button" id="sd2UniCloseBtn" class="sd2-pbtn sd2-pbtn-close">✕</button>' +
      '    </div>' +
      '  </div>' +
      '  <div id="sd2UniScopeRow" style="display:none;grid-template-columns:1fr 1fr;gap:8px;padding:7px 8px;margin-bottom:4px;border-radius:10px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.18);">' +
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
      '        <option value="bcom">B.Com 4th Sem</option>' +
      '      </select>' +
      '    </div>' +
      '  </div>' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '    <div>' +
      '      <label class="sd2-field-label">Subject</label>' +
      '      <select id="sd2UniSubject" class="sd2-select"></select>' +
      '    </div>' +
      '    <div id="sd2UniUnitWrap">' +
      '      <label id="sd2UniUnitLbl" class="sd2-field-label">Unit / Topic</label>' +
      '      <input type="text" id="sd2UniUnit" class="sd2-input" placeholder="e.g. Unit I / Algebra" />' +
      '    </div>' +
      '  </div>' +
      '  <div id="sd2UniSeqMetaRow" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '    <div id="sd2UniSeqWrap">' +
      '      <label class="sd2-field-label">Sequence # (Syllabus Order)</label>' +
      '      <input type="number" id="sd2UniSeq" class="sd2-input" min="1" max="999" placeholder="e.g. 1" />' +
      '    </div>' +
      '    <div id="sd2UniYearWrap">' +
      '      <label id="sd2UniMetaLbl" class="sd2-field-label">Year / Channel</label>' +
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
      '  <div id="sd2UniDetectBanner" style="display:none;margin-top:7px;padding:7px 9px;border-radius:9px;background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.35);font-size:10px;color:#d1fae5;"></div>' +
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

    const settingsBtn = document.getElementById('sd2UniSettingsBtn');
    const scopeRow = document.getElementById('sd2UniScopeRow');
    if (settingsBtn && scopeRow) {
      settingsBtn.addEventListener('click', function () {
        const open = scopeRow.style.display === 'grid';
        scopeRow.style.display = open ? 'none' : 'grid';
      });
    }

    function syncAreaUi() {
      const prof = AREA_UI_PROFILES[areaSel.value] || AREA_UI_PROFILES.notes;
      const trackLbl = trackSel.value === 'ssc' ? 'SSC CHSL' : 'B.Com 4th Sem';
      const iconEl = document.getElementById('sd2UniIconBadge');
      const titleH = document.getElementById('sd2UniModalTitle');
      const subH = document.getElementById('sd2UniModalSub');
      const saveB = document.getElementById('sd2UniSaveBtn');
      const unitW = document.getElementById('sd2UniUnitWrap');
      const unitL = document.getElementById('sd2UniUnitLbl');
      const seqW = document.getElementById('sd2UniSeqWrap');
      const metaW = document.getElementById('sd2UniYearWrap');
      const metaL = document.getElementById('sd2UniMetaLbl');
      const seqMetaRow = document.getElementById('sd2UniSeqMetaRow');

      if (iconEl) iconEl.textContent = prof.icon;
      if (titleH) titleH.textContent = prof.title + ' • ' + trackLbl;
      if (subH) subH.textContent = prof.subtitle;
      if (saveB) saveB.textContent = prof.saveText;
      document.getElementById('sd2UniLecWrap').style.display = prof.showLec ? '' : 'none';
      document.getElementById('sd2UniFileWrap').style.display = prof.showFile ? '' : 'none';
      document.getElementById('sd2UniKindBox').style.display = prof.showKind ? '' : 'none';
      if (unitW) unitW.style.display = prof.showUnit ? '' : 'none';
      if (unitL) unitL.textContent = prof.unitLabel;
      unitInp.placeholder = prof.unitPh;
      if (seqW) seqW.style.display = prof.showSeq ? '' : 'none';
      if (metaW) metaW.style.display = prof.showMeta ? '' : 'none';
      if (metaL) metaL.textContent = prof.metaLabel;
      metaInp.placeholder = prof.metaPh;
      titleInp.placeholder = prof.titlePh;
      if (seqMetaRow) { seqMetaRow.style.display = (prof.showSeq || prof.showMeta) ? 'grid' : 'none'; seqMetaRow.style.gridTemplateColumns = (prof.showSeq && prof.showMeta) ? '1fr 1fr' : '1fr'; }
    }

    function setSrc(src) {
      uniState.source = src;
      document.getElementById('sd2UniSrcPhone').classList.toggle('sd2-active', src === 'phone');
      document.getElementById('sd2UniSrcDrive').classList.toggle('sd2-active', src === 'drive');
      document.getElementById('sd2UniPhoneBox').style.display = src === 'phone' ? '' : 'none';
      document.getElementById('sd2UniDriveBox').style.display = src === 'drive' ? '' : 'none';
    }

    areaSel.addEventListener('change', syncAreaUi);
    trackSel.addEventListener('change', function () { populateSubj(trackSel.value); syncAreaUi(); });
    document.getElementById('sd2UniSrcPhone').addEventListener('click', function () { setSrc('phone'); });
    document.getElementById('sd2UniSrcDrive').addEventListener('click', function () { setSrc('drive'); });

    function showUniBanner(msg) {
      const b = document.getElementById('sd2UniDetectBanner');
      if (!b) return;
      if (!msg) { b.style.display = 'none'; b.innerHTML = ''; return; }
      b.style.display = '';
      b.innerHTML = msg;
    }

    function applyUniSmartDetect(rawText, pdfBody, forceArea, pageTexts) {
      if (!rawText && !pdfBody) return;
      const meta = smartDetectUniversal(rawText || '', {
        currentArea: areaSel.value,
        currentTrack: trackSel.value,
        currentSubject: subjSel.value,
        url: ytInp.value || '',
        pdfBody: pdfBody || '',
        pageTexts: pageTexts || [],
        forceArea: !!forceArea,
      });
      uniState.chapter = meta.chapter;
      uniState.category = meta.category;
      if (forceArea && meta.area && areaSel.value !== 'lecture') {
        areaSel.value = meta.area;
      }
      trackSel.value = meta.track;
      populateSubj(meta.track, meta.subject);
      syncAreaUi();
      kindSel.value = meta.kind;
      if (areaSel.value !== 'lecture' && meta.year) {
        metaInp.value = meta.year;
      }
      if (meta.unit) {
        unitInp.value = meta.unit;
      } else if (meta.chapter && meta.chapter !== 'Full Paper / Mixed') {
        const unitOnly = meta.track === 'bcom' && /^Unit [IVX]+(-[AB])?/.exec(meta.chapter);
        unitInp.value = unitOnly ? unitOnly[0] : meta.chapter;
      } else if (meta.details && !unitInp.value) {
        unitInp.value = meta.details;
      }
      if (!titleInp.value || forceArea) titleInp.value = meta.title;
      if (!seqInp.value) {
        seqInp.value = 1 + getAllAddedContent().reduce(function (max, x) {
          return x.area === areaSel.value && x.track === meta.track && x.subject === meta.subject ? Math.max(max, Number(x.seq) || 0) : max;
        }, 0);
      }
      const relevant = meta.check.filter(function (k) {
        return areaSel.value === 'practice' || k === 'track' || k === 'subject' || k === 'chapter';
      });
      showUniBanner('⚡ <strong>Smart Detected:</strong> ' +
        (meta.track === 'ssc' ? 'SSC' : 'B.Com 4th Sem') + ' → ' + escapeHtml(meta.subjectName) +
        (meta.chapter ? (' → ' + escapeHtml(meta.chapter)) : '') +
        (areaSel.value !== 'lecture' ? (' • ' + escapeHtml(meta.year)) : '') +
        (relevant.length ? '<br><strong style="color:#fbbf24;">⚠️ Check this: ' + escapeHtml(checkText(relevant)) + '</strong>' : '') +
        (meta.splitPlan.length >= 2 ? '<br><span style="color:#fbbf24;">Mixed paper: this screen saves it under one subject. Use Smart Add PDF to split it.</span>' : ''));
    }

    // Smart YouTube URL auto-detector (fetches real title + channel via noembed & classifies Subject/Chapter!)
    let ytFetchTimer = null;
    ytInp.addEventListener('input', function () {
      const url = (ytInp.value || '').trim();
      const parsed = parseYouTubeUrl(url);
      if (!parsed) return;
      clearTimeout(ytFetchTimer);
      ytFetchTimer = setTimeout(function () {
        const isPlaylistOnly = !!(parsed.list && !parsed.v);
        showUniBanner(isPlaylistOnly ? '🎬 Fetching YouTube playlist details...' : '🔍 Fetching YouTube lecture details...');
        const tryFetchMeta = function (endpoint) {
          const ac = typeof AbortController === 'function' ? new AbortController() : null;
          const tid = ac ? setTimeout(function () { try { ac.abort(); } catch (_) {} }, 7000) : null;
          return fetch(endpoint, ac ? { signal: ac.signal } : undefined)
            .then(function (r) { if (!r.ok) throw new Error('HTTP'); return r.json(); })
            .finally(function () { if (tid) clearTimeout(tid); });
        };
        tryFetchMeta('https://www.youtube.com/oembed?url=' + encodeURIComponent(url) + '&format=json')
          .catch(function () { return tryFetchMeta('https://noembed.com/embed?url=' + encodeURIComponent(url)); })
          .then(function (data) {
            if (data && data.title) {
              titleInp.value = data.title;
              if (data.author_name && !metaInp.value) metaInp.value = data.author_name;
              applyUniSmartDetect(data.title + ' ' + (data.author_name || ''), '', false);
            } else {
              showUniBanner(isPlaylistOnly
                ? '🎬 Playlist link ready — type title below (e.g. Unit I Shares Playlist) for auto-classify.'
                : '⚡ YouTube link ready — type or paste title below for Subject & Chapter auto-detect.');
            }
          })
          .catch(function () {
            showUniBanner(isPlaylistOnly
              ? '🎬 Playlist link ready — type title below (e.g. Unit I Shares Playlist) for auto-classify.'
              : '⚡ YouTube link ready — type or paste title below for Subject & Chapter auto-detect.');
          });
      }, 350);
    });

    // Live title auto-detector when typing/pasting
    let titleTimer = null;
    titleInp.addEventListener('input', function () {
      const val = (titleInp.value || '').trim();
      if (val.length < 5) return;
      clearTimeout(titleTimer);
      titleTimer = setTimeout(function () {
        applyUniSmartDetect(val + ' ' + (metaInp.value || ''), '', false);
      }, 400);
    });

    // Deep PDF content scan on file pick in Universal Add (Formula / Notes / Syllabus / Practice)
    phoneInp.addEventListener('change', async function () {
      const f = phoneInp.files && phoneInp.files[0];
      if (!f) return;
      applyUniSmartDetect(f.name, '', true);
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        showUniBanner('🔍 Scanning PDF content to detect Subject, Chapter & Year...');
        try {
          const pdf = await readPdfText(f);
          applyUniSmartDetect(f.name + ' ' + pdf.info, pdf.pages.join('\n'), true, pdf.pages);
        } catch (_) {}
      }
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

      if (getChaptersFor(track, subject).indexOf(uniState.chapter) !== -1) item.chapter = uniState.chapter;
      if (area === 'practice') {
        item.category = uniState.category || 'practice';
        addCustomYear(track, item.year);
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
    uniState.chapter = '';
    uniState.category = '';
    document.getElementById('sd2UniErr').textContent = '';
    const scopeR = document.getElementById('sd2UniScopeRow'); if (scopeR) scopeR.style.display = 'none';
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

  function getActiveSscSubject() {
    const activePill = document.querySelector('#sscSubjectPills .ssc-subj-pill.rbx-btn-blue, #sscSubjectPills .ssc-subj-pill.active, .ssc-subj-pill.rbx-btn-blue');
    if (activePill && activePill.dataset && activePill.dataset.subj) {
      return activePill.dataset.subj;
    }
    return activeSscPracticeSub || 'All';
  }

  function getActiveBcomSubjectObj() {
    return BCOM_SUBJECTS.find(function (s) { return s.id === activeBcomSubjectId; }) || BCOM_SUBJECTS[0];
  }

  function ensureSmartDetectBar(container, barId, isAbhi, config) {
    if (!container) return;
    let bar = document.getElementById(barId);
    if (!isAbhi) {
      if (bar) bar.remove();
      return;
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = barId;
      bar.className = 'sd2-smart-bar';
      if (config.position === 'bottom') {
        container.appendChild(bar);
      } else {
        container.insertBefore(bar, container.firstChild);
      }
    }
    bar.innerHTML =
      '<div class="sd2-smart-bar-info">' +
      '  <span class="sd2-smart-bar-title">' + escapeHtml(config.title) + '</span>' +
      (config.subtitle ? '  <span class="sd2-smart-bar-sub">' + escapeHtml(config.subtitle) + '</span>' : '') +
      '</div>' +
      '<div class="sd2-smart-bar-btns">' +
      '  <button type="button" class="sd2-smart-btn" data-sd2-smart-trigger="1">' + escapeHtml(config.btnText) + '</button>' +
      '</div>';
    const trig = bar.querySelector('[data-sd2-smart-trigger="1"]');
    if (trig) {
      trig.onclick = function () {
        if (config.mode === 'paper') {
          openAddPaperModal(config.track, config.subject, config.kind || 'pyq', config.category || 'paper');
        } else {
          openUniversalAddModal(config.area || 'lecture', config.track, config.subject);
        }
      };
    }
  }

  function syncUniversalAddButtons() {
    const isAbhi = isAbhishek();
    const sscSub = getActiveSscSubject();
    const sscTargetSub = sscSub === 'All' ? 'Maths' : sscSub;
    const bcomSubObj = getActiveBcomSubjectObj();
    const bcomSubName = bcomSubObj ? bcomSubObj.name : 'Corporate Accounting';

    // 1. SSC Top Practice bar buttons
    const sscBar = document.getElementById('sd2SscPracticeBar');
    if (sscBar && sscBar.firstElementChild) {
      let btn = document.getElementById('sd2SscAddLecBtn');
      if (isAbhi && !btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'sd2SscAddLecBtn';
        btn.className = 'sd2-add-btn';
        btn.style.background = 'linear-gradient(135deg, #2563eb, #1d4ed8)';
        btn.textContent = '⚡ Smart Detect (Lecture/File)';
        btn.addEventListener('click', function () {
          const cur = getActiveSscSubject();
          openUniversalAddModal('lecture', 'ssc', cur === 'All' ? 'Maths' : cur);
        });
        sscBar.firstElementChild.appendChild(btn);
      } else if (!isAbhi && btn) {
        btn.remove();
      }
      let sfBtn = document.getElementById('sd2SscAddFormulaBtn');
      if (isAbhi && !sfBtn) {
        sfBtn = document.createElement('button');
        sfBtn.type = 'button';
        sfBtn.id = 'sd2SscAddFormulaBtn';
        sfBtn.className = 'sd2-add-btn';
        sfBtn.style.background = 'linear-gradient(135deg, #7c3aed, #6d28d9)';
        sfBtn.textContent = '+ Add Formula';
        sfBtn.addEventListener('click', function () {
          const cur = getActiveSscSubject();
          openUniversalAddModal('formula', 'ssc', cur === 'All' ? 'Maths' : cur);
        });
        sscBar.firstElementChild.appendChild(sfBtn);
      } else if (!isAbhi && sfBtn) {
        sfBtn.remove();
      }
    }

    // 2. SSC Smart Detect Bars in EVERY section (Lectures Top + Bottom for All & each Subject, Syllabus, Notes, Files, PYQs, Formulas)
    const sscLecPanel = document.getElementById('ssc-panel-lectures');
    if (sscLecPanel) {
      ensureSmartDetectBar(sscLecPanel, 'sd2SmartSscLecTop', isAbhi, {
        title: 'SSC Lectures (' + sscSub + ')',
        subtitle: 'Auto-detects subject, chapter & sequence',
        btnText: '⚡ Smart Detect • Add Lecture',
        area: 'lecture',
        track: 'ssc',
        subject: sscTargetSub,
        position: 'top',
      });
      ensureSmartDetectBar(sscLecPanel, 'sd2SmartSscLecBot', isAbhi, {
        title: 'Add to ' + sscSub + ' Lectures',
        subtitle: 'Paste YouTube link or upload file with Smart Detect',
        btnText: '⚡ + Smart Detect Lecture',
        area: 'lecture',
        track: 'ssc',
        subject: sscTargetSub,
        position: 'bottom',
      });
    }
    ensureSmartDetectBar(document.getElementById('ssc-panel-syllabus'), 'sd2SmartSscSyl', isAbhi, {
      title: 'SSC Syllabus (' + sscSub + ')',
      subtitle: 'Upload PDF/Image with Smart Detect',
      btnText: '⚡ Smart Detect • Add Syllabus',
      area: 'syllabus',
      track: 'ssc',
      subject: sscTargetSub,
      position: 'top',
    });
    ensureSmartDetectBar(document.getElementById('ssc-panel-notes'), 'sd2SmartSscNotes', isAbhi, {
      title: 'SSC Notes (' + sscSub + ')',
      subtitle: 'Auto-files notes to subject & chapter',
      btnText: '⚡ Smart Detect • Add Notes',
      area: 'notes',
      track: 'ssc',
      subject: sscTargetSub,
      position: 'top',
    });
    ensureSmartDetectBar(document.getElementById('ssc-panel-files'), 'sd2SmartSscFiles', isAbhi, {
      title: 'SSC Files (' + sscSub + ')',
      subtitle: 'Smart Detect auto-routes PDFs, PYQs & notes',
      btnText: '⚡ Smart Detect • Add File',
      area: 'notes',
      track: 'ssc',
      subject: sscTargetSub,
      position: 'top',
    });
    ensureSmartDetectBar(document.getElementById('ssc-panel-pyqs'), 'sd2SmartSscPyqs', isAbhi, {
      title: 'SSC PYQs (' + sscSub + ')',
      subtitle: 'Auto-detects year, shift, subject & splits papers',
      btnText: '⚡ Smart Detect • Add SSC PYQ',
      mode: 'paper',
      kind: 'pyq',
      category: 'paper',
      track: 'ssc',
      subject: sscTargetSub,
      position: 'top',
    });
    ensureSmartDetectBar(document.getElementById('ssc-panel-formulas'), 'sd2SmartSscFormulas', isAbhi, {
      title: 'SSC Formulas (' + sscSub + ')',
      subtitle: 'Add formula sheet with Smart Detect',
      btnText: '⚡ Smart Detect • Add Formula',
      area: 'formula',
      track: 'ssc',
      subject: sscTargetSub,
      position: 'top',
    });

    // 3. B.Com General Top Smart Detect Bar (inside B.Com Subject Bar)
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
        btn.textContent = '⚡ Smart Detect (B.Com)';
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

    // 4. B.Com Per-Subject Smart Detect Bars (Lectures Top+Bottom, Syllabus, PYQ Radar, PDFs/Files, Practice)
    const bcomVidPanel = document.getElementById('bcom-panel-videos');
    if (bcomVidPanel) {
      ensureSmartDetectBar(bcomVidPanel, 'sd2SmartBcomLecTop', isAbhi, {
        title: bcomSubName + ' • Lectures',
        subtitle: 'Auto-links new lectures to PYQ Radar',
        btnText: '⚡ Smart Detect • Add Lecture',
        area: 'lecture',
        track: 'bcom',
        subject: activeBcomSubjectId,
        position: 'top',
      });
      ensureSmartDetectBar(bcomVidPanel, 'sd2SmartBcomLecBot', isAbhi, {
        title: 'Add Lecture to ' + bcomSubName,
        subtitle: 'Smart Detect sets Unit, Sequence & PYQ Radar link',
        btnText: '⚡ + Smart Detect Lecture',
        area: 'lecture',
        track: 'bcom',
        subject: activeBcomSubjectId,
        position: 'bottom',
      });
    }
    ensureSmartDetectBar(document.getElementById('bcom-panel-syllabus'), 'sd2SmartBcomSyl', isAbhi, {
      title: bcomSubName + ' • Syllabus',
      subtitle: 'Upload subject syllabus with Smart Detect',
      btnText: '⚡ Smart Detect • Add Syllabus',
      area: 'syllabus',
      track: 'bcom',
      subject: activeBcomSubjectId,
      position: 'top',
    });
    ensureSmartDetectBar(document.getElementById('bcom-panel-radar'), 'sd2SmartBcomRadar', isAbhi, {
      title: bcomSubName + ' • PYQ Radar',
      subtitle: 'Add PYQ / Lecture / File — Radar updates live',
      btnText: '⚡ Smart Detect • Add PYQ',
      mode: 'paper',
      kind: 'pyq',
      category: 'paper',
      track: 'bcom',
      subject: activeBcomSubjectId,
      position: 'top',
    });
    ensureSmartDetectBar(document.getElementById('bcom-panel-pdfs'), 'sd2SmartBcomPdfs', isAbhi, {
      title: bcomSubName + ' • PDFs & Files',
      subtitle: 'Auto-detects subject, year & links to PYQ Radar',
      btnText: '⚡ Smart Detect • Add File',
      area: 'notes',
      track: 'bcom',
      subject: activeBcomSubjectId,
      position: 'top',
    });
  }

  // ==================== v20270118 LIVE DYNAMIC PYQ + LECTURE + FILE RADAR ====================
  const CORP_RADAR_BASE = [
    { rank: 1, title: 'Issue of Shares (Pro-Rata, Forfeiture & Re-issue)', unit: 'Unit I', freq: '10 / 10 papers (Every Year)', prob: 99, color: '#F43F5E', marks: '12M Guaranteed', kw: ['share', 'pro-rata', 'prorata', 'forfeiture', 'reissue', 're-issue', 'unit i', 'unit 1'] },
    { rank: 2, title: 'Valuation of Goodwill & Shares', unit: 'Unit III', freq: '7 / 10 papers (Incl. 2026 Major & DSC)', prob: 85, color: '#F59E0B', marks: '6M / 12M High', kw: ['goodwill', 'valuation', 'super profit', 'capitalisation', 'unit iii', 'unit 3'] },
    { rank: 3, title: 'Holding Companies: Consolidated Balance Sheet (AS-21)', unit: 'Unit V', freq: '4 / 6 Hons/Major (Incl. 2026 Major Q5)', prob: 80, color: '#EC4899', marks: '12M Major', kw: ['holding', 'consolidated', 'as-21', 'as 21', 'subsidiary', 'minority', 'unit v', 'unit 5'] },
    { rank: 4, title: 'Internal Reconstruction (Capital Reduction)', unit: 'Unit IV-A', freq: '4 / 10 papers (2026 Major, 2024 Prog, 2021 Hons)', prob: 75, color: '#8B5CF6', marks: '12M / 6M High', kw: ['reconstruction', 'capital reduction', 'internal', 'unit iv-a', 'unit 4a'] },
    { rank: 5, title: 'Buyback & Redemption of Preference Shares', unit: 'Unit I', freq: '4 / 10 papers (Incl. 2026 Major Q2e)', prob: 65, color: '#10B981', marks: '6M / 12M', kw: ['buyback', 'buy-back', 'redemption', 'preference', 'bonus', 'debenture'] },
    { rank: 6, title: 'Company Final Accounts (Schedule III)', unit: 'Unit II', freq: '3 / 10 full sums (2026 DSC Q5) + 6M Proforma', prob: 60, color: '#3B82F6', marks: '12M DSC / 6M', kw: ['final account', 'schedule iii', 'schedule 3', 'balance sheet', 'proforma', 'unit ii', 'unit 2'] },
    { rank: 7, title: 'Amalgamation of Companies (AS-14)', unit: 'Unit IV-B', freq: '2 / 10 full sums + heavy 6M theory', prob: 55, color: '#A855F7', marks: '12M / 6M Theory', kw: ['amalgamation', 'absorption', 'as-14', 'as 14', 'purchase consideration', 'unit iv-b', 'unit 4b'] },
  ];

  function normalizeRadarTopicKey(item) {
    const raw = String((item && (item.unit || item.chapter || item.title)) || 'General').trim();
    const mUnit = raw.match(/unit\s*[-:]?\s*(i{1,3}|iv(?:\s*[-a-b]*)?|v|[1-5](?:\s*[-a-b]*)?)/i);
    if (mUnit) return 'Unit ' + mUnit[1].toUpperCase().replace(/\s+/g, '');
    return raw.slice(0, 42) || 'General';
  }

  function matchCorpRadarSlot(item) {
    const hay = [item.unit, item.chapter, item.title, item.meta, item.channel].filter(Boolean).join(' ').toLowerCase();
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < CORP_RADAR_BASE.length; i++) {
      let score = 0;
      const kws = CORP_RADAR_BASE[i].kw;
      for (let k = 0; k < kws.length; k++) {
        if (hay.indexOf(kws[k]) !== -1) score += (kws[k].indexOf('unit') === 0 ? 2 : 4);
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestScore >= 2 ? bestIdx : -1;
  }

  function renderDynamicPyqRadar() {
    const listEl = document.getElementById('pyqRadarList');
    if (!listEl) return;

    const subObj = getActiveBcomSubjectObj();
    const subId = subObj ? subObj.id : 'corp';
    const subName = subObj ? subObj.name : 'Corporate Accounting';

    const allAdded = getAllAddedContent().filter(function (it) {
      return it.track === 'bcom' && it.subject === subId;
    });
    const allPapers = getAllPracticePapers().filter(function (p) {
      return p.track === 'bcom' && p.subject === subId;
    });

    const addedLectures = allAdded.filter(function (it) { return it.area === 'lecture'; });
    const addedFiles = allAdded.filter(function (it) { return it.area !== 'lecture'; });

    // Build unified Radar entries
    const buckets = [];
    if (subId === 'corp') {
      CORP_RADAR_BASE.forEach(function (b) {
        buckets.push({
          rank: b.rank,
          title: b.title,
          unit: b.unit,
          freq: b.freq,
          prob: b.prob,
          color: b.color,
          marks: b.marks,
          lectures: [],
          pyqs: [],
          files: [],
        });
      });
    }

    const customMap = {};
    function getOrCreateCustomBucket(key, sampleItem) {
      const norm = key.toLowerCase();
      if (!customMap[norm]) {
        const b = {
          rank: buckets.length + 1,
          title: (sampleItem && (sampleItem.chapter || sampleItem.unit || sampleItem.title)) || key,
          unit: (sampleItem && sampleItem.unit) || key,
          freq: 'Live from your added Lectures, PYQs & Files',
          prob: 50,
          color: '#38bdf8',
          marks: 'Live Radar',
          lectures: [],
          pyqs: [],
          files: [],
          isDynamic: true,
        };
        customMap[norm] = b;
        buckets.push(b);
      }
      return customMap[norm];
    }

    // 1. Index every added Lecture into Radar
    addedLectures.forEach(function (lec) {
      const idx = subId === 'corp' ? matchCorpRadarSlot(lec) : -1;
      const target = idx >= 0 ? buckets[idx] : getOrCreateCustomBucket(normalizeRadarTopicKey(lec), lec);
      target.lectures.push(lec);
    });

    // 2. Index every Practice Paper / PYQ into Radar
    allPapers.forEach(function (p) {
      const idx = subId === 'corp' ? matchCorpRadarSlot(p) : -1;
      const target = idx >= 0 ? buckets[idx] : getOrCreateCustomBucket(normalizeRadarTopicKey(p), p);
      target.pyqs.push(p);
    });

    // 3. Index every added File / Note / Syllabus / PYQ file into Radar
    addedFiles.forEach(function (f) {
      const idx = subId === 'corp' ? matchCorpRadarSlot(f) : -1;
      const target = idx >= 0 ? buckets[idx] : getOrCreateCustomBucket(normalizeRadarTopicKey(f), f);
      if (f.area === 'pyq') target.pyqs.push(f);
      else target.files.push(f);
    });

    // Recalculate dynamic priority % for dynamic buckets based on PYQs + Lectures + Files
    buckets.forEach(function (b) {
      if (b.isDynamic) {
        const score = Math.min(98, 45 + b.pyqs.length * 16 + b.lectures.length * 10 + b.files.length * 8);
        b.prob = score;
        b.color = score >= 80 ? '#F43F5E' : (score >= 65 ? '#F59E0B' : '#38bdf8');
        b.marks = b.pyqs.length + ' PYQ • ' + b.lectures.length + ' Lec • ' + b.files.length + ' File';
      }
    });

    // Sort dynamic buckets by probability descending (keep Corp base top 7 ordered, then dynamic)
    if (subId !== 'corp') {
      buckets.sort(function (a, b) { return b.prob - a.prob; });
      buckets.forEach(function (b, i) { b.rank = i + 1; });
    }

    const totalLecs = addedLectures.length;
    const totalPyqs = allPapers.length + addedFiles.filter(function (f) { return f.area === 'pyq'; }).length;
    const totalFiles = addedFiles.filter(function (f) { return f.area !== 'pyq'; }).length;

    let html =
      '<div class="rbx-card p-3 space-y-1.5" style="grid-column:1/-1;background:linear-gradient(135deg,rgba(37,99,235,0.16),rgba(124,58,237,0.14));border-color:rgba(99,102,241,0.35);">' +
      '  <div class="flex items-center justify-between gap-2 flex-wrap">' +
      '    <span class="font-game text-xs font-extrabold text-white">🎯 ' + escapeHtml(subName) + ' — Live PYQ & PDF Radar</span>' +
      '    <span class="text-[10px] font-bold text-indigo-200">🎬 ' + totalLecs + ' Added Lec • 📝 ' + totalPyqs + ' PYQs • 📎 ' + totalFiles + ' Files</span>' +
      '  </div>' +
      '  <div class="text-[10.5px] text-slate-300">Every new lecture, PYQ, and file you add is automatically mapped here with 1-tap Play & Open PDF.</div>' +
      '</div>';

    if (buckets.length === 0) {
      html +=
        '<div class="rbx-card p-4 text-center text-xs text-slate-300" style="grid-column:1/-1;">' +
        '  No PYQs, lectures, or files indexed for <strong>' + escapeHtml(subName) + '</strong> yet. Tap <strong>⚡ Smart Detect</strong> above to add one and populate this radar automatically.' +
        '</div>';
    } else {
      html += buckets.map(function (b, bIdx) {
        const linkedHtml = [];
        b.lectures.slice(0, 3).forEach(function (lec, i) {
          linkedHtml.push(
            '<button type="button" class="sd2-radar-chip sd2-radar-lec" data-radar-act="lec" data-b="' + bIdx + '" data-i="' + i + '">▶ ' + escapeHtml((lec.title || 'Lecture').slice(0, 32)) + '</button>'
          );
        });
        b.pyqs.slice(0, 3).forEach(function (p, i) {
          linkedHtml.push(
            '<button type="button" class="sd2-radar-chip sd2-radar-pyq" data-radar-act="pyq" data-b="' + bIdx + '" data-i="' + i + '">📝 ' + escapeHtml((p.title || 'PYQ').slice(0, 32)) + '</button>'
          );
        });
        b.files.slice(0, 3).forEach(function (f, i) {
          linkedHtml.push(
            '<button type="button" class="sd2-radar-chip sd2-radar-file" data-radar-act="file" data-b="' + bIdx + '" data-i="' + i + '">📎 ' + escapeHtml((f.title || 'File').slice(0, 32)) + '</button>'
          );
        });
        const extraCnt = Math.max(0, b.lectures.length - 3) + Math.max(0, b.pyqs.length - 3) + Math.max(0, b.files.length - 3);
        if (extraCnt > 0) {
          linkedHtml.push('<span class="sd2-radar-more">+' + extraCnt + ' more</span>');
        }
        return (
          '<div class="rbx-card p-3.5 space-y-2">' +
          '  <div class="flex items-center justify-between gap-2">' +
          '    <span class="font-game text-sm font-bold text-white">#' + b.rank + ' ' + escapeHtml(b.title) + '</span>' +
          '    <span class="text-[11px] font-extrabold px-2 py-0.5 rounded-lg shrink-0" style="background:' + b.color + '33;color:' + b.color + '">' + b.prob + '%</span>' +
          '  </div>' +
          '  <div class="h-2 rounded-full bg-slate-900 overflow-hidden">' +
          '    <div class="h-full rounded-full" style="width:' + b.prob + '%;background:' + b.color + '"></div>' +
          '  </div>' +
          '  <div class="flex items-center justify-between text-[11px] font-bold text-slate-400">' +
          '    <span>' + escapeHtml(b.unit) + '</span>' +
          '    <span class="text-amber-300">' + escapeHtml(b.marks) + '</span>' +
          '  </div>' +
          '  <div class="flex items-center gap-1.5 flex-wrap text-[10px] font-bold text-slate-300">' +
          '    <span class="sd2-radar-stat">🎬 ' + b.lectures.length + ' Lec</span>' +
          '    <span class="sd2-radar-stat">📝 ' + b.pyqs.length + ' PYQ</span>' +
          '    <span class="sd2-radar-stat">📎 ' + b.files.length + ' File</span>' +
          '  </div>' +
          (linkedHtml.length ? '  <div class="sd2-radar-links">' + linkedHtml.join('') + '</div>' : '') +
          '</div>'
        );
      }).join('');
    }

    listEl.innerHTML = html;
    listEl._sd2RadarBuckets = buckets;

    if (!listEl.dataset.sd2RadarBound) {
      listEl.dataset.sd2RadarBound = '1';
      listEl.addEventListener('click', function (e) {
        const chip = e.target && e.target.closest ? e.target.closest('[data-radar-act]') : null;
        if (!chip) return;
        const bList = listEl._sd2RadarBuckets || [];
        const b = bList[Number(chip.dataset.b)];
        if (!b) return;
        const act = chip.dataset.radarAct;
        const idx = Number(chip.dataset.i);
        if (act === 'lec' && b.lectures[idx]) {
          const lec = b.lectures[idx];
          const parsed = parseYouTubeUrl(lec.url || '');
          if (parsed && parsed.list) openPlaylistModal(parsed, lec.title);
          else if (parsed) openPlayer(parsed, lec.title);
          else if (lec.url) openLibraryItemInViewer(lec.url, lec.title);
        } else if (act === 'pyq' && b.pyqs[idx]) {
          const p = b.pyqs[idx];
          const targetUrl = p.paperUrl || p.url || p.solutionUrl;
          if (targetUrl) openLibraryItemInViewer(targetUrl, p.title);
        } else if (act === 'file' && b.files[idx]) {
          const f = b.files[idx];
          if (f.url) openLibraryItemInViewer(f.url, f.title);
        }
      });
    }
  }

  function observeNativeLists() {
    if (typeof MutationObserver !== 'function') return;
    ['sscList', 'bcomVideoGrid'].forEach(function (id) {
      const el = document.getElementById(id);
      if (!el) return;
      let lmoT = null;
      new MutationObserver(function () {
        if (injectingNative) return;
        if (lmoT) clearTimeout(lmoT);
        lmoT = setTimeout(renderAddedLecturesIntoDom, 250);
      }).observe(el, { childList: true });
    });
  }


  // ==================== IN-APP OTA UPDATER (ZERO BROWSER LINK, ZERO PLAY PROTECT FLAGS) ====================
  const OTA_CACHE_NAME = 'studyduo-ota-v1';
  const OTA_VER_KEY = 'sd2_ota_ver_v1';
  // The APK's own version. Never raise the fallback for an OTA-only release:
  // the downloaded code would then delete itself and show the popup again.
  const BUILTIN_BUNDLE_VER = Number(window.__sd2ApkVer) || 20270108;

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
      btn.textContent = 'Downloading...';
      bar.style.width = '8%';
      try {
        const staged = [];
        let done = 0;
        for (let i = 0; i < entries.length; i++) {
          const fname = entries[i];
          const spec = manifest.files[fname];
          if (!spec || !spec.url) continue;
          const ac = typeof AbortController === 'function' ? new AbortController() : null;
          const tid = ac ? setTimeout(function () { try { ac.abort(); } catch (_) {} }, 25000) : null;
          let resp;
          try {
            resp = await fetch(spec.url, ac ? { cache: 'no-store', signal: ac.signal } : { cache: 'no-store' });
          } finally {
            if (tid) clearTimeout(tid);
          }
          if (!resp || !resp.ok) throw new Error('HTTP');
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
          bar.style.width = Math.max(12, Math.round(10 + (done / entries.length) * 75)) + '%';
        }
        btn.textContent = 'Applying...';
        bar.style.width = '90%';
        const cache = await caches.open(OTA_CACHE_NAME);
        await cache.put('./__sd2_pending', new Response('new'));
        for (const pair of staged) await cache.put(pair[0], pair[1]);
        localStorage.setItem(OTA_VER_KEY, String(manifest.bundleVersion));
        try { localStorage.removeItem('sd2_ota_bad_ver'); } catch (_) {}
        bar.style.width = '100%';
        btn.textContent = 'Restarting...';
        const hardReload = function () {
          try {
            window.location.replace(window.location.pathname + '?_ota=' + encodeURIComponent(String(manifest.bundleVersion)));
          } catch (_) {
            try { location.reload(); } catch (__) {}
          }
        };
        setTimeout(function () { try { location.reload(); } catch (_) { hardReload(); } }, 350);
        setTimeout(hardReload, 1500);
        setTimeout(function () {
          btn.disabled = false;
          btn.textContent = 'Tap to Restart';
          btn.onclick = hardReload;
        }, 2600);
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

  function sleepMs(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  async function apiFetchWithRetry(path, method, body, maxAttempts) {
    const tries = Number(maxAttempts) > 0 ? Number(maxAttempts) : 3;
    let last = { ok: false, status: 0 };
    for (let attempt = 1; attempt <= tries; attempt++) {
      last = await apiFetch(path, method, body, 15000);
      if (last && last.ok) return last;
      // Do not retry permanent 4xx client errors (except 408/429)
      if (last && last.status >= 400 && last.status < 500 && last.status !== 408 && last.status !== 429) {
        return last;
      }
      if (attempt < tries) await sleepMs(attempt * 400);
    }
    return last;
  }

  function queueUpload(path, item) {
    return idb('outbox', 'readwrite', function (st) { return st.put({ path: path, item: item, retries: 0 }, item.id); })
      .then(function () { return flushOutbox(true); })
      .catch(function () { toast('Could not queue this item. Please add it again.'); });
  }

  let outboxRun = Promise.resolve();
  function flushOutbox(userInitiated) {
    const showErr = userInitiated === true;
    outboxRun = outboxRun.then(function () { return sendOutbox(showErr); }).catch(function () {
      if (showErr) toast('Offline — saved locally & will sync to Riya automatically.');
    });
    return outboxRun;
  }

  async function sendOutbox(userInitiated) {
    if (!navigator.onLine || !isAbhishek()) {
      if (userInitiated) throw new Error('offline');
      return;
    }
    const keys = await idb('outbox', 'readonly', function (st) { return st.getAllKeys(); });
    if (!keys || !keys.length) return;
    let failed = false;
    let syncedCount = 0;
    for (const dbKey of keys) {
      const job = await idb('outbox', 'readonly', function (st) { return st.get(dbKey); });
      if (!job || !job.item || !job.item.id) {
        await idb('outbox', 'readwrite', function (st) { return st.delete(dbKey); });
        continue;
      }
      let path = job.path;
      let it = job.item;

      // Auto-heal legacy stuck /delete jobs from earlier versions into tombstone POSTs
      if (path === '/v2/content/delete') {
        path = '/v2/content';
        it = { id: it.id, area: 'lecture', track: 'bcom', subject: '', unit: '', seq: 0, year: '', kind: 'paper', channel: '', details: DELETED_TOMBSTONE, title: DELETED_TOMBSTONE, url: '', paperUrl: '', solutionUrl: '', source: 'drive', addedAtMs: Date.now() };
      } else if (path === '/v2/practice/delete') {
        path = '/v2/practice';
        it = { id: it.id, track: 'bcom', subject: 'General', year: '', kind: 'paper', details: DELETED_TOMBSTONE, title: DELETED_TOMBSTONE, paperUrl: '', solutionUrl: '', source: 'drive', addedAtMs: Date.now() };
      }

      const refs = Array.from(new Set([it.url, it.paperUrl, it.solutionUrl].filter(function (u) {
        return String(u || '').indexOf('sdfile:') === 0;
      })));
      let ok = true;
      let permanentFail = false;
      let missingBlob = false;
      for (const ref of refs) {
        const id = ref.slice(7);
        const blob = await idb('files', 'readonly', function (st) { return st.get(id); });
        if (!blob) { missingBlob = true; ok = false; break; }
        const parts = partCount(id);
        for (let n = 0; n < parts && ok; n++) {
          const piece = parts === 1 ? blob : blob.slice(n * PART_BYTES, (n + 1) * PART_BYTES);
          if (parts > 1 && userInitiated) toast('Uploading part ' + (n + 1) + ' of ' + parts + '...');
          const up = await apiFetchWithRetry('/v2/file?id=' + partId(id, n, parts), 'POST', await fileToBase64(piece), 3);
          if (!up || !up.ok) {
            ok = false;
            if (up && up.status >= 400 && up.status < 500 && up.status !== 408 && up.status !== 429) permanentFail = true;
          }
        }
        if (!ok) break;
      }
      if (missingBlob) {
        await idb('outbox', 'readwrite', function (st) { return st.delete(dbKey); });
        continue;
      }
      if (ok) {
        const payload = path === '/v2/practice' && it.title !== DELETED_TOMBSTONE
          ? Object.assign({}, it, { details: packPracticeDetails(it) })
          : it;
        const res = await apiFetchWithRetry(path, 'POST', payload, 3);
        ok = !!(res && res.ok);
        if (!ok && res && res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          permanentFail = true;
        }
      }
      if (ok) {
        await idb('outbox', 'readwrite', function (st) { return st.delete(dbKey); });
        syncedCount++;
      } else {
        const nextRetries = (Number(job.retries) || 0) + 1;
        if (permanentFail || nextRetries >= 15) {
          await idb('outbox', 'readwrite', function (st) { return st.delete(dbKey); });
        } else {
          await idb('outbox', 'readwrite', function (st) { return st.put(Object.assign({}, job, { retries: nextRetries }), dbKey); });
          failed = true;
        }
      }
    }
    if (syncedCount > 0) {
      toast('Synced to Riya ✓');
      loadServerContent();
      loadPracticeData();
      fetchSharedSummary();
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
    const first = (await pdf.getPage(1)).getViewport({ scale: 1.6 });
    const seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        const holder = en.target;
        if (!en.isIntersecting) { holder.textContent = ''; return; }
        if (holder.firstChild) return;
        const cv = document.createElement('canvas');
        cv.style.cssText = 'width:100%;display:block;';
        holder.appendChild(cv);
        pdf.getPage(Number(holder.dataset.page)).then(function (page) {
          const vp = page.getViewport({ scale: 1.6 });
          cv.width = vp.width;
          cv.height = vp.height;
          holder.style.aspectRatio = vp.width + ' / ' + vp.height;
          return page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
        }).catch(function () {});
      });
    }, { root: box, rootMargin: '800px 0px' });
    for (let n = 1; n <= pdf.numPages; n++) {
      const holder = document.createElement('div');
      holder.dataset.page = String(n);
      holder.style.cssText = 'width:100%;margin-bottom:8px;background:#fff;aspect-ratio:' + first.width + ' / ' + first.height + ';';
      box.appendChild(holder);
      seen.observe(holder);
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

  function driveFileId(href) {
    const m = /^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,100})/.exec(href || '');
    return m ? m[1] : '';
  }

  async function openDriveFile(id, href) {
    let blob = await idb('files', 'readonly', function (st) { return st.get('drv_' + id); });
    if (!blob) {
      toast('Opening from Drive...');
      const res = await fetch(WORKER_ORIGIN + '/v2/drive?id=' + id, {
        headers: { 'X-StudyDuo-User': detectUser(), 'X-StudyDuo-Key': LEGACY_KEY },
      });
      if (!res.ok) return window.open(href, '_blank');
      blob = await res.blob();
      const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      const magic = String.fromCharCode.apply(null, head);
      const known = magic === '%PDF' || magic === '\x89PNG' || (head[0] === 0xff && head[1] === 0xd8);
      if (!known) return window.open(href, '_blank');
      // A full phone must not stop the file from opening.
      await idb('files', 'readwrite', function (st) { return st.put(blob, 'drv_' + id); }).catch(function () {});
    }
    await showFile(blob);
  }

  document.addEventListener('click', function (e) {
    const link = e.target.closest && e.target.closest('a[href^="https://drive.google.com/"]');
    const id = link && driveFileId(link.getAttribute('href'));
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    openDriveFile(id, link.getAttribute('href')).catch(function () {
      toast('Could not open this file. Check internet and Drive sharing.');
    });
  }, true);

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
    { id: 'bcom', name: 'B.Com 4th Sem', sub: '6 Subjects • Notes, PYQs & Papers', icon: '📚', accent: 'purple' },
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
    if (root.parentElement) root.parentElement.classList.toggle('sd2-lib-deep', depth > 0);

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
    renderRadar: renderDynamicPyqRadar,
    syncSmartButtons: syncUniversalAddButtons,
    setMuted: applyUnifiedMuteState,
    recordPlaylistProgress: recordPlaylistProgress,
    getPlaylistStats: getPlaylistStats,
    packPracticeDetails: packPracticeDetails,
    unpackPracticeItem: unpackPracticeItem,
    openPlaylistModal: openPlaylistModal,
    parseYoutubePlaylistXml: parseYoutubePlaylistXml,
    smartDetectUniversal: smartDetectUniversal,
    AREA_UI_PROFILES: AREA_UI_PROFILES,
    openUniversalAddModal: openUniversalAddModal,
  };

  // ==================== BOOTSTRAP ====================
  function boot() {
    bindUnifiedMuteButton();
    bindAndroidBack();
    watchAppLock();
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

    function triggerFullRealtimeSync() {
      if (!navigator.onLine) return;
      flushOutbox(false);
      flushAllSync();
      sendPresenceHeartbeat();
      loadServerContent();
      loadPracticeData();
      fetchSharedSummary();
    }
    window.__sd2RealtimeSync = triggerFullRealtimeSync;

    sendPresenceHeartbeat();
    fetchSharedSummary();
    migrateOldPhoneItems().catch(function () {}).then(function () { flushOutbox(false); });

    // Real-Time Sync Engine (5-10s adaptive foreground cadence, auto-paused when hidden/fullscreen)
    setInterval(function () { if (!document.hidden) sendPresenceHeartbeat(); }, 10000);
    setInterval(function () { if (!document.hidden) flushAllSync(); }, 5000);
    setInterval(function () { if (!document.hidden && !isFullscreen) flushOutbox(false); }, 8000);
    setInterval(function () { if (!isFullscreen && !document.hidden) loadServerContent(); }, 6000);
    setInterval(function () { if (!isFullscreen && !document.hidden) loadPracticeData(); }, 6000);
    setInterval(function () { if (!isFullscreen && !document.hidden) fetchSharedSummary(); }, 5000);
    setInterval(function () { if (!isFullscreen && !document.hidden) refreshWatchBadges(); }, 12000);

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) triggerFullRealtimeSync();
    });
    window.addEventListener('focus', triggerFullRealtimeSync);
    window.addEventListener('pageshow', triggerFullRealtimeSync);
    window.addEventListener('online', triggerFullRealtimeSync);
    reportHealthyBoot();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
