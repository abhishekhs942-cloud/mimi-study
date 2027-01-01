(function () {
  "use strict";

  const TOKEN_KEY = "sd2_auth_token";
  const WORKER_BASE = "https://nameless-grass-57d2.abhishekhs445.workers.dev";

  function readToken() {
    try {
      return (localStorage.getItem(TOKEN_KEY) || "").trim();
    } catch (_) {
      return "";
    }
  }

  function writeToken(token) {
    try {
      const clean = (token || "").trim();
      if (clean) localStorage.setItem(TOKEN_KEY, clean);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (_) {}
  }

  function syncNativeToken(token) {
    try {
      const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.StudyDuoCall;
      if (!plugin) return;
      const clean = (token || "").trim();
      if (clean && typeof plugin.setAuthToken === "function") {
        plugin.setAuthToken({ token: clean }).catch(function () {});
      } else if (!clean && typeof plugin.clearAuthToken === "function") {
        plugin.clearAuthToken().catch(function () {});
      }
    } catch (_) {}
  }

  window.sd2GetAuthToken = readToken;

  async function verifyAuthMode(statusEl) {
    const token = readToken();
    const res = await fetch(WORKER_BASE + "/partner/activity", {
      method: "GET",
      headers: {
        "X-StudyDuo-User": "abhishek",
        "X-StudyDuo-Key": token
      }
    });
    const data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      statusEl.textContent = "Check failed: " + (data.error || ("HTTP " + res.status));
      return;
    }
    statusEl.textContent = "Connected! authMode = " + (data.authMode || "unknown");
  }

  function mountKeyUI() {
    if (document.getElementById("sd2KeyBtn")) return;

    const btn = document.createElement("button");
    btn.id = "sd2KeyBtn";
    btn.type = "button";
    btn.textContent = readToken() ? "Key: Saved" : "Key: Set";

    const modal = document.createElement("div");
    modal.id = "sd2KeyModal";
    modal.innerHTML = [
      '<div id="sd2KeyCard">',
      '  <h3>Phone Access Token</h3>',
      '  <p>Paste your personal token once. It stays only on this phone and syncs to calling.</p>',
      '  <input id="sd2KeyInput" type="password" autocomplete="off" placeholder="Paste TOKEN_ABHISHEK or TOKEN_RIYA">',
      '  <div class="sd2-key-row">',
      '    <button id="sd2KeySave" type="button">Save &amp; Test</button>',
      '    <button id="sd2KeyClear" type="button">Clear Token</button>',
      '    <button id="sd2KeyClose" type="button">Close</button>',
      '  </div>',
      '  <div id="sd2KeyStatus"></div>',
      '</div>'
    ].join("");

    document.body.appendChild(btn);
    document.body.appendChild(modal);

    const input = document.getElementById("sd2KeyInput");
    const statusEl = document.getElementById("sd2KeyStatus");

    btn.addEventListener("click", function () {
      input.value = readToken();
      statusEl.textContent = readToken() ? "Token saved locally." : "No token saved yet (legacy mode).";
      modal.classList.add("open");
    });

    document.getElementById("sd2KeyClose").addEventListener("click", function () {
      modal.classList.remove("open");
    });

    document.getElementById("sd2KeySave").addEventListener("click", async function () {
      const val = input.value.trim();
      if (val.length < 16) {
        statusEl.textContent = "Token looks too short (use a long random string).";
        return;
      }
      writeToken(val);
      syncNativeToken(val);
      btn.textContent = "Key: Saved";
      statusEl.textContent = "Testing token...";
      try {
        await verifyAuthMode(statusEl);
      } catch (e) {
        statusEl.textContent = "Saved locally, test failed: " + (e && e.message ? e.message : "offline");
      }
    });

    document.getElementById("sd2KeyClear").addEventListener("click", function () {
      writeToken("");
      syncNativeToken("");
      input.value = "";
      btn.textContent = "Key: Set";
      statusEl.textContent = "Token cleared (reverted to legacy overlap key).";
    });
  }

  function boot() {
    syncNativeToken(readToken());
    mountKeyUI();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();