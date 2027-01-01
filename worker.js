/**
 * StudyDuo Private HD Voice Call Worker (Cloudflare Workers — Zero Dependencies)
 * Locked to 2 Firebase Auth UIDs: Abhishek & Riya.
 * Handles call state (Firebase RTDB), FCM v1 high-priority pushes,
 * Agora AccessToken2 (007) generation + renewal, and stale-call cleanup.
 */

const CONFIG = {
  ABHISHEK_UID: "dM4SlcCX1ldQl6UzfSIhcaek3L52",
  RIYA_UID: "yLUpDg1oDzQf22Uj4slW4CqDPyN2",
  RTDB_BASE_URL: "https://studyduo-call-default-rtdb.asia-southeast1.firebasedatabase.app",
  AGORA_APP_ID: "f0469cacf1fb4193a00a62407ff58b4a",
  APP_KEY: "sd_ar_2026_9f4c8e2b7a1d603e5c9b4a2f8d1e7c3a",
  RING_TIMEOUT_MS: 45_000,
  MAX_CALL_DURATION_MS: 10_800_000, // 3 hours
  STALE_ACTIVE_MS: 70_000,          // auto-clear crashed/killed active calls after 70s without heartbeat
  AGORA_TOKEN_TTL_SEC: 3600,        // 1 hour (renewed live via /call/renew-token)
};

const ALLOWED_UIDS = new Set([CONFIG.ABHISHEK_UID, CONFIG.RIYA_UID]);
const PLAYER_TO_UID = {
  abhishek: CONFIG.ABHISHEK_UID,
  riya: CONFIG.RIYA_UID,
};
const PARTNER_UID = {
  [CONFIG.ABHISHEK_UID]: CONFIG.RIYA_UID,
  [CONFIG.RIYA_UID]: CONFIG.ABHISHEK_UID,
};
const DISPLAY_NAME = {
  [CONFIG.ABHISHEK_UID]: "Abhishek",
  [CONFIG.RIYA_UID]: "Riya",
};
const AGORA_UID = {
  [CONFIG.ABHISHEK_UID]: 1001,
  [CONFIG.RIYA_UID]: 1002,
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization,X-StudyDuo-User,X-StudyDuo-Key",
};

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

let oauthCache = { token: null, expiresAtMs: 0 };
let jwksCache = { keys: null, expiresAtMs: 0 };


// ==================== PHASE 1: /player WRAPPER (FIXES ERROR 153) ====================
const VID_RE = /^[\w-]{11}$/;
const LIST_RE = /^[\w-]{12,64}$/;

function playerPage(url) {
  const v = url.searchParams.get("v") || "";
  const list = url.searchParams.get("list") || "";
  if (!VID_RE.test(v) && !LIST_RE.test(list)) {
    return new Response("Bad id", { status: 400 });
  }
  const opts = VID_RE.test(v) ? { videoId: v } : {};
  const vars = { controls: 1, playsinline: 1, origin: url.origin };
  if (!opts.videoId) {
    Object.assign(vars, { listType: "playlist", list });
  }
  const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body,#p{margin:0;width:100%;height:100%;background:#000;overflow:hidden}</style><div id="p"></div>
<script>
const APP = "https://localhost";
const send = m => parent.postMessage(Object.assign({ sd: 1 }, m), APP);
let p;
function onYouTubeIframeAPIReady() {
  p = new YT.Player("p", Object.assign(${JSON.stringify(opts)}, {
    width: "100%", height: "100%", playerVars: ${JSON.stringify(vars)},
    events: {
      onReady: () => setInterval(tick, 1000),
      onError: e => send({ type: "error", code: e.data })
    }
  }));
}
function tick() {
  if (!p || !p.getPlayerState) return;
  const d = (p.getVideoData && p.getVideoData()) || {};
  send({
    type: "tick",
    state: p.getPlayerState(),
    t: p.getCurrentTime ? p.getCurrentTime() : 0,
    d: p.getDuration ? p.getDuration() : 0,
    rate: p.getPlaybackRate ? p.getPlaybackRate() : 1,
    vid: d.video_id || ""
  });
}
addEventListener("message", e => {
  if (e.origin === APP && e.data === "sd-pause" && p && p.pauseVideo) {
    p.pauseVideo();
  }
});
</script><script src="https://www.youtube.com/iframe_api"></script>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Cache-Control": "no-store",
    },
  });
}

// ==================== PHASE 3: IST DATE & VALIDATION HELPERS ====================
const SD2_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SD2_ID_RE = /^[\w-]{1,64}$/;
const SD2_KINDS = new Set(["tab", "lecture", "note", "pyq", "pdf"]);

function getIstDateStr(offsetDays = 0) {
  const istMs = Date.now() + 19800000 + offsetDays * 86400000;
  const d = new Date(istMs);
  return d.toISOString().slice(0, 10);
}

