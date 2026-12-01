const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

/* js/review.js decides when to ask and builds the Firestore request. Its
   dialogs need a page (tested in a browser); its rules do not. */
const DAY = 86400000;

function load({ stored, platform = 'ios', native = true, now = Date.now(), lastAdAt = 0, config } = {}) {
  const storage = new Map(stored ? [['colourjars.review.v1', JSON.stringify(stored)]] : []);
  let clock = now;
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } }
  const context = vm.createContext({
    console: { warn() {} }, Date: FakeDate, JSON, Math, Promise, String, Number, RegExp,
    Store: { read: k => (storage.has(k) ? storage.get(k) : null), write: (k, v) => { storage.set(k, v); return true; } },
    Capacitor: { isNativePlatform: () => native, getPlatform: () => platform },
    Ads: { lastAdAt: () => lastAdAt },
    crypto: { getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = (i * 37) % 256; return a; } },
    location: { hostname: 'colormatch.politecarrot.com', search: '' },
  });
  context.window = context;
  vm.runInContext(fs.readFileSync('js/review-config.js', 'utf8'), context);
  if (config) config(context.REVIEW_CONFIG);
  vm.runInContext(fs.readFileSync('js/review.js', 'utf8'), context);
  return { R: context.Review, C: context.REVIEW_CONFIG, storage, tick: ms => { clock += ms; },
    saved: () => JSON.parse(storage.get('colourjars.review.v1')) };
}
const READY = { solved: 5 };

test('never during the first launch, even after five puzzles', () => {
  const f = load();
  assert.equal(f.saved().launches, 1);
  assert.equal(f.R._blockedBy(READY, Date.now()), 'first-launch');
});

test('second launch, fifth puzzle: asks; fourth puzzle: does not', () => {
  const f = load({ stored: { launches: 1 } });
  assert.equal(f.R._blockedBy({ solved: 4 }, Date.now()), 'too-early');
  assert.equal(f.R._blockedBy(READY, Date.now()), '');
});

test('never straight after an ad', () => {
  const now = Date.now();
  assert.equal(load({ stored: { launches: 1 } }).R._blockedBy({ solved: 9, adJustShown: true }, now), 'ad');
  assert.equal(load({ stored: { launches: 1 }, now, lastAdAt: now - 30 * 1000 }).R._blockedBy(READY, now), 'ad');
  assert.equal(load({ stored: { launches: 1 }, now, lastAdAt: now - 120 * 1000 }).R._blockedBy(READY, now), '');
});

test('after Yes or sent feedback it never asks again', () => {
  for (const outcome of ['yes', 'feedback']) {
    const f = load({ stored: { launches: 9, done: true, outcome } });
    assert.equal(f.R._blockedBy({ solved: 999 }, Date.now() + 5000 * DAY), 'answered');
  }
});

test('Not now waits 7 days; No and Cancel wait 30', () => {
  const now = Date.now();
  let f = load({ stored: { launches: 3, nextAt: now + 7 * DAY, outcome: 'not-now' }, now });
  assert.equal(f.R._blockedBy(READY, now + 6 * DAY), 'waiting');
  assert.equal(f.R._blockedBy(READY, now + 7 * DAY + 1), '');
  f = load({ stored: { launches: 3, nextAt: now + 30 * DAY, outcome: 'shown' }, now });
  assert.equal(f.R._blockedBy(READY, now + 29 * DAY), 'waiting');
  assert.equal(f.R._blockedBy(READY, now + 30 * DAY + 1), '');
});

test('every threshold is read from the config', () => {
  const f = load({ stored: { launches: 1 }, config: c => { c.trigger.minPuzzlesSolved = 12; } });
  assert.equal(f.R._blockedBy({ solved: 11 }, Date.now()), 'too-early');
  assert.equal(f.R._blockedBy({ solved: 12 }, Date.now()), '');
  const w = load({ native: false, platform: 'web', stored: { launches: 5 }, config: c => { c.showOnWeb = false; } });
  assert.equal(w.R._blockedBy(READY, Date.now()), 'web');
});

test('debug.forceOnNextWin ignores every rule', () => {
  const f = load({ stored: { launches: 0, done: true }, config: c => { c.debug.forceOnNextWin = true; } });
  assert.equal(f.R._blockedBy({ solved: 0 }, Date.now()), '');
});

test('store links use the configured IDs', () => {
  const u = load().R._storeUrls();
  assert.equal(u.ios, 'https://apps.apple.com/app/id6805944228?action=write-review');
  assert.equal(u.android, 'market://details?id=com.politecarrot.colorjars');
  assert.equal(u.androidWeb, 'https://play.google.com/store/apps/details?id=com.politecarrot.colorjars');
});

test('the Firestore request creates one feedback document with a server timestamp', () => {
  const r = load({ platform: 'android' }).R._buildRequest('Too hard after level 40', null,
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
  assert.equal(f.platform.stringValue, 'android');
  assert.equal(Object.keys(f).sort().join(), 'appVersion,deviceModel,email,gameId,levelReached,locale,message,osVersion,platform');
});
