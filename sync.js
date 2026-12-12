/* Lavender widgets · 기기 간 동기화 (Firebase Realtime Database REST) */
(function () {
  var cfg = window.WIDGET_SYNC || {};
  var base = String(cfg.dbUrl || "").trim().replace(/\/+$/, "");
  var room = String(cfg.room || "widgets").replace(/[.#$\[\]\/]/g, "_");
  var enabled = /^https:\/\/[^\s]+$/.test(base);
  var timers = {}, writing = {}, seen = {}, listeners = [];

  function url(key) { return base + "/" + room + "/" + String(key).replace(/[.#$\[\]\/]/g, "_") + ".json"; }
  function emit(state, err) { listeners.forEach(function (f) { try { f(state, err); } catch (e) {} }); }

  /* 저장된 값 불러오기 → { v: 값, t: 시각 } 또는 null(아직 없음). 네트워크 오류면 reject */
  function load(key, timeout, quiet) {
    if (!enabled) return Promise.resolve(null);
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, timeout || 5000);
    return fetch(url(key), { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) {
        clearTimeout(to);
        if (!j || typeof j.v !== "string") return null;
        if (!quiet) seen[key] = j.t || 0;
        return { v: JSON.parse(j.v), t: j.t || 0 };
      })
      .catch(function (e) { clearTimeout(to); if (!quiet) emit("error", e); throw e; });
  }

  function put(key, value) {
    var t = Date.now();
    seen[key] = t;                       // 내가 쓴 건 '새 변경'으로 착각하지 않게 기억해 둬요
    writing[key] = (writing[key] || 0) + 1;
    return fetch(url(key), { method: "PUT", body: JSON.stringify({ t: t, v: JSON.stringify(value) }) })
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
      if (running || document.hidden || timers[key] || writing[key]) return;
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
    load: load,
    save: save,
    poll: poll,
    onStatus: function (f) { listeners.push(f); }
  };
})();