function getLastNDatesIst(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(getIstDateStr(-i));
  return out;
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(req.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/player" && req.method === "GET") {
      return playerPage(new URL(req.url));
    }

    try {
      if (pathname === "/health" && req.method === "GET") {
        let firebaseReady = false;
        let projectId = null;
        try {
          const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON || "");
          firebaseReady = Boolean(sa.client_email && sa.private_key && sa.project_id);
          projectId = sa.project_id || null;
        } catch {}
        return jsonResponse({
          ok: true,
          service: "studyduo-call-worker",
          projectId,
          secretsReady: {
            agoraCertificate: Boolean(env.AGORA_APP_CERTIFICATE && env.AGORA_APP_CERTIFICATE.length >= 16),
            firebaseServiceAccount: firebaseReady,
          },
          serverTimeMs: Date.now(),
        });
      }

      const serviceAccount = parseServiceAccount(env);
      const user = await authenticateRequest(req, serviceAccount.project_id, env);
      if (!ALLOWED_UIDS.has(user.uid)) {
        return jsonResponse({ error: "Unauthorized" }, 403);
      }

      const peerUid = PARTNER_UID[user.uid];
      user.partnerUid = peerUid;
      const googleAccessToken = await getGoogleAccessToken(serviceAccount);
      const now = Date.now();

      if (pathname === "/partner/link" && req.method === "POST") {
        const existing = (await rtdbRequest(googleAccessToken, "/partner/link", "GET")) || {};
        if (existing.locked) {
          return jsonResponse({ ok: true, linked: true, locked: true, link: existing });
        }
        const body = await readJsonBody(req);
        const code = String(body.code || "").toLowerCase().replace(/\s+/g, "");
        const isAutoUnlock = body.auto === true;
        if (!isAutoUnlock && code !== "iloveyou") {
          return jsonResponse({ error: "Invalid link request" }, 403);
        }
        const byUsers = Object.assign({}, existing.linkedByUsers || {});
        byUsers[user.uid] = now;
        const bothLinked = Boolean(byUsers[user.uid] && byUsers[user.partnerUid]);
        const linkData = {
          linked: true,
          locked: bothLinked,
          linkedAtMs: existing.linkedAtMs || now,
          linkedBy: DISPLAY_NAME[user.uid],
          linkedByUsers: byUsers,
        };
        await rtdbRequest(googleAccessToken, "/partner/link", "PUT", linkData);
        return jsonResponse({ ok: true, linked: true, locked: bothLinked, link: linkData });
      }


      // ==================== PHASE 3: /v2/presence, /v2/events, /v2/watch, /v2/summary ====================
      if (pathname === "/v2/presence" && req.method === "POST") {
        const body = await readJsonBody(req);
        const tab = String(body.tab || "Lobby").slice(0, 48);
        const rec = { lastSeenMs: now, tab };
        await rtdbRequest(googleAccessToken, `/v2/presence/${user.uid}`, "PUT", rec);
        const partnerData = await rtdbRequest(googleAccessToken, `/v2/presence/${user.partnerUid}`, "GET");
        return jsonResponse({
          ok: true,
          serverTimeMs: now,
          me: rec,
          partner: partnerData || null,
        });
      }

      if (pathname === "/v2/presence" && req.method === "GET") {
        const [meData, partnerData] = await Promise.all([
          rtdbRequest(googleAccessToken, `/v2/presence/${user.uid}`, "GET"),
          rtdbRequest(googleAccessToken, `/v2/presence/${user.partnerUid}`, "GET"),
        ]);
        return jsonResponse({
          ok: true,
          serverTimeMs: now,
          me: meData || null,
          partner: partnerData || null,
        });
      }

      if (pathname === "/v2/events" && req.method === "POST") {
        const body = await readJsonBody(req);
        const list = Array.isArray(body.events) ? body.events.slice(0, 40) : [body];
        let saved = 0;
        for (const item of list) {
          const date = SD2_DATE_RE.test(String(item.date || "")) ? String(item.date) : getIstDateStr(0);
          const eventId = String(item.eventId || "").trim();
          const kind = String(item.kind || "").trim().toLowerCase();
          if (!SD2_ID_RE.test(eventId) || !SD2_KINDS.has(kind)) continue;
          const payload = {
            atMs: Math.min(now + 60000, Math.max(0, Number(item.atMs) || now)),
            kind,
            tab: String(item.tab || "").slice(0, 48),
            title: String(item.title || "").slice(0, 140),
          };
          await rtdbRequest(googleAccessToken, `/v2/events/${user.uid}/${date}/${eventId}`, "PUT", payload);
          saved++;
        }
        return jsonResponse({ ok: true, saved, serverTimeMs: now });
      }

      if (pathname === "/v2/watch" && req.method === "POST") {
        const body = await readJsonBody(req);
        const list = Array.isArray(body.items) ? body.items.slice(0, 30) : [body];
        let saved = 0;
        for (const item of list) {
          const date = SD2_DATE_RE.test(String(item.date || "")) ? String(item.date) : getIstDateStr(0);
          const videoId = String(item.videoId || "").trim();
          if (!SD2_ID_RE.test(videoId)) continue;
          const existing = (await rtdbRequest(googleAccessToken, `/v2/watch/${user.uid}/${date}/${videoId}`, "GET")) || {};
          const realSec = Math.max(Number(existing.realSec) || 0, Math.max(0, Math.round(Number(item.realSec) || 0)));
          const coveredSec = Math.max(Number(existing.coveredSec) || 0, Math.max(0, Math.round(Number(item.coveredSec) || 0)));
          const coveragePct = Math.min(100, Math.max(Number(existing.coveragePct) || 0, Math.max(0, Math.round(Number(item.coveragePct) || 0))));
          const title = String(item.title || existing.title || videoId).slice(0, 140);
          const payload = { title, realSec, coveredSec, coveragePct, updatedMs: now };
          await rtdbRequest(googleAccessToken, `/v2/watch/${user.uid}/${date}/${videoId}`, "PUT", payload);
          saved++;
        }
        return jsonResponse({ ok: true, saved, serverTimeMs: now });
      }


      if (pathname === "/v2/ota/manifest" && req.method === "GET") {
        const reqChan = (url.searchParams.get("channel") || "prod").toLowerCase();
        // Riya is always locked to prod channel so test builds can never touch her phone
        const channel = (DISPLAY_NAME[user.uid] === "Abhishek" && reqChan === "test") ? "test" : "prod";
        const rawManifest = await rtdbRequest(googleAccessToken, `/v2/ota/channels/${channel}`, "GET");
        let manifest = { bundleVersion: 0, notes: "", files: {} };
        if (rawManifest && typeof rawManifest === "object") {
          const decodedFiles = {};
          const rf = rawManifest.files && typeof rawManifest.files === "object" ? rawManifest.files : {};
          for (const [k, v] of Object.entries(rf)) {
            decodedFiles[String(k).replace(/__DOT__/g, ".")] = v;
          }
          manifest = { ...rawManifest, files: decodedFiles };
        }
        return jsonResponse({
          ok: true,
          serverTimeMs: now,
          channel,
          manifest,
        });
      }

      if (pathname === "/v2/ota/publish" && req.method === "POST") {
        if (DISPLAY_NAME[user.uid] !== "Abhishek") {
          return jsonResponse({ error: "Only Abhishek can publish OTA updates" }, 403);
        }
        const body = await readJsonBody(req);
        const channel = body.channel === "prod" ? "prod" : "test";
        const bundleVersion = Math.max(1, Math.round(Number(body.bundleVersion) || 0));
        const rawFiles = body.files && typeof body.files === "object" ? body.files : {};
        // Firebase RTDB forbids "." in object keys — encode "." as "__DOT__" on write, decode on read
        const encodedFiles = {};
        for (const [k, v] of Object.entries(rawFiles)) {
          encodedFiles[String(k).replace(/\./g, "__DOT__")] = v;
        }
        const manifest = {
          bundleVersion,
          notes: String(body.notes || "").slice(0, 300),
          files: encodedFiles,
          publishedBy: "Abhishek",
          updatedAtMs: now,
        };
        await rtdbRequest(googleAccessToken, `/v2/ota/channels/${channel}`, "PUT", manifest);
        return jsonResponse({
          ok: true,
          serverTimeMs: now,
          channel,
          manifest: { ...manifest, files: rawFiles },
        });
      }

      // Phone files: body is a JSON string of base64, passed to RTDB unchanged.
      if (pathname === "/v2/file" && (req.method === "POST" || req.method === "GET")) {
        const fid = url.searchParams.get("id") || "";
        if (!SD2_ID_RE.test(fid)) return jsonResponse({ error: "Bad file id" }, 400);
        if (req.method === "GET") {
          const data = await rtdbRequest(googleAccessToken, `/v2/files/${fid}`, "GET");
          if (typeof data !== "string") return jsonResponse({ error: "File not found" }, 404);
          return jsonResponse({ ok: true, data });
        }
        if (DISPLAY_NAME[user.uid] !== "Abhishek") return jsonResponse({ error: "Only Abhishek can add files" }, 403);
        const data = await readJsonBody(req);
        if (typeof data !== "string" || !data || data.length > 9500000) return jsonResponse({ error: "Bad or too large file" }, 413);
        await rtdbRequest(googleAccessToken, `/v2/files/${fid}`, "PUT", data);
        return jsonResponse({ ok: true });
      }

      if (pathname === "/v2/content" && req.method === "GET") {
        const raw = await rtdbRequest(googleAccessToken, "/v2/content", "GET");
        const items = raw && typeof raw === "object" ? Object.values(raw).filter(Boolean) : [];
        items.sort((a, b) => {
          const sa = Number(a.seq) || 9999, sb = Number(b.seq) || 9999;
          if (sa !== sb) return sa - sb;
          return String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base", numeric: true });
        });
        return jsonResponse({ ok: true, serverTimeMs: now, items });
      }

      if (pathname === "/v2/content" && req.method === "POST") {
        if (DISPLAY_NAME[user.uid] !== "Abhishek") {
          return jsonResponse({ error: "Only Abhishek can add lectures or study files" }, 403);
        }
        const body = await readJsonBody(req);
        const id = sanitizeKey(body.id || `c_${now}_${Math.random().toString(36).slice(2, 6)}`);
        const area = ["lecture", "syllabus", "pyq", "practice", "notes", "formula"].includes(String(body.area)) ? String(body.area) : "practice";
        const track = body.track === "ssc" ? "ssc" : "bcom";
        const item = {
          id,
          area,
          track,
          subject: String(body.subject || "").slice(0, 60),
          unit: String(body.unit || "").slice(0, 40),
          seq: Math.max(0, Math.min(9999, Math.round(Number(body.seq) || 0))),
          year: String(body.year || "").slice(0, 10),
          kind: body.kind === "solution" ? "solution" : "paper",
          channel: String(body.channel || "").slice(0, 60),
          details: String(body.details || "").slice(0, 120),
          title: String(body.title || "").slice(0, 160),
          url: String(body.url || "").slice(0, 600),
          paperUrl: String(body.paperUrl || "").slice(0, 600),
          solutionUrl: String(body.solutionUrl || "").slice(0, 600),
          source: body.source === "phone" ? "phone" : "drive",
          addedAtMs: now,
        };
        if (!item.title) return jsonResponse({ error: "Missing title" }, 400);
        await rtdbRequest(googleAccessToken, `/v2/content/${id}`, "PUT", item);
        return jsonResponse({ ok: true, serverTimeMs: now, item });
      }

      if (pathname === "/v2/practice" && req.method === "GET") {
        const data = (await rtdbRequest(googleAccessToken, "/v2/practice", "GET")) || {};
        const list = Object.keys(data).map(k => Object.assign({ id: k }, data[k])).filter(x => x && x.title);
        list.sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));
        return jsonResponse({ ok: true, papers: list, serverTimeMs: now });
      }

      if (pathname === "/v2/practice" && req.method === "POST") {
        if (DISPLAY_NAME[user.uid] !== "Abhishek") {
          return jsonResponse({ error: "Only Abhishek can add practice papers or solutions." }, 403);
        }
        const body = await readJsonBody(req);
        const id = SD2_ID_RE.test(String(body.id || "")) ? String(body.id) : ("pp_" + now);
        const title = String(body.title || "").trim().slice(0, 160);
        if (!title) return jsonResponse({ error: "Title is required." }, 400);
        const item = {
          id,
          track: String(body.track || "bcom").toLowerCase() === "ssc" ? "ssc" : "bcom",
          subject: String(body.subject || "General").slice(0, 64),
          year: String(body.year || "").slice(0, 12),
          kind: String(body.kind || "paper").toLowerCase() === "solution" ? "solution" : "paper",
          details: String(body.details || "").slice(0, 120),
          title,
          paperUrl: String(body.paperUrl || "").slice(0, 500),
          solutionUrl: String(body.solutionUrl || "").slice(0, 500),
          source: body.source === "phone" ? "phone" : "drive",
          addedBy: "Abhishek",
          addedAtMs: now,
        };
        await rtdbRequest(googleAccessToken, `/v2/practice/${id}`, "PUT", item);
        return jsonResponse({ ok: true, item, serverTimeMs: now });
      }

      if (pathname === "/v2/summary" && req.method === "GET") {
        const days = getLastNDatesIst(7);
        const cutoffDate = getIstDateStr(-30);
        const [mePres, partnerPres, meWatchAll, partnerWatchAll, meEventsAll, partnerEventsAll, linkData] = await Promise.all([
          rtdbRequest(googleAccessToken, `/v2/presence/${user.uid}`, "GET"),
          rtdbRequest(googleAccessToken, `/v2/presence/${user.partnerUid}`, "GET"),
          rtdbRequest(googleAccessToken, `/v2/watch/${user.uid}`, "GET"),
          rtdbRequest(googleAccessToken, `/v2/watch/${user.partnerUid}`, "GET"),
          rtdbRequest(googleAccessToken, `/v2/events/${user.uid}`, "GET"),
          rtdbRequest(googleAccessToken, `/v2/events/${user.partnerUid}`, "GET"),
          rtdbRequest(googleAccessToken, "/partner/link", "GET"),
        ]);

        // Prune events older than 30 IST days for caller (best-effort)
        if (meEventsAll && typeof meEventsAll === "object") {
          const oldDates = Object.keys(meEventsAll).filter(d => SD2_DATE_RE.test(d) && d < cutoffDate);
          for (const od of oldDates.slice(0, 10)) {
            await rtdbRequest(googleAccessToken, `/v2/events/${user.uid}/${od}`, "DELETE").catch(() => {});
          }
        }

        function pick7(obj) {
          const out = {};
          if (!obj || typeof obj !== "object") return out;
          for (const d of days) {
            if (obj[d]) out[d] = obj[d];
          }
          return out;
        }

        // Best coverage per video across all dates, for exam progress.
        function bestOf(all) {
          const out = {};
          Object.values(all || {}).forEach(day => Object.entries(day || {}).forEach(([vid, r]) => {
            if (r && (!out[vid] || (r.coveragePct || 0) > (out[vid].coveragePct || 0))) out[vid] = r;
          }));
          return out;
        }

        return jsonResponse({
          ok: true,
          serverTimeMs: now,
          link: linkData || null,
          days,
          me: {
            uid: user.uid,
            name: DISPLAY_NAME[user.uid],
            presence: mePres || null,
            watch: pick7(meWatchAll),
            best: bestOf(meWatchAll),
            events: pick7(meEventsAll),
          },
          partner: {
            uid: user.partnerUid,
            name: DISPLAY_NAME[user.partnerUid],
            presence: partnerPres || null,
            watch: pick7(partnerWatchAll),
            best: bestOf(partnerWatchAll),
            events: pick7(partnerEventsAll),
          },
        });
      }

      if (pathname === "/partner/activity" && req.method === "POST") {
        const body = await readJsonBody(req);
        const snapshot = {
          uid: user.uid,
          name: DISPLAY_NAME[user.uid],
          date: String(body.date || "").slice(0, 16),
          onlineAtMs: now,
          currentTab: String(body.currentTab || "Lobby").slice(0, 48),
          currentStudy: String(body.currentStudy || "Browsing StudyDuo").slice(0, 96),
          lastStudiedAtMs: Number(body.lastStudiedAtMs) || 0,
          mood: String(body.mood || "").slice(0, 48),
          studyMinutesToday: Math.max(0, Number(body.studyMinutesToday) || 0),
          pomodorosToday: Math.max(0, Number(body.pomodorosToday) || 0),
          sscDoneToday: Math.max(0, Number(body.sscDoneToday) || 0),
          bcomDoneToday: Math.max(0, Number(body.bcomDoneToday) || 0),
          sscDoneTotal: Math.max(0, Number(body.sscDoneTotal) || 0),
          bcomDoneTotal: Math.max(0, Number(body.bcomDoneTotal) || 0),
          tasksDoneToday: Math.max(0, Number(body.tasksDoneToday) || 0),
          streak: Math.max(0, Number(body.streak) || 0),
          xp: Math.max(0, Number(body.xp) || 0),
          level: Math.max(1, Number(body.level) || 1),
          recentLogs: Array.isArray(body.recentLogs) ? body.recentLogs.slice(0, 15) : [],
        };
        await rtdbRequest(googleAccessToken, `/partner/activity/${user.uid}`, "PUT", snapshot);
        return jsonResponse({ ok: true, authMode: user.authMode || "legacy", serverTimeMs: now });
      }

      if (pathname === "/partner/activity" && req.method === "GET") {
        const [linkData, meData, partnerData] = await Promise.all([
          rtdbRequest(googleAccessToken, "/partner/link", "GET"),
          rtdbRequest(googleAccessToken, `/partner/activity/${user.uid}`, "GET"),
          rtdbRequest(googleAccessToken, `/partner/activity/${peerUid}`, "GET"),
        ]);
        return jsonResponse({
          ok: true,
          authMode: user.authMode || "legacy",
          linked: Boolean(linkData && linkData.linked),
          serverTimeMs: now,
          me: meData || null,
          partner: partnerData || null,
        });
      }

      if (pathname === "/register-device" && req.method === "POST") {
        const body = await readJsonBody(req);
        const fcmToken = String(body.fcmToken || "").trim();
        if (fcmToken.length < 20) {
          return jsonResponse({ error: "Invalid fcmToken" }, 400);
        }
        await rtdbRequest(googleAccessToken, `/users/${user.uid}`, "PATCH", {
          fcmToken,
          name: DISPLAY_NAME[user.uid],
          updatedAtMs: now,
        });
        return jsonResponse({ ok: true });
      }

      if (pathname === "/call/state" && req.method === "GET") {
        const currentCall = await loadActiveOrRingingCall(googleAccessToken, now);
        return jsonResponse({
          ok: true,
          authMode: user.authMode || "legacy",
          serverTimeMs: now,
          call: decorateCall(currentCall, now),
        });
      }

      if (pathname === "/call/start" && req.method === "POST") {
        const existing = await loadActiveOrRingingCall(googleAccessToken, now);

        // Glare handling: if partner is already ringing us, merge into one active call
        if (existing && existing.status === "ringing" && existing.callerUid === peerUid) {
          const activeCall = {
            ...existing,
            status: "active",
            answeredAtMs: now,
            lastHeartbeatAtMs: now,
            updatedAtMs: now,
          };
          await rtdbRequest(googleAccessToken, "/calls/current", "PUT", activeCall);
          const agoraToken = await buildAgoraRtcToken(
            CONFIG.AGORA_APP_ID,
            env.AGORA_APP_CERTIFICATE,
            activeCall.channelName,
            AGORA_UID[user.uid],
            CONFIG.AGORA_TOKEN_TTL_SEC
          );
          await sendFcmDataPush(googleAccessToken, serviceAccount.project_id, peerUid, {
            type: "call_accepted",
            callId: activeCall.callId,
            channelName: activeCall.channelName,
            serverTimeMs: String(now),
          });
          return jsonResponse({
            ok: true,
            joinedExisting: true,
            serverTimeMs: now,
            call: decorateCall(activeCall, now),
            agora: {
              appId: CONFIG.AGORA_APP_ID,
              channelName: activeCall.channelName,
              uid: AGORA_UID[user.uid],
              token: agoraToken,
            },
          });
        }

        // Genuine ongoing or ringing call (stale active calls were already auto-expired by loadActiveOrRingingCall)
        if (existing && (existing.status === "ringing" || existing.status === "active")) {
          const agoraToken = await buildAgoraRtcToken(
            CONFIG.AGORA_APP_ID,
            env.AGORA_APP_CERTIFICATE,
            existing.channelName,
            AGORA_UID[user.uid],
            CONFIG.AGORA_TOKEN_TTL_SEC
          );
          return jsonResponse({
            ok: true,
            alreadyActive: true,
            serverTimeMs: now,
            call: decorateCall(existing, now),
            agora: {
              appId: CONFIG.AGORA_APP_ID,
              channelName: existing.channelName,
              uid: AGORA_UID[user.uid],
              token: agoraToken,
            },
          });
        }

        // Start a brand-new call
        const callId = crypto.randomUUID();
        const channelName = "sd_" + callId.split("-").join("").slice(0, 20);
        const newCall = {
          callId,
          channelName,
          callerUid: user.uid,
          callerName: DISPLAY_NAME[user.uid],
          calleeUid: peerUid,
          calleeName: DISPLAY_NAME[peerUid],
          status: "ringing",
          createdAtMs: now,
          ringExpiresAtMs: now + CONFIG.RING_TIMEOUT_MS,
          updatedAtMs: now,
        };
        await rtdbRequest(googleAccessToken, "/calls/current", "PUT", newCall);
        const agoraToken = await buildAgoraRtcToken(
          CONFIG.AGORA_APP_ID,
          env.AGORA_APP_CERTIFICATE,
          channelName,
          AGORA_UID[user.uid],
          CONFIG.AGORA_TOKEN_TTL_SEC
        );
        const pushSent = await sendFcmDataPush(googleAccessToken, serviceAccount.project_id, peerUid, {
          type: "incoming_call",
          callId,
          channelName,
          callerUid: user.uid,
          callerName: DISPLAY_NAME[user.uid],
          remainingMs: String(CONFIG.RING_TIMEOUT_MS),
          serverTimeMs: String(now),
        });
        return jsonResponse({
          ok: true,
          pushSent,
          serverTimeMs: now,
          call: decorateCall(newCall, now),
          agora: {
            appId: CONFIG.AGORA_APP_ID,
            channelName,
            uid: AGORA_UID[user.uid],
            token: agoraToken,
          },
        });
      }

      if (pathname === "/call/answer" && req.method === "POST") {
        const body = await readJsonBody(req);
        const existing = await loadActiveOrRingingCall(googleAccessToken, now);
        if (!existing || (body.callId && existing.callId !== body.callId)) {
          return jsonResponse({ error: "Call expired" }, 404);
        }
        if (existing.status === "ringing" && existing.calleeUid !== user.uid) {
          return jsonResponse({ error: "Only the person being called can answer" }, 409);
        }
        const activeCall = {
          ...existing,
          status: "active",
          answeredAtMs: existing.answeredAtMs || now,
          lastHeartbeatAtMs: now,
          updatedAtMs: now,
        };
        await rtdbRequest(googleAccessToken, "/calls/current", "PUT", activeCall);
        const agoraToken = await buildAgoraRtcToken(
          CONFIG.AGORA_APP_ID,
          env.AGORA_APP_CERTIFICATE,
          activeCall.channelName,
          AGORA_UID[user.uid],
          CONFIG.AGORA_TOKEN_TTL_SEC
        );
        await sendFcmDataPush(googleAccessToken, serviceAccount.project_id, peerUid, {
          type: "call_accepted",
          callId: activeCall.callId,
          channelName: activeCall.channelName,
          serverTimeMs: String(now),
        });
        return jsonResponse({
          ok: true,
          serverTimeMs: now,
          call: decorateCall(activeCall, now),
          agora: {
            appId: CONFIG.AGORA_APP_ID,
            channelName: activeCall.channelName,
            uid: AGORA_UID[user.uid],
            token: agoraToken,
          },
        });
      }

      if (pathname === "/call/heartbeat" && req.method === "POST") {
        const body = await readJsonBody(req);
        const existing = await loadActiveOrRingingCall(googleAccessToken, now);
        if (!existing || existing.status !== "active" || (body.callId && existing.callId !== body.callId)) {
          return jsonResponse({ ok: false, active: false }, 404);
        }
        await rtdbRequest(googleAccessToken, "/calls/current", "PATCH", {
          lastHeartbeatAtMs: now,
          updatedAtMs: now,
        });
        return jsonResponse({ ok: true, active: true, serverTimeMs: now });
      }

      if (pathname === "/call/renew-token" && req.method === "POST") {
        const body = await readJsonBody(req);
        const existing = await loadActiveOrRingingCall(googleAccessToken, now);
        if (!existing || existing.status !== "active" || (body.callId && existing.callId !== body.callId)) {
          return jsonResponse({ error: "No active call" }, 404);
        }
        await rtdbRequest(googleAccessToken, "/calls/current", "PATCH", {
          lastHeartbeatAtMs: now,
          updatedAtMs: now,
        });
        const agoraToken = await buildAgoraRtcToken(
          CONFIG.AGORA_APP_ID,
          env.AGORA_APP_CERTIFICATE,
          existing.channelName,
          AGORA_UID[user.uid],
          CONFIG.AGORA_TOKEN_TTL_SEC
        );
        return jsonResponse({
          ok: true,
          serverTimeMs: now,
          agora: {
            appId: CONFIG.AGORA_APP_ID,
            channelName: existing.channelName,
            uid: AGORA_UID[user.uid],
            token: agoraToken,
          },
        });
      }

      if ((pathname === "/call/decline" || pathname === "/call/cancel") && req.method === "POST") {
        const body = await readJsonBody(req);
        const existing = await rtdbRequest(googleAccessToken, "/calls/current", "GET");
        if (existing && (existing.status === "ringing" || existing.status === "active")) {
          const matchesId = body.callId
            ? existing.callId === body.callId
            : (existing.status === "active" || existing.callerUid === user.uid);
          if (matchesId) {
            const nextStatus = pathname === "/call/decline"
              ? "declined"
              : (existing.status === "active" ? "ended" : "cancelled");
            const endedCall = {
              ...existing,
              status: nextStatus,
              endedByUid: user.uid,
              endedAtMs: now,
              updatedAtMs: now,
            };
            await rtdbRequest(googleAccessToken, "/calls/current", "PUT", endedCall);
            await sendFcmDataPush(googleAccessToken, serviceAccount.project_id, peerUid, {
              type: "call_end",
              callId: endedCall.callId,
              reason: nextStatus,
              serverTimeMs: String(now),
            });
            return jsonResponse({ ok: true, serverTimeMs: now, call: decorateCall(endedCall, now) });
          }
        }
        return jsonResponse({ ok: true, serverTimeMs: now, call: null });
      }

      return jsonResponse({ error: "Not found" }, 404);
    } catch (err) {
      const status = err && err.status ? err.status : 500;
      const message = err && err.message ? err.message : "Error";
      return jsonResponse({ error: message }, status);
    }
  },
};

