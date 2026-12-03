"use strict";
/* ═══════════════════════════════════════════════════════════════════════
 * Store review pop-up and the Settings feedback form: every setting in one
 * place. js/review.js reads this; nothing else needs touching to change a
 * rule, a word or an ID.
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

  /* ── Store review pop-up ──────────────────────────────────────────── */
  /* Apple's and Google's own rating pop-up (@capacitor-community/in-app-
     review). App only: the website never asks. */
  review: {
    /* Puzzles finished, all modes together (Sort Colors, Merge Colors,
       Daily, Random). 25 = the first request comes on the 25th win. */
    minPuzzlesSolved: 25,
    /* Never within this many seconds of an interstitial ad finishing. */
    minSecondsAfterAd: 90,
    /* Once a month at most: after a request, wait this many days. */
    minDaysBetween: 30,
    /* How long the win card is on screen before the pop-up is requested,
       so the stars are seen first. */
    delayMs: 1200,
  },

  /* ── Firebase (Firestore REST API), for the feedback form ─────────── */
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

  /* ── Feedback form (Settings → Send feedback) ─────────────────────── */
  feedback: {
    maxLength: 1000,   /* firestore.rules enforces the same limit */
    emailMaxLength: 254,
  },

  /* ── Debug ────────────────────────────────────────────────────────── */
  debug: {
    /* Development only. true = request the review pop-up after the very
       next win, ignoring the rules above. Never ship with this true. */
    forceOnNextWin: false,
  },

  /* ── Words ────────────────────────────────────────────────────────── */
  /* {game} is replaced with gameName above. */
  copy: {
    settingsRow: "Send feedback",
    settingsButton: "Write…",

    feedbackTitle: "Send us feedback",
    feedbackLine: "Ideas, bugs, a level that is too hard? We read every message.",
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
    close: "Close",
  },
};
