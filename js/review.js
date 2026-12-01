"use strict";
/* "Do you like this game?" with a feedback form for the people who don't.
 *
 *   Yes      → the store's write-a-review page (iOS App Store, Google Play;
 *              on the website, both links). Never asked again.
 *   No       → a feedback form: message (required), email (optional).
 *              Sent straight to Firestore. Sent = never asked again;
 *              Cancel = asked again after frequency.minDaysBetween.
 *   Not now  → asked again after frequency.notNowDays.
 *
 * Every word, number and ID is in js/review-config.js.
 *
 * When: app.js calls maybeShow() on the way out of a win card, before the
 * next level starts (never mid-level), only when no interstitial played on
 * that same tap, and this file also refuses within trigger.minSecondsAfterAd
 * of any ad. Never during the first launch (trigger.minLaunches).
 *
 * Firestore is written through its REST API with fetch(): one request, no
 * SDK, no bundler, the same code on iOS, Android and the website. The
 * document's createdAt is the server's clock (a REQUEST_TIME transform),
 * which firestore.rules checks. Device details come from @capacitor/device
 * and @capacitor/app in the apps, and from the browser on the website; any
 * that cannot be read are sent as "", never block the send.
 *
 * State is kept under colourjars.review.v1, apart from progress, so
 * "Reset progress" does not make it ask again. */

