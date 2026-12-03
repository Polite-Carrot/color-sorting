const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

/* js/feedback.js against a fake fetch: the payload must match firestore.rules. */
function setup(respond) {
  const calls = [];
  const context = vm.createContext({
    console, Math, JSON, String, Promise, Uint8Array, AbortController, setTimeout, clearTimeout,
    crypto: { getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = i * 7; return a; } },
    fetch: async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return respond(); }
  });
  context.window = context;
  vm.runInContext(fs.readFileSync('js/feedback.js', 'utf8'), context);
  return { F: context.Feedback, calls };
}

test('feedback is written once, create-only, in the shape the rules allow', async () => {
  const { F, calls } = setup(() => ({ ok: true }));
  assert.equal(await F.send('  More Scottish questions please  ', { platform: 'ios', played: 7 }), true);
  assert.equal(calls.length, 1);
  const write = calls[0].body.writes[0];
  assert.match(write.update.name, /\/feedback\/[a-z0-9]{20}$/);
  assert.deepEqual(Object.keys(write.update.fields).sort(), ['message', 'platform', 'played']);
  assert.equal(write.update.fields.message.stringValue, 'More Scottish questions please');
  assert.equal(write.update.fields.platform.stringValue, 'ios');
  assert.equal(write.update.fields.played.integerValue, '7');
  assert.equal(write.updateTransforms[0].fieldPath, 'created');
  assert.equal(write.currentDocument.exists, false);
});

test('long messages are cut to the rules limit and odd platforms become web', async () => {
  const { F, calls } = setup(() => ({ ok: true }));
  await F.send('x'.repeat(1500), { platform: 'windows' });
  const fields = calls[0].body.writes[0].update.fields;
  assert.equal(fields.message.stringValue.length, 1000);
  assert.equal(fields.platform.stringValue, 'web');
});

test('empty text sends nothing, and a failure resolves false instead of throwing', async () => {
  const { F, calls } = setup(() => { throw new Error('offline'); });
  assert.equal(await F.send('   ', {}), false);
  assert.equal(calls.length, 0);
  assert.equal(await F.send('hello', {}), false);
});