function decorateCall(call, now) {
  if (!call) return null;
  return {
    ...call,
    remainingMs: call.status === "ringing" ? Math.max(0, (call.ringExpiresAtMs || 0) - now) : 0,
  };
}

async function loadActiveOrRingingCall(accessToken, now) {
  const call = await rtdbRequest(accessToken, "/calls/current", "GET");
  if (!call || typeof call !== "object") return null;

  if (call.status === "ringing" && now >= (call.ringExpiresAtMs || 0)) {
    await rtdbRequest(accessToken, "/calls/current", "PUT", {
      ...call,
      status: "missed",
      endedAtMs: now,
      updatedAtMs: now,
    });
    return null;
  }

  if (call.status === "active") {
    const startedAt = call.answeredAtMs || call.createdAtMs || now;
    const lastAliveAt = call.lastHeartbeatAtMs || startedAt;
    const exceededMax = now - startedAt >= CONFIG.MAX_CALL_DURATION_MS;
    const isStale = now - lastAliveAt >= CONFIG.STALE_ACTIVE_MS;
    if (exceededMax || isStale) {
      await rtdbRequest(accessToken, "/calls/current", "PUT", {
        ...call,
        status: "ended",
        endedAtMs: now,
        updatedAtMs: now,
      });
      return null;
    }
  }

  return call.status === "ringing" || call.status === "active" ? call : null;
}

