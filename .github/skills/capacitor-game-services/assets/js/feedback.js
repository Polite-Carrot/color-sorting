/* feedback.js — private player feedback, written to Cloud Firestore
 * (feedback/{id}) over its REST API. firestore.rules allows create only, so
 * nothing can be read back from the app: read it in the Firebase console. */
(function (g) {
  'use strict';

  /* This app's Firebase project; '' turns feedback off. */
  var PROJECT = 'football-all-in-one-8320a';
  var DOCS = 'projects/' + PROJECT + '/databases/(default)/documents';
  var MAX = 1000;
  var TIMEOUT = 8000;

  function newId() {
    var bytes = new Uint8Array(20);
    g.crypto.getRandomValues(bytes);
    var id = '';
    for (var i = 0; i < bytes.length; i++) id += 'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(bytes[i] % 36);
    return id;
  }

  /* Resolves true once the message is stored; never throws. */
  async function send(message, context) {
    var text = String(message || '').trim().slice(0, MAX);
    if (!text || !PROJECT) return false;
    var platform = context && /^(ios|android)$/.test(context.platform) ? context.platform : 'web';
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, TIMEOUT);
    try {
      var res = await fetch('https://firestore.googleapis.com/v1/' + DOCS + ':commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          writes: [{
            update: { name: DOCS + '/feedback/' + newId(), fields: {
              message: { stringValue: text },
              platform: { stringValue: platform },
              played: { integerValue: String(Math.max(0, Math.round((context && context.played) || 0))) }
            } },
            updateTransforms: [{ fieldPath: 'created', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: false }
          }]
        }),
        signal: ctrl.signal
      });
      return res.ok;
    } catch (e) {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  g.Feedback = { send: send, MAX: MAX, configured: function () { return !!PROJECT; } };
})(typeof window !== 'undefined' ? window : globalThis);
