"use strict";
/* Two things, both configured in js/review-config.js:
 *
 * 1. window.Review: the store's own rating pop-up (StoreKit on iOS, Play
 *    In-App Review on Android, through @capacitor-community/in-app-review).
 *    Requested from the win card, never mid-level, when ALL of these hold:
 *      - at least review.minPuzzlesSolved puzzles finished (25: the first
 *        request comes on the 25th win);
 *      - no interstitial ad finished in the last review.minSecondsAfterAd;
 *      - none requested in the last review.minDaysBetween days (a month).
 *    App only; the website never asks. Apple and Google ration the pop-up
 *    themselves (Apple: three times a year) and never say whether it
 *    appeared, so a request is counted as made the moment it is sent.
 *
 * 2. window.Feedback: Settings → Send feedback. A message (required, up to
 *    feedback.maxLength) and an optional email, written to Firestore's
 *    `feedback` collection through the REST API with fetch(): one request,
 *    no SDK, no bundler, the same code on iOS, Android and the website. The
 *    document's createdAt is the server's clock, which firestore.rules
 *    checks. Device details come from @capacitor/device and @capacitor/app
 *    in the apps and from the browser on the website.
 *
 * Review state is kept under colourjars.review.v2, apart from progress, so
 * "Reset progress" does not make it ask again. */