async function rtdbRequest(accessToken, path, method, body) {
  const url = `${CONFIG.RTDB_BASE_URL}${path}.json?access_token=${encodeURIComponent(accessToken)}`;
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw httpError(502, `RTDB ${res.status}`);
  return res.json();
}

async function sendFcmDataPush(accessToken, projectId, targetUid, data) {
  // A failed push must not fail a call whose state is already saved.
  try {
    return await deliverFcm(accessToken, projectId, targetUid, data);
  } catch {
    return false;
  }
}

async function deliverFcm(accessToken, projectId, targetUid, data) {
  const userDoc = await rtdbRequest(accessToken, `/users/${targetUid}`, "GET");
  if (!userDoc || !userDoc.fcmToken) return false;

  const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: {
        token: userDoc.fcmToken,
        data,
        android: { priority: "high", ttl: "45s" },
      },
    }),
  });
  return res.ok;
}

function parseServiceAccount(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON || !env.AGORA_APP_CERTIFICATE) {
    throw httpError(500, "Missing secrets");
  }
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!sa.client_email || !sa.private_key || !sa.project_id) {
    throw httpError(500, "Invalid service account");
  }
  return sa;
}

// Firebase RTDB keys cannot contain . # $ [ ] /
function sanitizeKey(v) {
  return String(v).replace(/[^\w-]/g, "_").slice(0, 64);
}

