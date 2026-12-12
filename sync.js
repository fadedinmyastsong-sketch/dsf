/* Lavender widgets · 기기 간 동기화 (Firebase Realtime Database REST + 암호화)
   저장할 때 브라우저에서 암호(AES-256-GCM)로 잠가서 올리고, 불러올 때 풀어요.
   암호는 Firebase에도 코드에도 저장되지 않아요. */
(function () {
  var cfg = window.WIDGET_SYNC || {};
  var base = String(cfg.dbUrl || "").trim().replace(/\/+$/, "");
  var room = String(cfg.room || "widgets").replace(/[.#$\[\]\/]/g, "_");
  var enabled = /^https:\/\/[^\s]+$/.test(base);
  var encOn = enabled && cfg.encrypt !== false;           // 기본값: 암호화 켜짐
  var PASS_KEY = "lavenderWidgetPass.v1";
  var timers = {}, writing = {}, seen = {}, listeners = [];
  var keyP = null, askP = null, ignoreHash = false, badPass = "", lastPass = "";

  function url(key) { return base + "/" + room + "/" + String(key).replace(/[.#$\[\]\/]/g, "_") + ".json"; }
  function emit(state, err) { listeners.forEach(function (f) { try { f(state, err); } catch (e) {} }); }

  /* ---------- 암호화 ---------- */
  function b64(buf) { var b = new Uint8Array(buf), s = ""; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
  function unb64(str) { var s = atob(str), b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }

  function readPass() {
    try {
      var m = (location.hash || "").match(/[#&]pw=([^&]+)/);       // 주소 뒤에 #pw=암호 를 붙여도 돼요
      if (m && !ignoreHash) { var p = decodeURIComponent(m[1]); try { localStorage.setItem(PASS_KEY, p); } catch (e) {} return p; }
      var q = localStorage.getItem(PASS_KEY) || "";
      return q && q === badPass ? "" : q;
    } catch (e) { return ""; }
  }
  function clearPass() { try { localStorage.removeItem(PASS_KEY); } catch (e) {} }

  function derive(pass) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]).then(function (m) {
      return crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: enc.encode("lavender-widgets:" + room), iterations: 150000, hash: "SHA-256" },
        m, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }

  /* 암호 입력 화면 (위젯 위에 덮어서 보여줘요) */
  function askPass(msg) {
    if (askP) return askP;
    askP = new Promise(function (resolve) {
      var ov = document.createElement("div");
      ov.setAttribute("style", "position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;gap:8px;padding:6px 10px;background:linear-gradient(135deg,#F8F6FF,#F2EEFF);border-radius:16px;font-family:Quicksand,Inter,-apple-system,sans-serif;color:#4B3A9E;box-sizing:border-box");
      var lab = document.createElement("span");
      lab.textContent = "🔒";
      lab.setAttribute("style", "font-size:14px");
      var inp = document.createElement("input");
      inp.type = "password"; inp.autocomplete = "off";
      inp.placeholder = msg || "암호 입력 (처음이면 새로 정해요)";
      inp.setAttribute("style", "flex:1;min-width:0;border:1px solid #CFC1F7;border-radius:10px;padding:7px 10px;font:inherit;font-size:12px;color:#4B3A9E;background:#fff;outline:none");
      var btn = document.createElement("button");
      btn.textContent = "열기";
      btn.setAttribute("style", "border:0;border-radius:10px;padding:7px 12px;font:inherit;font-size:12px;font-weight:700;color:#fff;background:#8B6EE8;cursor:pointer;white-space:nowrap");
      var finished = false, iv = null;
      function finish(v) {
        if (finished) return;
        finished = true; clearInterval(iv);
        try { localStorage.setItem(PASS_KEY, v); } catch (e) {}
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        askP = null; resolve(v);
      }
      function done() { if (inp.value) { badPass = ""; finish(inp.value); } }
      // 같은 기기의 다른 위젯에서 이미 암호를 입력했다면 자동으로 열어요
      iv = setInterval(function () { var p = readPass(); if (p && p !== badPass) finish(p); }, 800);
      btn.onclick = done;
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") done(); });
      ov.appendChild(lab); ov.appendChild(inp); ov.appendChild(btn);
      document.body.appendChild(ov);
      setTimeout(function () { try { inp.focus(); } catch (e) {} }, 50);
    });
    return askP;
  }

  function getKey(quiet, msg) {
    if (keyP) return keyP;
    if (!(window.crypto && crypto.subtle)) return Promise.reject({ code: "NOCRYPTO" });
    var pass = readPass();
    lastPass = pass;
    if (pass) keyP = derive(pass);
    else if (quiet) return Promise.reject({ code: "NOKEY" });
    else keyP = askPass(msg).then(function (p) { lastPass = p; return derive(p); });
    keyP = keyP.catch(function (e) { keyP = null; throw e; });
    return keyP;
  }
  function encryptText(text) {
    return getKey(false).then(function (k) {
      var iv = crypto.getRandomValues(new Uint8Array(12));
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k, new TextEncoder().encode(text))
        .then(function (buf) { return { i: b64(iv), d: b64(buf) }; });
    });
  }
  function decryptObj(obj, quiet, msg) {
    return getKey(quiet, msg).then(function (k) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(obj.i) }, k, unb64(obj.d));
    }).then(function (buf) { return new TextDecoder().decode(buf); })
      .catch(function (e) {
        if (quiet || (e && (e.code === "NOKEY" || e.code === "NOCRYPTO"))) throw e;
        badPass = lastPass; ignoreHash = true; keyP = null; clearPass();   // 암호가 틀렸어요 → 다시 물어봐요
        return decryptObj(obj, false, "암호가 달라요 · 다시 입력");
      });
  }

  /* ---------- 불러오기 / 저장 ---------- */
  /* 저장된 값 불러오기 → { v: 값, t: 시각 } 또는 null(아직 없음). 네트워크 오류면 reject */
  function load(key, timeout, quiet) {
    if (!enabled) return Promise.resolve(null);
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, timeout || 5000);
    return fetch(url(key), { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) {
        clearTimeout(to);
        if (!j) return null;
        var t = j.t || 0;
        if (j.e && typeof j.e.d === "string") {                     // 암호화된 데이터
          return decryptObj(j.e, quiet).then(function (txt) {
            if (!quiet) seen[key] = t;
            return { v: JSON.parse(txt), t: t };
          });
        }
        if (typeof j.v === "string") {                              // 예전(암호화 전) 데이터
          var val = JSON.parse(j.v);
          if (!quiet) { seen[key] = t; if (encOn) put(key, val).catch(function () {}); }   // 바로 암호화해서 다시 저장
          return { v: val, t: t };
        }
        return null;
      })
      .catch(function (e) { clearTimeout(to); if (!quiet) emit("error", e); throw e; });
  }

  function put(key, value) {
    var t = Date.now();
    seen[key] = t;                       // 내가 쓴 건 '새 변경'으로 착각하지 않게 기억해 둬요
    writing[key] = (writing[key] || 0) + 1;
    var body = encOn
      ? encryptText(JSON.stringify(value)).then(function (e) { return JSON.stringify({ t: t, e: e }); })
      : Promise.resolve(JSON.stringify({ t: t, v: JSON.stringify(value) }));
    return body.then(function (b) { return fetch(url(key), { method: "PUT", body: b }); })
      .then(function (r) { writing[key]--; if (!r.ok) throw new Error("HTTP " + r.status); emit("saved"); })
      .catch(function (e) { writing[key] = Math.max(0, (writing[key] || 1) - 1); emit("error", e); throw e; });
  }

  /* 저장하기 (연달아 호출하면 마지막 것만 보내요) */
  function save(key, value, delay) {
    if (!enabled) return;
    clearTimeout(timers[key]);
    emit("saving");
    timers[key] = setTimeout(function () {
      timers[key] = null;
      put(key, value).catch(function () {});
    }, delay == null ? 600 : delay);
  }

  /* 몇 초마다 다른 기기에서 바뀐 게 있는지 확인해서 apply(r)를 불러줘요.
     busy()가 true면(입력 중 등) 그 순간은 건너뛰어요. 화면이 숨겨져 있으면 쉬고, 다시 보이면 바로 확인해요. */
  function poll(key, ms, apply, busy) {
    if (!enabled) return;
    var running = false;
    function tick() {
      if (running || document.hidden || timers[key] || writing[key] || askP) return;
      if (busy && busy()) return;
      running = true;
      load(key, 6000, true).then(function (r) {
        running = false;
        if (!r || timers[key] || writing[key]) return;
        if (busy && busy()) return;
        if (r.t !== seen[key]) { seen[key] = r.t; apply(r); }
      }).catch(function () { running = false; });
    }
    setInterval(tick, ms || 15000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); });
  }

  window.Sync = {
    enabled: enabled,
    encrypted: encOn,
    load: load,
    save: save,
    poll: poll,
    onStatus: function (f) { listeners.push(f); }
  };
})();
