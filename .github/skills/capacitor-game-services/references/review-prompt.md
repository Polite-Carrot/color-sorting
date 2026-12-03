# Review prompt and private feedback

Sources:

- [assets/js/feedback.js](../assets/js/feedback.js)
- the review section of [app-wiring.excerpt.js](../assets/js/app-wiring.excerpt.js)
- `#review-ask` and `#feedback` in [privacy-settings.excerpt.html](../assets/html/privacy-settings.excerpt.html)
- `.feedback__text` in [settings.excerpt.css](../assets/css/settings.excerpt.css)
- [assets/firebase/firestore.rules](../assets/firebase/firestore.rules)
- [assets/test/feedback.test.js](../assets/test/feedback.test.js)

First shipped in Football All-in-One (2026-11). Every Polite Carrot game gets it.

## The flow

After the player's **7th completed daily challenge** (a game with no daily counts finished levels), once per install:

1. **"Enjoying the game?"** with **Yes** and **Not really**.
2. **Yes:** the store's own review sheet (`InAppReview.requestReview()`): SKStoreReviewController on iOS, the Play In-App Review API on Android. The player rates without leaving the game.
3. **Not really:** "What could we do better?" with a text box. **Send** writes the message to the app's own Firestore (`feedback/{id}`). It never reaches the store page.

Rules for when it shows:

- **Native only:** the web build has no store sheet.
- **Never at launch, mid-level, or over another dialog.** It runs from the win-card button after `maybeOfferReminder()`, 600 ms after navigation, and skips if any `.overlay` is open.
- **Once per install:** `prefs.reviewAsked` is set the moment it opens. It's in prefs, not progress, so "Reset progress" doesn't ask again. Escape or Cancel counts as answered.
- **Off until configured:** if `Feedback.configured()` is false (`PROJECT` empty), the question never appears. Saying "Not really" with nowhere to send it would be worse than not asking.

## Do not "fix" this into a star prompt

Product owners will ask for "stars first, 4+ to the App Store, lower to a feedback box". That is **review gating**, and both stores forbid it:

- **Apple, guideline 5.6.1:** apps must use the provided API (SKStoreReviewController); custom review prompts are disallowed. A common cause of rejection.
- **Google Play:** In-App Review guidelines forbid asking anything that predicts or filters the rating (for example "Would you rate us 5 stars?"), and incentivising or manipulating ratings breaks Play policy.

"Enjoying the game?" followed by the **store's own sheet** is the accepted compromise: the question decides which help is offered, not which rating gets through. Don't open the store page from Yes, and don't add stars.

## Pieces