function sd2SafeEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const max = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < max; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function authenticateRequest(req, projectId, env) {
  const appUser = (req.headers.get("X-StudyDuo-User") || "").trim().toLowerCase();
  const appKey = (req.headers.get("X-StudyDuo-Key") || "").trim();

  if (appKey) {
    const tAbh = (env && env.TOKEN_ABHISHEK ? String(env.TOKEN_ABHISHEK) : "").trim();
    const tRiya = (env && env.TOKEN_RIYA ? String(env.TOKEN_RIYA) : "").trim();
    if (tAbh && sd2SafeEq(appKey, tAbh)) {
      return { uid: PLAYER_TO_UID.abhishek, player: "abhishek", authMode: "token" };
    }
    if (tRiya && sd2SafeEq(appKey, tRiya)) {
      return { uid: PLAYER_TO_UID.riya, player: "riya", authMode: "token" };
    }
    if (appUser && appKey === CONFIG.APP_KEY) {
      const mappedUid = PLAYER_TO_UID[appUser];
      if (!mappedUid) throw httpError(403, "Unknown StudyDuo player");
      return { uid: mappedUid, player: appUser, authMode: "appkey" };
    }
    throw httpError(403, "Invalid app key");
  }

  const fbUser = await verifyFirebaseIdToken(req, projectId);
  return { uid: fbUser.uid, player: fbUser.player, authMode: "firebase" };
}

