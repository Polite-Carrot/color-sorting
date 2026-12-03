const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

/* js/review.js: when the store's review pop-up is requested, and the
   Firestore request the feedback form sends. The form's dialog needs a page
   (tested in a browser); these do not. */
const DAY = 86400000;

function load({ stored, platform = 'ios', native = true, now = Date.now(), lastAdAt = 0, config, plugin } = {}) {
  const storage = new Map(stored ? [['colourjars.review.v2', JSON.stringify(stored)]] : []);
  let clock = now;
  const calls = [];
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } }
  const context = vm.createContext({
    console: { warn() {} }, Date: FakeDate, JSON, Math, Promise, String, Number, RegExp,
    Store: { read: k => (storage.has(k) ? storage.get(k) : null), write: (k, v) => { storage.set(k, v); return true; } },
    Capacitor: {
      isNativePlatform: () => native, getPlatform: () => platform,
      registerPlugin: name => ({ requestReview: async () => { calls.push(name); if (plugin && plugin.fail) throw new Error('x'); } }),
    },
    Ads: { lastAdAt: () => lastAdAt },
    crypto: { getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = (i * 37) % 256; return a; } },
  });
  context.window = context;
  vm.runInContext(fs.readFileSync('js/review-config.js', 'utf8'), context);
  if (config) config(context.REVIEW_CONFIG);
  vm.runInContext(fs.readFileSync('js/review.js', 'utf8'), context);
  return { R: context.Review, F: context.Feedback, calls, tick: ms => { clock += ms; },
    saved: () => JSON.parse(storage.get('colourjars.review.v2') || 'null') };
}

test('first request on the 25th puzzle, not before', async () => {
  const f = load();
  assert.equal(await f.R.noteWin({ solved: 24 }), false);
  assert.equal(f.calls.length, 0);
  assert.equal(await f.R.noteWin({ solved: 25 }), true);
  assert.deepEqual(f.calls, ['InAppReview']);
  assert.equal(f.saved().requests, 1);
});

test('never within 90 seconds of an ad', () => {
  const now = Date.now();
  assert.equal(load({ now, lastAdAt: now - 30 * 1000 }).R._blockedBy({ solved: 30 }, now), 'ad');
  assert.equal(load({ now, lastAdAt: now - 89 * 1000 }).R._blockedBy({ solved: 30 }, now), 'ad');
  assert.equal(load({ now, lastAdAt: now - 91 * 1000 }).R._blockedBy({ solved: 30 }, now), '');
});

test('once a month at most', async () => {
  const f = load();
  assert.equal(await f.R.noteWin({ solved: 25 }), true);
  assert.equal(await f.R.noteWin({ solved: 26 }), false, 'next win');
  f.tick(29 * DAY);
  assert.equal(await f.R.noteWin({ solved: 60 }), false, '29 days on');
  f.tick(1 * DAY + 1000);
  assert.equal(await f.R.noteWin({ solved: 61 }), true, '30 days on');
  assert.equal(f.calls.length, 2);
});

test('a request that throws still counts, so it is not retried on the next win', async () => {
  const f = load({ plugin: { fail: true } });
  assert.equal(await f.R.noteWin({ solved: 25 }), false);
  assert.equal(await f.R.noteWin({ solved: 26 }), false);
  assert.equal(f.calls.length, 1);
});

test('never on the website', async () => {
  const f = load({ native: false, platform: 'web' });
  assert.equal(await f.R.noteWin({ solved: 500 }), false);
  assert.equal(f.calls.length, 0);
});

test('every rule is read from the config, and the debug switch overrides them once', async () => {
  const c = load({ config: c => { c.review.minPuzzlesSolved = 10; c.review.minDaysBetween = 7; } });
  assert.equal(c.R._blockedBy({ solved: 10 }, Date.now()), '');
  const d = load({ stored: { lastAt: Date.now(), requests: 1 }, config: c => { c.debug.forceOnNextWin = true; } });
  assert.equal(await d.R.noteWin({ solved: 0 }), true);
  assert.equal(await d.R.noteWin({ solved: 0 }), false, 'once per launch');
});

test('the feedback request creates one document with a server timestamp', () => {
  const r = load({ platform: 'android' }).F._buildRequest('Too hard after level 40', null,
    { platform: 'android', appVersion: '1.1.1 (18)', osVersion: 'Android 14', deviceModel: 'Google Pixel 8', locale: 'en-GB' },
    { levelReached: 41 });
  assert.match(r.url, /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/color-match-88b38\/databases\/\(default\)\/documents:commit\?key=AIzaSyBGG/);
  const w = r.body.writes[0];
  assert.match(w.update.name, /^projects\/color-match-88b38\/databases\/\(default\)\/documents\/feedback\/[A-Za-z0-9]{20}$/);
  assert.equal(JSON.stringify(w.currentDocument), '{"exists":false}');
  assert.equal(JSON.stringify(w.updateTransforms), '[{"fieldPath":"createdAt","setToServerValue":"REQUEST_TIME"}]');
  const f = w.update.fields;
  assert.equal(f.message.stringValue, 'Too hard after level 40');
  assert.equal(JSON.stringify(f.email), '{"nullValue":null}');
  assert.equal(f.gameId.stringValue, 'color-match-merge');
  assert.equal(f.levelReached.integerValue, '41');
  assert.equal(Object.keys(f).sort().join(), 'appVersion,deviceModel,email,gameId,levelReached,locale,message,osVersion,platform');
});
