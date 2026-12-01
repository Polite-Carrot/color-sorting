"use strict";
/* ═══════════════════════════════════════════════════════════════════════
 * "Do you like this game?" — every setting in one place.
 *
 * Copy, store IDs, Firebase details, timing and the debug switch for the
 * review prompt and the feedback form (js/review.js) all live here, and
 * nowhere else. Change a word or a number here; nothing else needs touching.
 *
 * Nothing secret is in this file. The Firebase values are the standard
 * public client config (the same ones inside GoogleService-Info.plist and
 * google-services.json, which ship inside every copy of the app). What
 * protects the data is firestore.rules, not these keys.
 * ═══════════════════════════════════════════════════════════════════════ */

window.REVIEW_CONFIG = {
  /* ── The game ─────────────────────────────────────────────────────── */
  gameName: "Color Match & Merge",
  /* Written into every feedback document, so one Firebase project can take
     feedback from several games and still tell them apart. */
  gameId: "color-match-merge",

  /* ── Store pages ──────────────────────────────────────────────────── */
  /* App Store ID of Color Match & Merge (checked against Apple's lookup
     API: com.politecarrot.colorjars). */
  iosAppId: "6805944228",
  /* Play Store package name (applicationId in android/app/build.gradle). */
  androidPackage: "com.politecarrot.colorjars",
  /* The website build: show the two store links after "Yes". Set to false
     to never show the prompt on the web at all. */
  showOnWeb: true,

  /* ── Firebase (Firestore REST API) ────────────────────────────────── */
  firebase: {
    projectId: "color-match-88b38",
    collection: "feedback",
    /* Public client API keys, one per platform, copied from
       GoogleService-Info.plist (iOS) and google-services.json (Android).
       The project has no Firebase Web app yet, so the website uses the iOS
       key; add a Web app in the Firebase console and put its apiKey here if
       you would rather the website had its own. */
    apiKeys: {
      ios: "AIzaSyCe-mvyjh2TtAQAvER8KGVThI3WCqNF9ZI",
      android: "AIzaSyBGGh2DF7mX02kZmMD3YK0iQjS1Miazl6U",
      web: "AIzaSyCe-mvyjh2TtAQAvER8KGVThI3WCqNF9ZI",
    },
    /* Give up on a slow network after this long and show the error. */
    timeoutMs: 15000,
  },

  /* ── When to ask ──────────────────────────────────────────────────── */
  trigger: {
    /* Puzzles finished, all modes together (Sort Colors, Merge Colors,
       Daily, Random). 5 = after the fifth puzzle. */
    minPuzzlesSolved: 5,
    /* Launches of the game before it may ask. 2 = never during the very
       first session, however quickly the puzzles above are done. */
    minLaunches: 2,
    /* Never within this many seconds of an interstitial ad finishing. */
    minSecondsAfterAd: 90,
  },

  /* ── How often ────────────────────────────────────────────────────── */
  frequency: {
    /* After "No" followed by Cancel on the feedback form, or a prompt that
       was closed without an answer: wait this long before asking again. */
    minDaysBetween: 30,
    /* After "Not now". */
    notNowDays: 7,
    /* After "Yes", or after feedback is sent, it never asks again. That is
       not a setting: asking somebody who already answered is never wanted. */
  },

  /* ── Feedback form ────────────────────────────────────────────────── */
  feedback: {
    maxLength: 1000,   /* firestore.rules enforces the same limit */
    emailMaxLength: 254,
  },

  /* ── Debug ────────────────────────────────────────────────────────── */
  debug: {
    /* Development only. true = show the prompt after the very next win,
       ignoring every rule above. Never ship with this true. */
    forceOnNextWin: false,
    /* ?reviewDebug=1 in the address bar opens the prompt at launch. Only on
       these hosts, so the live website ignores it. */
    urlParam: "reviewDebug",
    urlHosts: ["localhost", "127.0.0.1", "[::1]", ""],
  },

  /* ── Words ────────────────────────────────────────────────────────── */
  /* {game} is replaced with gameName above. */
  copy: {
    askTitle: "Do you like {game}?",
    askLine: "",
    yes: "Yes!",
    no: "Not really",
    notNow: "Not now",

    /* The website, after "Yes": both store links. */
    webStoresTitle: "Thank you!",
    webStoresLine: "A rating on your app store helps more people find the game.",
    appStoreLink: "Rate on the App Store",
    playStoreLink: "Rate on Google Play",
    close: "Close",

    feedbackTitle: "Help us make it better",
    feedbackLine: "What would make the game more fun? We read every message.",
    messageLabel: "Your feedback",
    messagePlaceholder: "Tell us what you think…",
    emailLabel: "Email (optional, only if you would like a reply)",
    emailPlaceholder: "you@example.com",
    submit: "Send",
    sending: "Sending…",
    cancel: "Cancel",

    needMessage: "Please write a few words first.",
    badEmail: "That email address does not look right. Fix it, or leave it empty.",
    sendFailed: "That did not send. Check your connection and try again; your message is still here.",
    offline: "You seem to be offline. Your message is still here; try again when you are connected.",

    thanksTitle: "Thanks!",
    thanksLine: "Your feedback has been sent. It really helps.",
  },
};