| Piece | What it does |
|---|---|
| `@capacitor-community/in-app-review` **8.0.0** | Plugin `InAppReview`, one method `requestReview()`. No Info.plist keys or permissions. **AGP 9 fails to build it** ("`getDefaultProguardFile('proguard-android.txt')` is no longer supported"): `sync-dependencies.js` must rewrite its `android/build.gradle` to `proguard-android-optimize.txt` on every sync (Football All-in-One's `patchInAppReviewGradle()`); minify is off, so nothing else changes. |
| `js/feedback.js` (`window.Feedback`) | `send(text, {platform, played})` resolves true or false and never throws. `configured()`, `MAX` (1000). Firestore REST `:commit` with `currentDocument.exists: false` and a server timestamp `created`. |
| `firestore.rules` | `feedback/{id}`: create only, id `[a-z0-9]{20}`, fields exactly `message` (1–1000 chars), `platform` (`ios`/`android`/`web`), `played` (int), `created == request.time`. No read, update or delete from any client. |
| App wiring | `maybeAskReview()`, `requestStoreReview()`, `openFeedback()`, `sendFeedback()`, `bindReview()`, plus an Escape case in `onKey()`. |

Analytics events (through `track()`, so consent applies): `review_ask {played}`, `review_answer {enjoying}`, `feedback_sent`. The message text never goes to analytics.

## The feedback box

- Copy: title "What could we do better?", line "This goes straight to us, not to the app store.", a `<textarea maxlength="1000">` with the placeholder "Tell us what to change…".
- **Send** stays disabled until the text has something other than spaces, and reads "Sending…" while the request is in flight.
- **Success:** the box closes, the toast says "Thanks, that goes straight to us", and `feedback_sent` is tracked.
- **Failure:** the text stays in the box, Send is re-enabled, and the note says "That didn't send. Check your connection and try again."
- **Cancel and Escape** close it and send nothing.

## How `Feedback.send()` writes

Firestore's REST API, with no Firebase JS SDK and no API key. The published rules are the only gate:

```
POST https://firestore.googleapis.com/v1/projects/<PROJECT>/databases/(default)/documents:commit
{ writes: [{
    update: { name: ".../documents/feedback/<20-char [a-z0-9] id>",
              fields: { message:{stringValue}, platform:{stringValue}, played:{integerValue} } },
    updateTransforms: [{ fieldPath: "created", setToServerValue: "REQUEST_TIME" }],
    currentDocument: { exists: false }
}] }
```

- `currentDocument.exists: false` makes it a **create**, the only operation the rules allow.
- `created` is the **server's** clock, so the rules can require `created == request.time`.
- The ID comes from `crypto.getRandomValues`: nothing ties a message to a player or device.
- The text is trimmed and cut to 1000 characters, and an empty message sends nothing. Any platform other than `ios` or `android` is stored as `web`. The request is abandoned after 8 seconds.
- **Adding a field later:** add it to the rules' `hasOnly([...])` and publish **before** releasing the build that sends it. Otherwise every message from that build is rejected (403) and players see "That didn't send". Football All-in-One's own rules also accept the old field `dailies` from builds before 1.1 for this reason; a new game needs only `played`.

## Per-app setup

1. `npm install --save-exact @capacitor-community/in-app-review@8.0.0`, then `npx cap sync`. `cap ls` should list it on both platforms.
2. Copy `feedback.js` and set `PROJECT` to the app's Firebase project ID: the `project_id` in `google-services.json`, the same project as Analytics.
3. In the Firebase console, open **Firestore Database**. Create it if the project has none: production mode, a nearby region. Then **Rules**: paste [firestore.rules](../assets/firebase/firestore.rules) and **Publish**. If the project already has rules, add only the `feedback` block above the final deny-all. Or from the repo, with [firebase.json](../assets/firebase/firebase.json) at the root: `npx firebase-tools deploy --only firestore:rules --project <PROJECT>`.
4. Port the HTML, CSS and wiring; add `reviewAsked` to prefs and `loadPrefs()`; call `bindReview()` in `init()` and `maybeAskReview()` from the win-card button.
5. Adjust `reviewProgress()` to the game's own count of finished dailies, and the line "Seven daily challenges down." if the game calls them something else.
6. Copy [feedback.test.js](../assets/test/feedback.test.js) into `test/` and run `npm test`. It checks the payload matches the rules: create-only, the exact field set, the 1000-character cut, and that a failure resolves false.

## Reading feedback

Firebase console → Firestore Database → `feedback`. Each document has `message`, `platform`, `played` and `created`. No player ID or device data is stored, so there's no way to reply.

## Testing

- **iOS Simulator and debug builds:** the sheet shows every time, and Submit does nothing.
- **TestFlight: the sheet never appears.** That's Apple's behaviour, not a bug.
- **iOS App Store builds:** at most 3 times per 365 days per app, and never again for someone who has already reviewed that version or turned off in-app ratings.
- **Android:** only appears for builds **installed from Play** (internal testing track or internal app sharing). Sideloaded and debug builds call `requestReview()` and silently get nothing. Google sets the quota and doesn't publish it.
- **Feedback path:** answer "Not really", send a message, and check it appears in the console. With the rules unpublished, Send shows "That didn't send" (a 403), and the box stays open.
- **To see the question again:** clear app data (Android `adb shell pm clear <package>`), or delete and reinstall on iOS.

## Store privacy declarations

Feedback is free text the player chooses to send:

- **App Store, App Privacy:** add **User Content → Other User Content**, not linked to the user, not used for tracking.
- **Play Data safety:** add **App activity → Other user-generated content**, collected, optional, not shared.

Mention in the privacy policy that feedback typed into the game is stored by us in Google Firebase.