(function () {
  var CFG = window.REVIEW_CONFIG;
  if (!CFG) return;
  var KEY = "colourjars.review.v1";
  var DAY = 24 * 60 * 60 * 1000;

  var hooks = {
    context: function () { return { solved: 0, levelReached: 0 }; },
    track: function () {},
  };
  var flow = null;        /* { resolve } while any review dialog is up */
  var forcedOnce = false; /* debug.forceOnNextWin fires once per launch */

  /* ───────── stored state ───────── */

  function read() {
    var m = { launches: 0, nextAt: 0, done: false, outcome: "", shown: 0 };
    try {
      var raw = window.Store && window.Store.read(KEY);
      if (raw) {
        var v = JSON.parse(raw);
        if (typeof v.launches === "number") m.launches = v.launches;
        if (typeof v.nextAt === "number") m.nextAt = v.nextAt;
        if (v.done === true) m.done = true;
        if (typeof v.outcome === "string") m.outcome = v.outcome;
        if (typeof v.shown === "number") m.shown = v.shown;
      }
    } catch (e) {}
    return m;
  }
  function write() {
    try { window.Store.write(KEY, JSON.stringify(mem)); } catch (e) {}
  }
  var mem = read();
  mem.launches += 1;   /* this file runs once per launch */
  write();

  function record(outcome, waitDays) {
    mem.outcome = outcome;
    if (waitDays === null) mem.done = true;
    else mem.nextAt = Date.now() + waitDays * DAY;
    write();
  }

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

  function storeUrls() {
    return {
      ios: "https://apps.apple.com/app/id" + CFG.iosAppId + "?action=write-review",
      android: "market://details?id=" + CFG.androidPackage,
      androidWeb: "https://play.google.com/store/apps/details?id=" + CFG.androidPackage,
    };
  }

  /* ───────── when ───────── */

  function lastAdAt() {
    try { return (window.Ads && window.Ads.lastAdAt && window.Ads.lastAdAt()) || 0; }
    catch (e) { return 0; }
  }

  /* ctx: { solved, adJustShown }. Returns the reason it would not ask, or
   * "" when it would. Pure apart from the clock, so tests can read it. */
  function blockedBy(ctx, now) {
    ctx = ctx || {};
    if (platform() === "web" && !CFG.showOnWeb) return "web";
    if (CFG.debug && CFG.debug.forceOnNextWin && !forcedOnce) return "";
    if (mem.done) return "answered";
    if (now < mem.nextAt) return "waiting";
    if (mem.launches < CFG.trigger.minLaunches) return "first-launch";
    if ((ctx.solved || 0) < CFG.trigger.minPuzzlesSolved) return "too-early";
    if (ctx.adJustShown) return "ad";
    var ad = lastAdAt();
    if (ad && now - ad < CFG.trigger.minSecondsAfterAd * 1000) return "ad";
    return "";
  }

  /* Resolves once the player has answered and every review dialog is shut,
   * to true if it asked, false if it was not the moment. */
  function maybeShow(ctx) {
    if (flow) return Promise.resolve(false);
    if (blockedBy(ctx, Date.now())) return Promise.resolve(false);
    if (CFG.debug && CFG.debug.forceOnNextWin) forcedOnce = true;
    return open("win");
  }

  function open(source) {
    if (flow) return Promise.resolve(false);
    return new Promise(function (resolve) {
      flow = { resolve: resolve };
      /* Counted as asked the moment it appears: a game closed with the
         dialog up must not ask again on the next launch. "Not now" and
         "Yes" overwrite this a moment later. */
      mem.shown += 1;
      record("shown", CFG.frequency.minDaysBetween);
      hooks.track("review_prompt", { source: source, times: mem.shown });
      show("review-ask", "review-yes");
    });
  }

  function finish() {
    ["review-ask", "review-stores", "review-feedback"].forEach(function (id) { $(id).hidden = true; });
    var f = flow;
    flow = null;
    if (f) f.resolve(true);
  }

  /* ───────── dialogs ───────── */

  function $(id) { return document.getElementById(id); }

  function show(id, focusId) {
    ["review-ask", "review-stores", "review-feedback"].forEach(function (other) {
      $(other).hidden = other !== id;
    });
    var box = $(id);
    var panel = box.querySelector(".modal");
    if (panel) panel.scrollTop = 0;
    var target = $(focusId);
    if (target) {
      try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
    }
  }

  function words(s) { return String(s || "").replace(/\{game\}/g, CFG.gameName); }

  function fillCopy() {
    var c = CFG.copy;
    $("review-ask-title").textContent = words(c.askTitle);
    $("review-ask-line").textContent = words(c.askLine);
    $("review-ask-line").hidden = !c.askLine;
    $("review-yes").textContent = words(c.yes);
    $("review-no").textContent = words(c.no);
    $("review-later").textContent = words(c.notNow);

    $("review-stores-title").textContent = words(c.webStoresTitle);
    $("review-stores-line").textContent = words(c.webStoresLine);
    var u = storeUrls();
    $("review-store-ios").textContent = words(c.appStoreLink);
    $("review-store-ios").href = u.ios;
    $("review-store-android").textContent = words(c.playStoreLink);
    $("review-store-android").href = u.androidWeb;
    $("review-stores-close").textContent = words(c.close);

    $("review-feedback-title").textContent = words(c.feedbackTitle);
    $("review-feedback-line").textContent = words(c.feedbackLine);
    $("review-message-label").textContent = words(c.messageLabel);
    $("review-message").placeholder = words(c.messagePlaceholder);
    $("review-message").maxLength = CFG.feedback.maxLength;
    $("review-email-label").textContent = words(c.emailLabel);
    $("review-email").placeholder = words(c.emailPlaceholder);
    $("review-email").maxLength = CFG.feedback.emailMaxLength;
    $("review-submit").textContent = words(c.submit);
    $("review-cancel").textContent = words(c.cancel);
    $("review-thanks-title").textContent = words(c.thanksTitle);
    $("review-thanks-line").textContent = words(c.thanksLine);
    $("review-thanks-close").textContent = words(c.close);
    updateCount();
  }

  /* Yes: straight to the store's review page. Recorded first, because on a
     phone the store app takes over and this page may not get another turn. */
  function onYes() {
    record("yes", null);
    hooks.track("review_answer", { answer: "yes", platform: platform() });
    var u = storeUrls();
    var p = platform();
    if (p === "web") {
      show("review-stores", "review-store-ios");
      return;
    }
    finish();
    /* window.location rather than window.open: Capacitor hands navigations
       to other sites to the system (App Store app, Play Store app), and
       window.open is blocked by WKWebView once a promise has run. */
    if (p === "ios") {
      window.location.href = u.ios;
      return;
    }
    /* Android: the Play Store app. If nothing takes market:// (no Play
       Store on the device) the page is still in front after a moment, so
       open the web listing instead. */
    var left = false;
    function away() { if (document.visibilityState === "hidden") left = true; }
    document.addEventListener("visibilitychange", away);
    try { window.location.href = u.android; } catch (e) {}
    setTimeout(function () {
      document.removeEventListener("visibilitychange", away);
      if (!left && document.visibilityState === "visible") window.location.href = u.androidWeb;
    }, 1500);
  }

  function onNo() {
    hooks.track("review_answer", { answer: "no", platform: platform() });
    setError("");
    $("review-form-body").hidden = false;
    $("review-thanks").hidden = true;
    show("review-feedback", "review-message");
  }

  function onNotNow() {
    record("not-now", CFG.frequency.notNowDays);
    hooks.track("review_answer", { answer: "not_now", platform: platform() });
    finish();
  }

  /* ───────── feedback form ───────── */

  function updateCount() {
    var n = $("review-message").value.length;
    $("review-count").textContent = n + " / " + CFG.feedback.maxLength;
    $("review-count").classList.toggle("is-near", n > CFG.feedback.maxLength * 0.9);
  }

  function setError(text) {
    var e = $("review-error");
    e.textContent = text;
    e.hidden = !text;
  }

  function validEmail(s) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= CFG.feedback.emailMaxLength;
  }

  var sending = false;
  async function onSubmit(ev) {
    if (ev) ev.preventDefault();
    if (sending) return;
    var c = CFG.copy;
    var message = $("review-message").value.trim();
    var email = $("review-email").value.trim();
    if (!message) { setError(words(c.needMessage)); $("review-message").focus(); return; }
    if (message.length > CFG.feedback.maxLength) message = message.slice(0, CFG.feedback.maxLength);
    if (email && !validEmail(email)) { setError(words(c.badEmail)); $("review-email").focus(); return; }
    setError("");
    sending = true;
    var btn = $("review-submit");
    btn.disabled = true;
    $("review-cancel").disabled = true;
    btn.textContent = words(c.sending);
    try {
      await sendFeedback(message, email || null);
      record("feedback", null);
      hooks.track("feedback_sent", { with_email: !!email, length: message.length });
      $("review-message").value = "";
      $("review-email").value = "";
      updateCount();
      $("review-form-body").hidden = true;
      $("review-thanks").hidden = false;
      $("review-thanks-close").focus();
    } catch (e) {
      console.warn("Review: feedback not sent:", e && e.message);
      hooks.track("feedback_failed", { reason: String((e && e.code) || "network").slice(0, 40) });
      setError(words(navigator.onLine === false ? c.offline : c.sendFailed));
    } finally {
      sending = false;
      btn.disabled = false;
      $("review-cancel").disabled = false;
      btn.textContent = words(c.submit);
    }
  }

  function onCancel() {
    if (sending) return;
    /* Their words are kept in the box: if this was a slip, reopening the form
       (debugShow, or the next ask) still has them. "No" stands; the ask comes
       round again after minDaysBetween. */
    hooks.track("feedback_cancelled", {});
    finish();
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
    $("review-yes").addEventListener("click", onYes);
    $("review-no").addEventListener("click", onNo);
    $("review-later").addEventListener("click", onNotNow);
    $("review-stores-close").addEventListener("click", finish);
    ["review-store-ios", "review-store-android"].forEach(function (id) {
      $(id).addEventListener("click", function () {
        hooks.track("review_store_link", { store: id === "review-store-ios" ? "app_store" : "google_play" });
      });
    });
    $("review-form").addEventListener("submit", onSubmit);
    $("review-cancel").addEventListener("click", onCancel);
    $("review-thanks-close").addEventListener("click", finish);
    $("review-message").addEventListener("input", function () { updateCount(); if (this.value.trim()) setError(""); });
    /* An error is about what was typed; typing again retires it. */
    $("review-email").addEventListener("input", function () { setError(""); });

    if (debugUrl()) {
      /* After the first-run privacy dialog, if it is up, so the two do not
         stack. */
      var wait = function (tries) {
        var privacy = $("privacy");
        if ((privacy && !privacy.hidden) || document.getElementById("boot")) {
          if (tries < 200) setTimeout(function () { wait(tries + 1); }, 300);
          return;
        }
        open("debug");
      };
      wait(0);
    }
  }

  function debugUrl() {
    try {
      var d = CFG.debug || {};
      if (!d.urlParam) return false;
      if ((d.urlHosts || []).indexOf(window.location.hostname) < 0) return false;
      return new RegExp("[?&]" + d.urlParam + "=1(&|$)").test(window.location.search);
    } catch (e) { return false; }
  }

  /* Escape: Not now on the question, Cancel on the form, Close elsewhere. */
  function dismiss() {
    if (!flow) return false;
    if (!$("review-ask").hidden) onNotNow();
    else if (!$("review-feedback").hidden) { if ($("review-thanks").hidden) onCancel(); else finish(); }
    else finish();
    return true;
  }

  window.Review = {
    init: init,
    maybeShow: maybeShow,
    isOpen: function () { return !!flow; },
    dismiss: dismiss,
    /* Debug, from the browser console or Safari/Chrome Web Inspector on a
       debug build:  Review.debugShow()  Review.debugReset()  Review.state() */
    debugShow: function () { return open("debug"); },
    debugReset: function () { mem = { launches: CFG.trigger.minLaunches, nextAt: 0, done: false, outcome: "", shown: 0 }; write(); return mem; },
    state: function () {
      return { stored: JSON.parse(JSON.stringify(mem)), wouldAskNow: blockedBy(hooks.context(), Date.now()) || "yes", platform: platform() };
    },
    /* For tests. */
    _blockedBy: blockedBy,
    _buildRequest: buildRequest,
    _storeUrls: storeUrls,
  };
})();
