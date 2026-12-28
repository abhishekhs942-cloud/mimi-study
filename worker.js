/**
 * StudyDuo Private Calling Worker (Cloudflare Workers - Zero Dependencies)
 * Endpoints:
 *   GET  /health            -> status check (never exposes secrets)
 *   GET  /call/state        -> current call state + remainingMs (auth required)
 *   POST /register-device   -> save FCM token for caller (auth required)
 *   POST /call/start        -> start or glare-join a call (auth required)
 *   POST /call/answer       -> answer incoming call + get Agora token (auth required)
 *   POST /call/decline      -> decline incoming call + stop ringing (auth required)
 *   POST /call/cancel       -> cancel/end call + stop ringing (auth required)
 *
 * Required Cloudflare Secrets:
 *   AGORA_APP_CERTIFICATE
 *   FIREBASE_SERVICE_ACCOUNT_JSON
 */

const CONFIG = {
  ABHISHEK_UID: "DM4SlcCX1ldQl6UzfSIhcaek3L52",
  RIYA_UID: "yLUpDg1oDzQf22Uj4slW4CqDPyN2",
  RTDB_URL: "https://studyduo-call-default-rtdb.asia-southeast1.firebasedatabase.app",
  AGORA_APP_ID: "f0469cacf1fb4193a00a62407ff58b4a",
  RING_TIMEOUT_MS: 45_000,
  MAX_ACTIVE_CALL_MS: 3 * 60 * 60 * 1000,
  AGORA_TOKEN_TTL_SEC: 3600,
};

