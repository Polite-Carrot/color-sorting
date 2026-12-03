const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

/* js/review.js: when the store's review pop-up is requested (all the
   scheduling rules), and the
   Firestore request the feedback form sends. The form's dialog needs a page
   (tested in a browser); these do not. */
const DAY = 86400000;

function load({ stored, rawStored, platform = 'ios', native = true, now = Date.now(), lastAdAt = 0, config, plugin, calm = true } = {}) {
  const storage = new Map();
  if (rawStored !== undefined) storage.set('colourjars.review.v2', rawStored);
  else if (stored) storage.set('colourjars.review.v2', JSON.stringify(stored));
  let clock = now;
  const calls = [], events = [], timers = [];
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } }
  let adAt = lastAdAt;
  const context = vm.createContext({
    console: { warn() {} }, Date: FakeDate, JSON, Math, Promise, String, Number, RegExp, isFinite,
    /* Timers run when the test says so, not on the wall clock. */
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout: id => { if (id) timers[id - 1] = null; },
    setInterval: () => 0, clearInterval: () => {},
    Store: { read: k => (storage.has(k) ? storage.get(k) : null), write: (k, v) => { storage.set(k, v); return true; } },
    Capacitor: {
      isNativePlatform: () => native, getPlatform: () => platform,
      registerPlugin: name => ({ requestReview: async () => { calls.push(name); if (plugin && plugin.fail) throw new Error('x'); } }),
    },
    Ads: { lastAdAt: () => adAt },
    crypto: { getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = (i * 37) % 256; return a; } },
  });
  context.window = context;
  vm.runInContext(fs.readFileSync('js/review-config.js', 'utf8'), context);
  if (config) config(context.REVIEW_CONFIG);
  vm.runInContext(fs.readFileSync('js/review.js', 'utf8'), context);
  const state = { calm };
  context.Review.init({ isCalm: () => state.calm, track: (n, p) => events.push([n, p]) });
  const R = context.Review;
  return {
    R, F: context.Feedback, calls, events, state,
    tick: ms => { clock += ms; },
    setAd: t => { adAt = t; },
    now: () => clock,
    saved: () => JSON.parse(storage.get('colourjars.review.v2') || 'null'),
    /* Run whatever timers are due; then let the async request settle. */
    settle: async () => { const due = timers.splice(0); due.forEach(f => f && f()); await new Promise(r => setImmediate(r)); },
    /* Finish a game, leave the result screen for a calm one. */
    finishAndLeave: async (solved) => { R.noteGameFinished(solved); R.atCalm(); const due = timers.splice(0); due.forEach(f => f && f()); await new Promise(r => setImmediate(r)); },
  };
}
const SECOND_LAUNCH = { launches: 1 };

test('asks after the 15th game, not the 14th', async () => {
  const f = load({ stored: SECOND_LAUNCH });
  await f.finishAndLeave(14);
  assert.equal(f.calls.length, 0);
  await f.finishAndLeave(15);
  assert.deepEqual(f.calls, ['InAppReview']);
  assert.equal(JSON.stringify(f.events), '[["review_prompt",{"action":"requested"}]]');
  assert.equal(f.saved().requests, 1);
});

test('never on the first launch', async () => {
  const f = load();
  assert.equal(f.saved().launches, 1);
  await f.finishAndLeave(40);
  assert.equal(f.calls.length, 0);
  const g = load({ stored: { launches: 1 } });
  assert.equal(g.saved().launches, 2);
  await g.finishAndLeave(40);
  assert.equal(g.calls.length, 1, 'second launch is fine');
});

test('at most once every 30 days', async () => {
  const f = load({ stored: SECOND_LAUNCH });
  await f.finishAndLeave(15);
  await f.finishAndLeave(16);
  f.tick(29 * DAY); await f.finishAndLeave(50);
  assert.equal(f.calls.length, 1, 'not inside 30 days');
  f.tick(DAY + 1000); await f.finishAndLeave(51);
  assert.equal(f.calls.length, 2, 'again after 30 days');
});