(function () {
  var CFG = window.REVIEW_CONFIG;
  if (!CFG) return;
  var KEY = "colourjars.review.v2";
  var DAY = 24 * 60 * 60 * 1000;

  var hooks = {
    context: function () { return { solved: 0, levelReached: 0 }; },
    track: function () {},
  };

  /* ───────── platform ───────── */

  function platform() {
    try {
      var C = window.Capacitor;
      if (C && C.isNativePlatform && C.isNativePlatform()) {
        var p = C.getPlatform();
        if (p === "ios" || p === "android") return p;
      }
    } catch (e) {}
    return "web";
  }

  function plugin(name) {
    try {
      var C = window.Capacitor;
      if (platform() === "web" || !C) return null;
      if (C.registerPlugin) return C.registerPlugin(name);
      return C.Plugins ? C.Plugins[name] : null;
    } catch (e) { return null; }
  }

  function $(id) { return document.getElementById(id); }
  function words(s) { return String(s || "").replace(/\{game\}/g, CFG.gameName); }

  /* ═════════ 1. the store's review pop-up ═════════ */

  function read() {
    var m = { lastAt: 0, requests: 0 };
    try {
      var raw = window.Store && window.Store.read(KEY);
      if (raw) {
        var v = JSON.parse(raw);
        if (typeof v.lastAt === "number") m.lastAt = v.lastAt;
        if (typeof v.requests === "number") m.requests = v.requests;
      }
    } catch (e) {}
    return m;
  }
  var mem = read();
  function write() {
    try { window.Store.write(KEY, JSON.stringify(mem)); } catch (e) {}
  }

  function lastAdAt() {
    try { return (window.Ads && window.Ads.lastAdAt && window.Ads.lastAdAt()) || 0; }
    catch (e) { return 0; }
  }

  var forcedOnce = false;
  /* ctx: { solved }. The reason it would not ask, or "" when it would. */
  function blockedBy(ctx, now) {
    ctx = ctx || {};
    var R = CFG.review;
    if (platform() === "web") return "web";
    if (CFG.debug && CFG.debug.forceOnNextWin && !forcedOnce) return "";
    if ((ctx.solved || 0) < R.minPuzzlesSolved) return "too-early";
    var ad = lastAdAt();
    if (ad && now - ad < R.minSecondsAfterAd * 1000) return "ad";
    if (mem.lastAt && now - mem.lastAt < R.minDaysBetween * DAY) return "waiting";
    return "";
  }

  async function request(source) {
    var IR = plugin("InAppReview");
    if (!IR || !IR.requestReview) return false;
    /* Recorded before the call: if it throws, asking again on the very next
       win would be worse than having asked once fewer. */
    mem.lastAt = Date.now();
    mem.requests += 1;
    write();
    hooks.track("review_request", { source: source, times: mem.requests });
    try { await IR.requestReview(); } catch (e) { return false; }
    return true;
  }

  /* Called by app.js when the win card is up. Resolves to true if the pop-up
   * was requested. */
  function noteWin(ctx) {
    if (blockedBy(ctx, Date.now())) return Promise.resolve(false);
    if (CFG.debug && CFG.debug.forceOnNextWin) forcedOnce = true;
    return request("win");
  }

  /* ═════════ 2. the feedback form ═════════ */

  var onClose = null;   /* where to go back to when the form closes */
  var sending = false;

  function fillCopy() {
    var c = CFG.copy;
    $("settings-feedback-label").textContent = words(c.settingsRow);
    $("settings-feedback").textContent = words(c.settingsButton);
    $("feedback-title").textContent = words(c.feedbackTitle);
    $("feedback-line").textContent = words(c.feedbackLine);
    $("feedback-message-label").textContent = words(c.messageLabel);
    $("feedback-message").placeholder = words(c.messagePlaceholder);
    $("feedback-message").maxLength = CFG.feedback.maxLength;
    $("feedback-email-label").textContent = words(c.emailLabel);
    $("feedback-email").placeholder = words(c.emailPlaceholder);
    $("feedback-email").maxLength = CFG.feedback.emailMaxLength;
    $("feedback-submit").textContent = words(c.submit);
    $("feedback-cancel").textContent = words(c.cancel);
    $("feedback-thanks-title").textContent = words(c.thanksTitle);
    $("feedback-thanks-line").textContent = words(c.thanksLine);
    $("feedback-thanks-close").textContent = words(c.close);
    updateCount();
  }

  function openForm(back) {
    onClose = back || null;
    setError("");
    $("feedback-form-body").hidden = false;
    $("feedback-thanks").hidden = true;
    $("feedback-modal").hidden = false;
    var panel = $("feedback-modal").querySelector(".modal");
    if (panel) panel.scrollTop = 0;
    var box = $("feedback-message");
    try { box.focus({ preventScroll: true }); } catch (e) { box.focus(); }
    hooks.track("feedback_open", {});
  }

  function closeForm() {
    if (sending) return;
    $("feedback-modal").hidden = true;
    var back = onClose;
    onClose = null;
    if (back) back();
  }

  function updateCount() {
    var n = $("feedback-message").value.length;
    $("feedback-count").textContent = n + " / " + CFG.feedback.maxLength;
    $("feedback-count").classList.toggle("is-near", n > CFG.feedback.maxLength * 0.9);
  }

  function setError(text) {
    var e = $("feedback-error");
    e.textContent = text;
    e.hidden = !text;
  }

  function validEmail(s) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= CFG.feedback.emailMaxLength;
  }

  async function onSubmit(ev) {
    if (ev) ev.preventDefault();
    if (sending) return;
    var c = CFG.copy;
    var message = $("feedback-message").value.trim();
    var email = $("feedback-email").value.trim();
    if (!message) { setError(words(c.needMessage)); $("feedback-message").focus(); return; }
    if (message.length > CFG.feedback.maxLength) message = message.slice(0, CFG.feedback.maxLength);
    if (email && !validEmail(email)) { setError(words(c.badEmail)); $("feedback-email").focus(); return; }
    setError("");
    sending = true;
    var btn = $("feedback-submit");
    btn.disabled = true;
    $("feedback-cancel").disabled = true;
    btn.textContent = words(c.sending);
    try {
      await sendFeedback(message, email || null);
      hooks.track("feedback_sent", { with_email: !!email, length: message.length });
      $("feedback-message").value = "";
      $("feedback-email").value = "";
      updateCount();
      $("feedback-form-body").hidden = true;
      $("feedback-thanks").hidden = false;
      $("feedback-thanks-close").focus();
    } catch (e) {
      console.warn("Feedback: not sent:", e && e.message);
      hooks.track("feedback_failed", { reason: String((e && e.code) || "network").slice(0, 40) });
      setError(words(navigator.onLine === false ? c.offline : c.sendFailed));
    } finally {
      sending = false;
      btn.disabled = false;
      $("feedback-cancel").disabled = false;
      btn.textContent = words(c.submit);
    }
  }

  /* ───────── Firestore ───────── */

  function clip(s, n) { return String(s == null ? "" : s).slice(0, n); }

  function uaInfo() {
    var ua = navigator.userAgent || "";
    var os = "", model = "";
    var m;
    if ((m = ua.match(/(iPhone|iPad|iPod).*? OS (\d+[_\d]*)/))) { os = "iOS " + m[2].replace(/_/g, "."); model = m[1]; }
    else if ((m = ua.match(/Android (\d+(?:\.\d+)*)/))) { os = "Android " + m[1]; var d = ua.match(/Android [^;]*; ([^;)]+?)(?: Build|\))/); model = d ? d[1] : "Android"; }
    else if ((m = ua.match(/Mac OS X (\d+[_\d]*)/))) { os = "macOS " + m[1].replace(/_/g, "."); model = "Mac"; }
    else if ((m = ua.match(/Windows NT (\d+\.\d+)/))) { os = "Windows NT " + m[1]; model = "PC"; }
    else if (/CrOS/.test(ua)) { os = "ChromeOS"; model = "Chromebook"; }
    else if (/Linux/.test(ua)) { os = "Linux"; model = "PC"; }
    var b = ua.match(/(Edg|OPR|Firefox|CriOS|FxiOS|Chrome|Version)\/(\d+)/);
    var browser = b ? ({ Edg: "Edge", OPR: "Opera", CriOS: "Chrome", FxiOS: "Firefox", Version: "Safari" }[b[1]] || b[1]) + " " + b[2] : "browser";
    return { osVersion: os, deviceModel: (model ? model + " · " : "") + browser };
  }

  async function deviceInfo() {
    var out = {
      platform: platform(),
      appVersion: "web",
      locale: (navigator.languages && navigator.languages[0]) || navigator.language || "",
    };
    var ua = uaInfo();
    out.osVersion = ua.osVersion;
    out.deviceModel = ua.deviceModel;
    if (out.platform !== "web") {
      var Device = plugin("Device"), App = plugin("App");
      try {
        var d = await Device.getInfo();
        if (d.osVersion) out.osVersion = (d.operatingSystem === "ios" ? "iOS " : d.operatingSystem === "android" ? "Android " : "") + d.osVersion;
        if (d.model) out.deviceModel = (d.manufacturer && out.platform === "android" ? d.manufacturer + " " : "") + d.model;
      } catch (e) {}
      try { var t = await Device.getLanguageTag(); if (t && t.value) out.locale = t.value; } catch (e) {}
      try {
        var a = await App.getInfo();
        if (a && a.version) out.appVersion = a.version + (a.build ? " (" + a.build + ")" : "");
      } catch (e) { out.appVersion = "unknown"; }
    }
    return {
      platform: clip(out.platform, 16),
      appVersion: clip(out.appVersion, 32),
      osVersion: clip(out.osVersion, 64),
      deviceModel: clip(out.deviceModel, 128),
      locale: clip(out.locale, 35),
    };
  }

  function autoId() {
    var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    var out = "";
    var bytes = new Uint8Array(20);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    for (var i = 0; i < 20; i++) out += chars[bytes[i] % chars.length];
    return out;
  }

  function apiKey() {
    var k = CFG.firebase.apiKeys || {};
    return k[platform()] || k.web || "";
  }

  /* The Firestore document, as the REST API wants it, plus the request. */
  function buildRequest(message, email, info, ctx) {
    var fb = CFG.firebase;
    var root = "projects/" + fb.projectId + "/databases/(default)/documents";
    var s = function (v) { return { stringValue: String(v) }; };
    var level = Math.max(0, Math.min(100000, Math.floor((ctx && ctx.levelReached) || 0)));
    return {
      url: (fb.baseUrl || "https://firestore.googleapis.com") + "/v1/" + root + ":commit?key=" + encodeURIComponent(apiKey()),
      body: {
        writes: [{
          update: {
            name: root + "/" + fb.collection + "/" + autoId(),
            fields: {
              message: s(message),
              email: email == null ? { nullValue: null } : s(email),
              gameId: s(CFG.gameId),
              appVersion: s(info.appVersion),
              platform: s(info.platform),
              osVersion: s(info.osVersion),
              deviceModel: s(info.deviceModel),
              locale: s(info.locale),
              levelReached: { integerValue: String(level) },
            },
          },
          /* A create, never an overwrite, so the rules' create clause is the
             one that applies. */
          currentDocument: { exists: false },
          updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
        }],
      },
    };
  }

  async function sendFeedback(message, email) {
    var info = await deviceInfo();
    var req = buildRequest(message, email, info, hooks.context());
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, CFG.firebase.timeoutMs) : null;
    try {
      var res = await fetch(req.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body),
        signal: ctl ? ctl.signal : undefined,
      });
      if (!res.ok) {
        var detail = "";
        try { var j = await res.json(); detail = j && j.error && (j.error.status || j.error.message); } catch (e) {}
        var err = new Error("Firestore " + res.status + " " + (detail || ""));
        err.code = "http_" + res.status;
        throw err;
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /* ───────── wiring ───────── */

  function init(options) {
    options = options || {};
    if (options.context) hooks.context = options.context;
    if (options.track) hooks.track = options.track;
    fillCopy();
    $("feedback-form").addEventListener("submit", onSubmit);
    $("feedback-cancel").addEventListener("click", function () {
      hooks.track("feedback_cancelled", {});
      closeForm();
    });
    $("feedback-thanks-close").addEventListener("click", closeForm);
    $("feedback-message").addEventListener("input", function () { updateCount(); if (this.value.trim()) setError(""); });
    /* An error is about what was typed; typing again retires it. */
    $("feedback-email").addEventListener("input", function () { setError(""); });
  }

  window.Review = {
    noteWin: noteWin,
    /* Debug, from Safari Web Inspector or chrome://inspect on a debug build:
         Review.debugShow()   request the pop-up now
         Review.state()       why it would or would not ask after a win
         Review.debugReset()  forget the last request */
    debugShow: function () { return request("debug"); },
    debugReset: function () { mem = { lastAt: 0, requests: 0 }; write(); return mem; },
    state: function () {
      return { stored: JSON.parse(JSON.stringify(mem)), afterNextWin: blockedBy(hooks.context(), Date.now()) || "would ask", platform: platform() };
    },
    _blockedBy: blockedBy,
  };

  window.Feedback = {
    init: init,
    open: openForm,
    isOpen: function () { return !$("feedback-modal").hidden; },
    /* Escape: Cancel on the form, Close on the thank-you. */
    dismiss: closeForm,
    _buildRequest: buildRequest,
  };
})();
