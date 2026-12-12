/* Lavender widgets · 기기 간 동기화 (Firebase Realtime Database REST) */
(function () {
  var cfg = window.WIDGET_SYNC || {};
  var base = String(cfg.dbUrl || "").trim().replace(/\/+$/, "");
  var room = String(cfg.room || "widgets").replace(/[.#$\[\]\/]/g, "_");
  var enabled = /^https:\/\/[^\s]+$/.test(base);
  var timers = {}, listeners = [];

  function url(key) { return base + "/" + room + "/" + String(key).replace(/[.#$\[\]\/]/g, "_") + ".json"; }
  function emit(state, err) { listeners.forEach(function (f) { try { f(state, err); } catch (e) {} }); }

  /* 저장된 값 불러오기 → { v: 값, t: 시각 } 또는 null(아직 없음). 네트워크 오류면 reject */
  function load(key, timeout) {
    if (!enabled) return Promise.resolve(null);
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, timeout || 5000);
    return fetch(url(key), { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) {
        clearTimeout(to);
        if (!j || typeof j.v !== "string") return null;
        return { v: JSON.parse(j.v), t: j.t || 0 };
      })
      .catch(function (e) { clearTimeout(to); emit("error", e); throw e; });
  }

  function put(key, value) {
    return fetch(url(key), { method: "PUT", body: JSON.stringify({ t: Date.now(), v: JSON.stringify(value) }) })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); emit("saved"); })
      .catch(function (e) { emit("error", e); throw e; });
  }

  /* 저장하기 (연달아 호출하면 마지막 것만 보내요) */
  function save(key, value, delay) {
    if (!enabled) return;
    clearTimeout(timers[key]);
    emit("saving");
    timers[key] = setTimeout(function () { put(key, value).catch(function () {}); }, delay == null ? 600 : delay);
  }

  window.Sync = {
    enabled: enabled,
    load: load,
    save: save,
    onStatus: function (f) { listeners.push(f); }
  };
})();