const ALLOWED_UIDS = new Set([CONFIG.ABHISHEK_UID, CONFIG.RIYA_UID]);
const PARTNER_OF = {
  [CONFIG.ABHISHEK_UID]: CONFIG.RIYA_UID,
  [CONFIG.RIYA_UID]: CONFIG.ABHISHEK_UID,
};
const NAME_OF = {
  [CONFIG.ABHISHEK_UID]: "Abhishek",
  [CONFIG.RIYA_UID]: "Riya",
};
const AGORA_UID_OF = {
  [CONFIG.ABHISHEK_UID]: 1001,
  [CONFIG.RIYA_UID]: 1002,
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

// Soft in-memory caches (Worker may reuse across warm requests, regenerates cleanly if evicted)
let cachedOAuth = { token: null, expiresAtMs: 0 };
let cachedJwks = { keys: null, expiresAtMs: 0 };

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (path === "/health" && request.method === "GET") {
        let hasValidFirebaseJson = false;
        let projectId = null;
        if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
          try {
            const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
            hasValidFirebaseJson = Boolean(sa.client_email && sa.private_key && sa.project_id);
            projectId = sa.project_id || null;
          } catch {
            hasValidFirebaseJson = false;
          }
        }
        return json({
          ok: true,
          service: "studyduo-call-worker",
          projectId,
          secretsReady: {
            agoraCertificate: Boolean(env.AGORA_APP_CERTIFICATE && env.AGORA_APP_CERTIFICATE.length >= 16),
            firebaseServiceAccount: hasValidFirebaseJson,
          },
          serverTimeMs: Date.now(),
        });
      }

      const sa = parseServiceAccount(env);
      const user = await verifyFirebaseIdToken(request, sa.project_id);
      if (!ALLOWED_UIDS.has(user.uid)) {
        return json({ error: "Account not authorized for StudyDuo." }, 403);
      }

      const partnerUid = PARTNER_OF[user.uid];
      const oauthToken = await getGoogleOAuthToken(sa);

      if (path === "/register-device" && request.method === "POST") {
        const body = await readJson(request);
        const fcmToken = String(body.fcmToken || "").trim();
        if (!fcmToken || fcmToken.length < 20) {
          return json({ error: "Valid fcmToken required." }, 400);
        }
        await rtdbRequest(oauthToken, `/users/${user.uid}`, "PATCH", {
          fcmToken,
          name: NAME_OF[user.uid],
          updatedAtMs: Date.now(),
        });
        return json({ ok: true });
      }

      if (path === "/call/state" && request.method === "GET") {
        const now = Date.now();
        const current = await loadAndCleanActiveCall(oauthToken, now);
        return json({ ok: true, serverTimeMs: now, call: decorateCall(current, now) });
      }

      if (path === "/call/start" && request.method === "POST") {
        const now = Date.now();
        const existing = await loadAndCleanActiveCall(oauthToken, now);

        // Glare handling: if partner is already ringing us, join that single call!
        if (existing && existing.status === "ringing" && existing.callerUid === partnerUid) {
          const accepted = {
            ...existing,
            status: "active",
            answeredAtMs: now,
            updatedAtMs: now,
          };
          await rtdbRequest(oauthToken, "/calls/current", "PUT", accepted);
          const agoraToken = await buildAgoraRtcToken(
            CONFIG.AGORA_APP_ID,
            env.AGORA_APP_CERTIFICATE,
            accepted.channelName,
            AGORA_UID_OF[user.uid],
            CONFIG.AGORA_TOKEN_TTL_SEC
          );
          await sendFcmData(oauthToken, sa.project_id, partnerUid, {
            type: "call_accepted",
            callId: accepted.callId,
            channelName: accepted.channelName,
            serverTimeMs: String(now),
          });
          return json({
            ok: true,
            joinedExisting: true,
            serverTimeMs: now,
            call: decorateCall(accepted, now),
            agora: {
              appId: CONFIG.AGORA_APP_ID,
              channelName: accepted.channelName,
              uid: AGORA_UID_OF[user.uid],
              token: agoraToken,
            },
          });
        }

        // If caller already has a valid ringing/active call, return it cleanly.
        if (existing && (existing.status === "ringing" || existing.status === "active")) {
          const agoraToken = await buildAgoraRtcToken(
            CONFIG.AGORA_APP_ID,
            env.AGORA_APP_CERTIFICATE,
            existing.channelName,
            AGORA_UID_OF[user.uid],
            CONFIG.AGORA_TOKEN_TTL_SEC
          );
          return json({
            ok: true,
            alreadyActive: true,
            serverTimeMs: now,
            call: decorateCall(existing, now),
            agora: {
              appId: CONFIG.AGORA_APP_ID,
              channelName: existing.channelName,
              uid: AGORA_UID_OF[user.uid],
              token: agoraToken,
            },
          });
        }

        const callId = crypto.randomUUID();
        const channelName = `sd_${callId.replace(/-/g, "").slice(0, 20)}`;
        const call = {
          callId,
          channelName,
          callerUid: user.uid,
          callerName: NAME_OF[user.uid],
          calleeUid: partnerUid,
          calleeName: NAME_OF[partnerUid],
          status: "ringing",
          createdAtMs: now,
          ringExpiresAtMs: now + CONFIG.RING_TIMEOUT_MS,
          updatedAtMs: now,
        };

        await rtdbRequest(oauthToken, "/calls/current", "PUT", call);

        const agoraToken = await buildAgoraRtcToken(
          CONFIG.AGORA_APP_ID,
          env.AGORA_APP_CERTIFICATE,
          channelName,
          AGORA_UID_OF[user.uid],
          CONFIG.AGORA_TOKEN_TTL_SEC
        );

        const pushSent = await sendFcmData(oauthToken, sa.project_id, partnerUid, {
          type: "incoming_call",
          callId,
          channelName,
          callerUid: user.uid,
          callerName: NAME_OF[user.uid],
          remainingMs: String(CONFIG.RING_TIMEOUT_MS),
          serverTimeMs: String(now),
        });

        return json({
          ok: true,
          pushSent,
          serverTimeMs: now,
          call: decorateCall(call, now),
          agora: {
            appId: CONFIG.AGORA_APP_ID,
            channelName,
            uid: AGORA_UID_OF[user.uid],
            token: agoraToken,
          },
        });
      }

      if (path === "/call/answer" && request.method === "POST") {
        const body = await readJson(request);
        const now = Date.now();
        const existing = await loadAndCleanActiveCall(oauthToken, now);
        if (!existing || (body.callId && existing.callId !== body.callId)) {
          return json({ error: "Call expired or not found." }, 404);
        }
        if (existing.calleeUid !== user.uid && existing.callerUid !== user.uid) {
          return json({ error: "Not a participant." }, 403);
        }

        const active = {
          ...existing,
          status: "active",
          answeredAtMs: existing.answeredAtMs || now,
          updatedAtMs: now,
        };
        await rtdbRequest(oauthToken, "/calls/current", "PUT", active);

        const agoraToken = await buildAgoraRtcToken(
          CONFIG.AGORA_APP_ID,
          env.AGORA_APP_CERTIFICATE,
          active.channelName,
          AGORA_UID_OF[user.uid],
          CONFIG.AGORA_TOKEN_TTL_SEC
        );

        await sendFcmData(oauthToken, sa.project_id, partnerUid, {
          type: "call_accepted",
          callId: active.callId,
          channelName: active.channelName,
          serverTimeMs: String(now),
        });

        return json({
          ok: true,
          serverTimeMs: now,
          call: decorateCall(active, now),
          agora: {
            appId: CONFIG.AGORA_APP_ID,
            channelName: active.channelName,
            uid: AGORA_UID_OF[user.uid],
            token: agoraToken,
          },
        });
      }

      if ((path === "/call/decline" || path === "/call/cancel") && request.method === "POST") {
        const body = await readJson(request);
        const now = Date.now();
        const existing = await rtdbRequest(oauthToken, "/calls/current", "GET");
        if (existing && (!body.callId || existing.callId === body.callId)) {
          const endStatus = path === "/call/decline"
            ? "declined"
            : existing.status === "active"
              ? "ended"
              : "cancelled";
          const ended = {
            ...existing,
            status: endStatus,
            endedByUid: user.uid,
            endedAtMs: now,
            updatedAtMs: now,
          };
          await rtdbRequest(oauthToken, "/calls/current", "PUT", ended);
          await sendFcmData(oauthToken, sa.project_id, partnerUid, {
            type: "call_end",
            callId: ended.callId,
            reason: endStatus,
            serverTimeMs: String(now),
          });
          return json({ ok: true, serverTimeMs: now, call: decorateCall(ended, now) });
        }
        return json({ ok: true, serverTimeMs: now, call: null });
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      const status = err && err.status ? err.status : 500;
      return json({ error: err && err.message ? err.message : "Internal error" }, status);
    }
  },
};