test('never within 90 seconds of an interstitial', async () => {
  const f = load({ stored: SECOND_LAUNCH });
  f.setAd(f.now() - 60 * 1000);
  await f.finishAndLeave(20);
  assert.equal(f.calls.length, 0);
  f.setAd(f.now() - 91 * 1000);
  await f.finishAndLeave(21);
  assert.equal(f.calls.length, 1);
});

test('only on a calm screen, and never while app.js holds it', async () => {
  const f = load({ stored: SECOND_LAUNCH, calm: false });
  await f.finishAndLeave(20);
  assert.equal(f.calls.length, 0, 'not on the board or under a dialog');
  f.state.calm = true;
  f.R.hold(true); f.R.atCalm(); await f.settle();
  assert.equal(f.calls.length, 0, 'held while the ad and reminder are decided');
  f.R.hold(false); f.R.atCalm(); await f.settle();
  assert.equal(f.calls.length, 1, 'still pending once released');
});

test('another card, or starting a level, waits for the next finished game', async () => {
  const f = load({ stored: SECOND_LAUNCH });
  f.R.noteGameFinished(20); f.R.noteOtherCard(); f.R.atCalm(); await f.settle();
  assert.equal(f.calls.length, 0, 'reminder offer came first');
  f.R.noteGameFinished(21); f.R.noteLevelStart(); f.R.atCalm(); await f.settle();
  assert.equal(f.calls.length, 0, 'went straight into the next level');
  await f.finishAndLeave(22);
  assert.equal(f.calls.length, 1, 'next game, straight to a calm screen');
});

test('broken or missing storage never blocks it for good', async () => {
  for (const raw of ['not json', '[]', 'null', '{"launches":"two","lastAt":"yesterday"}', '{"launches":-5,"lastAt":-1}', '{"launches":3,"lastAt":1e20}']) {
    const f = load({ rawStored: raw });
    const s = f.saved();
    assert.equal(s.lastAt, 0, raw);
    assert.ok(s.launches >= 1, raw);
    await f.finishAndLeave(15);
    const g = load({ rawStored: JSON.stringify(f.saved()) });
    await g.finishAndLeave(15);
    assert.equal(f.calls.length + g.calls.length, 1, raw + ': asks on the next launch at the latest');
  }
  const throwing = load({ stored: SECOND_LAUNCH });
  throwing.R.debugReset();
});

test('a request that throws still counts', async () => {
  const f = load({ stored: SECOND_LAUNCH, plugin: { fail: true } });
  await f.finishAndLeave(15);
  await f.finishAndLeave(16);
  assert.equal(f.calls.length, 1);
});

test('never on the website', async () => {
  const f = load({ native: false, platform: 'web', stored: { launches: 9 } });
  await f.finishAndLeave(500);
  assert.equal(f.calls.length, 0);
});

test('every number is read from the one config block', async () => {
  const f = load({ stored: { launches: 3 }, config: c => { c.review.minGamesFinished = 5; c.review.minLaunches = 4; } });
  await f.finishAndLeave(5);
  assert.equal(f.calls.length, 1);
  const g = load({ stored: { launches: 2 }, config: c => { c.review.minLaunches = 4; } });
  await g.finishAndLeave(99);
  assert.equal(g.calls.length, 0);
});

test('debugForce asks at the first calm moment, once, whatever the rules say', async () => {
  const f = load({ stored: { lastAt: Date.now() - 1000, launches: 0 }, config: c => { c.review.debugForce = true; } });
  f.R.atCalm(); await f.settle();
  assert.equal(f.calls.length, 1, 'first launch, asked a second ago, no games: still asks');
  f.R.atCalm(); await f.settle();
  assert.equal(f.calls.length, 1, 'once');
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