async function verifyFirebaseIdToken(req, projectId) {
  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) throw httpError(401, "No token");

  const parts = authHeader.slice(7).trim().split(".");
  if (parts.length !== 3) throw httpError(401, "Bad token");

  const header = JSON.parse(textDecoder.decode(base64UrlToBytes(parts[0])));
  if (header.alg !== "RSASSA-PKCS1-v1_5" && header.alg !== "RS256") {
    throw httpError(401, "Bad alg");
  }
  const payload = JSON.parse(textDecoder.decode(base64UrlToBytes(parts[1])));
  const signature = base64UrlToBytes(parts[2]);
  const nowSec = Math.floor(Date.now() / 1000);

  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    !payload.sub ||
    !payload.exp ||
    payload.exp <= nowSec
  ) {
    throw httpError(401, "Token invalid");
  }

  const jwk = await getFirebaseJwk(header.kid);
  if (!jwk) throw httpError(401, "Unknown key");

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    signature,
    textEncoder.encode(`${parts[0]}.${parts[1]}`)
  );
  if (!valid) throw httpError(401, "Bad signature");

  return { uid: payload.sub };
}

async function getFirebaseJwk(kid) {
  const now = Date.now();
  if (!jwksCache.keys || now >= jwksCache.expiresAtMs) {
    const res = await fetch(
      "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
    );
    if (!res.ok) throw httpError(502, "JWKS failed");
    const json = await res.json();
    jwksCache = { keys: json.keys || [], expiresAtMs: now + 1_800_000 };
  }
  return jwksCache.keys.find((k) => k.kid === kid) || null;
}