function decorateCall(call, now) {
  if (!call) return null;
  if (call.status === "ringing") {
    return { ...call, remainingMs: Math.max(0, (call.ringExpiresAtMs || 0) - now) };
  }
  return { ...call, remainingMs: 0 };
}

async function loadAndCleanActiveCall(oauthToken, now) {
  const call = await rtdbRequest(oauthToken, "/calls/current", "GET");
  if (!call || typeof call !== "object") return null;

  if (call.status === "ringing" && now >= (call.ringExpiresAtMs || 0)) {
    const expired = { ...call, status: "missed", endedAtMs: now, updatedAtMs: now };
    await rtdbRequest(oauthToken, "/calls/current", "PUT", expired);
    return null;
  }
  if (call.status === "active" && now - (call.answeredAtMs || call.createdAtMs || now) >= CONFIG.MAX_ACTIVE_CALL_MS) {
    const expired = { ...call, status: "ended", endedAtMs: now, updatedAtMs: now };
    await rtdbRequest(oauthToken, "/calls/current", "PUT", expired);
    return null;
  }
  if (call.status === "ringing" || call.status === "active") {
    return call;
  }
  return null;
}

async function rtdbRequest(oauthToken, path, method, body) {
  const url = `${CONFIG.RTDB_URL}${path}.json?access_token=${encodeURIComponent(oauthToken)}`;
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text();
    throw httpError(502, `RTDB error (${res.status}): ${text.slice(0, 120)}`);
  }
  return res.json();
}

async function sendFcmData(oauthToken, projectId, targetUid, dataMap) {
  const target = await rtdbRequest(oauthToken, `/users/${targetUid}`, "GET");
  if (!target || !target.fcmToken) return false;

  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${oauthToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: {
        token: target.fcmToken,
        data: dataMap,
        android: {
          priority: "high",
          ttl: "45s",
        },
      },
    }),
  });
  return res.ok;
}

function parseServiceAccount(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    throw httpError(500, "Missing FIREBASE_SERVICE_ACCOUNT_JSON secret.");
  }
  if (!env.AGORA_APP_CERTIFICATE) {
    throw httpError(500, "Missing AGORA_APP_CERTIFICATE secret.");
  }
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!sa.client_email || !sa.private_key || !sa.project_id) {
    throw httpError(500, "Invalid FIREBASE_SERVICE_ACCOUNT_JSON secret.");
  }
  return sa;
}

async function verifyFirebaseIdToken(request, projectId) {
  const authHeader = request.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) throw httpError(401, "Missing Bearer token.");

  const token = match[1].trim();
  const parts = token.split(".");
  if (parts.length !== 3) throw httpError(401, "Malformed token.");

  const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
  const sig = base64UrlToBytes(parts[2]);
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) throw httpError(401, "Invalid token audience.");
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw httpError(401, "Invalid token issuer.");
  if (!payload.sub || typeof payload.sub !== "string") throw httpError(401, "Missing subject.");
  if (!payload.exp || payload.exp <= nowSec) throw httpError(401, "Token expired.");

  const jwk = await getGoogleJwk(header.kid);
  if (!jwk) throw httpError(401, "Unknown signing key.");

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, signedData);
  if (!ok) throw httpError(401, "Invalid token signature.");

  return { uid: payload.sub, email: payload.email || null };
}

async function getGoogleJwk(kid) {
  const now = Date.now();
  if (!cachedJwks.keys || now >= cachedJwks.expiresAtMs) {
    const res = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    if (!res.ok) throw httpError(502, "Failed to fetch Firebase public keys.");
    const data = await res.json();
    cachedJwks = { keys: data.keys || [], expiresAtMs: now + 30 * 60 * 1000 };
  }
  return cachedJwks.keys.find((k) => k.kid === kid) || null;
}

async function getGoogleOAuthToken(sa) {
  const now = Date.now();
  if (cachedOAuth.token && now < cachedOAuth.expiresAtMs - 60_000) {
    return cachedOAuth.token;
  }

  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;
  const headerB64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claimB64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({
    iss: sa.client_email,
    scope: [
      "https://www.googleapis.com/auth/firebase.messaging",
      "https://www.googleapis.com/auth/firebase.database",
      "https://www.googleapis.com/auth/userinfo.email",
    ].join(" "),
    aud: "https://oauth2.googleapis.com/token",
    iat,
    exp,
  })));
  const unsignedJwt = `${headerB64}.${claimB64}`;

  const privateKeyDer = pemToDer(sa.private_key);
  const key = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyDer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsignedJwt));
  const jwt = `${unsignedJwt}.${bytesToBase64Url(new Uint8Array(sig))}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw httpError(502, `OAuth token error (${res.status}): ${errText.slice(0, 120)}`);
  }
  const data = await res.json();
  cachedOAuth = {
    token: data.access_token,
    expiresAtMs: now + (data.expires_in || 3600) * 1000,
  };
  return cachedOAuth.token;
}

// --- Agora RTC AccessToken2 (007) generator using Web Crypto + zlib CompressionStream ---
async function buildAgoraRtcToken(appId, appCert, channelName, uid, expireSec) {
  const issueTs = Math.floor(Date.now() / 1000);
  const saltBytes = new Uint8Array(4);
  crypto.getRandomValues(saltBytes);
  const salt = new DataView(saltBytes.buffer).getUint32(0, true);
  const uidStr = uid === 0 ? "" : String(uid);

  const enc = new TextEncoder();
  const rtcPrivileges = [
    [1, expireSec], // JoinChannel
    [2, expireSec], // PublishAudioStream
    [3, expireSec], // PublishVideoStream (ready for Phase 2)
    [4, expireSec], // PublishDataStream
  ];

  const rtcServicePacked = concatBytes([
    packUint16(1), // ServiceRtc type = 1
    packUint16(rtcPrivileges.length),
    ...rtcPrivileges.flatMap(([k, v]) => [packUint16(k), packUint32(v)]),
    packString(channelName),
    packString(uidStr),
  ]);

  const signingInfo = concatBytes([
    packString(appId),
    packUint32(issueTs),
    packUint32(expireSec),
    packUint32(salt),
    packUint16(1), // 1 service
    rtcServicePacked,
  ]);

  const signingStep1 = await hmacSha256(packUint32(issueTs), enc.encode(appCert));
  const signingKey = await hmacSha256(packUint32(salt), signingStep1);
  const signature = await hmacSha256(signingKey, signingInfo);

  const rawContent = concatBytes([packBytes(signature), signingInfo]);
  const compressed = await zlibDeflate(rawContent);
  return "007" + bytesToBase64(compressed);
}

async function hmacSha256(keyBytes, msgBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, msgBytes);
  return new Uint8Array(sig);
}

async function zlibDeflate(bytes) {
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

function packUint16(n) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, true);
  return b;
}

function packUint32(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
}

function packBytes(bytes) {
  return concatBytes([packUint16(bytes.length), bytes]);
}

function packString(str) {
  return packBytes(new TextEncoder().encode(str));
}

function concatBytes(arrays) {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function pemToDer(pem) {
  const clean = pem.replace(/-----BEGIN [^-]+-----/, "").replace(/-----END [^-]+-----/, "").replace(/\s+/g, "");
  return base64ToBytes(clean);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function base64UrlToBytes(b64url) {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64url.length / 4) * 4, "=");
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

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}