async function getGoogleAccessToken(sa) {
  const now = Date.now();
  if (oauthCache.token && now < oauthCache.expiresAtMs - 60_000) {
    return oauthCache.token;
  }

  const iat = Math.floor(now / 1000);
  const headerB64 = bytesToBase64Url(textEncoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claimsB64 = bytesToBase64Url(
    textEncoder.encode(
      JSON.stringify({
        iss: sa.client_email,
        scope:
          "https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",
        aud: "https://oauth2.googleapis.com/token",
        iat,
        exp: iat + 3600,
      })
    )
  );
  const unsignedJwt = `${headerB64}.${claimsB64}`;
  const pemBody = sa.private_key
    .split("-----BEGIN PRIVATE KEY-----").join("")
    .split("-----END PRIVATE KEY-----").join("")
    .replace(/\s+/g, "");
  const pkcs8Der = base64ToBytes(pemBody);

  const signingKey = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8Der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBytes = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signingKey, textEncoder.encode(unsignedJwt))
  );

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsignedJwt}.${bytesToBase64Url(sigBytes)}`,
    }),
  });
  if (!res.ok) throw httpError(502, `OAuth ${res.status}`);

  const data = await res.json();
  oauthCache = {
    token: data.access_token,
    expiresAtMs: now + (data.expires_in || 3600) * 1000,
  };
  return oauthCache.token;
}

/**
 * Generates an Agora AccessToken2 ("007") RTC token with join/publish privileges.
 */
async function buildAgoraRtcToken(appId, appCertificate, channelName, uid, expireSeconds) {
  const issueTs = Math.floor(Date.now() / 1000);
  const saltBytes = new Uint8Array(4);
  crypto.getRandomValues(saltBytes);
  const salt = new DataView(saltBytes.buffer).getUint32(0, true);
  const uidStr = uid === 0 ? "" : String(uid);

  const rtcService = concatBytes([
    packUint16(1), // SERVICE_TYPE_RTC
    packUint16(4), // 4 privileges
    packUint16(1), packUint32(expireSeconds), // JOIN_CHANNEL
    packUint16(2), packUint32(expireSeconds), // PUBLISH_AUDIO_STREAM
    packUint16(3), packUint32(expireSeconds), // PUBLISH_VIDEO_STREAM
    packUint16(4), packUint32(expireSeconds), // PUBLISH_DATA_STREAM
    packString(channelName),
    packString(uidStr),
  ]);

  const signingInfo = concatBytes([
    packString(appId),
    packUint32(issueTs),
    packUint32(expireSeconds),
    packUint32(salt),
    packUint16(1), // service count
    rtcService,
  ]);

  const step1 = await hmacSha256(packUint32(issueTs), textEncoder.encode(appCertificate));
  const signingKey = await hmacSha256(packUint32(salt), step1);
  const signature = await hmacSha256(signingKey, signingInfo);

  const rawPayload = concatBytes([packBytes(signature), signingInfo]);
  const compressor = new CompressionStream("deflate");
  const writer = compressor.writable.getWriter();
  writer.write(rawPayload);
  writer.close();
  const compressed = new Uint8Array(await new Response(compressor.readable).arrayBuffer());

  return "007" + bytesToBase64(compressed);
}

async function hmacSha256(keyBytes, messageBytes) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, messageBytes));
}

function packUint16(val) {
  const buf = new Uint8Array(2);
  new DataView(buf.buffer).setUint16(0, val, true);
  return buf;
}

function packUint32(val) {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, val >>> 0, true);
  return buf;
}

function packBytes(bytes) {
  return concatBytes([packUint16(bytes.length), bytes]);
}

function packString(str) {
  return packBytes(textEncoder.encode(str));
}

function concatBytes(arrays) {
  const totalLen = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function base64UrlToBytes(b64url) {
  const padded = b64url
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(b64url.length / 4) * 4, "=");
  return base64ToBytes(padded);
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function readJsonBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}
