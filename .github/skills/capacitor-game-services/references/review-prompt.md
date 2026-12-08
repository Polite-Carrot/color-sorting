# Review prompt and private feedback

Sources, snapshotted from Color Match & Merge:

- [assets/js/review-config.js](../assets/js/review-config.js): every rule, word and Firebase value.
- [assets/js/review.js](../assets/js/review.js): `window.Review` and `window.Feedback`.
- The review sections of [app-wiring.excerpt.js](../assets/js/app-wiring.excerpt.js).
- `#review-ask`, `#feedback-modal` and the Settings row in [privacy-settings.excerpt.html](../assets/html/privacy-settings.excerpt.html).
- The feedback-form styles in [settings.excerpt.css](../assets/css/settings.excerpt.css).
- [assets/firebase/firestore.rules](../assets/firebase/firestore.rules) and [firebase.json](../assets/firebase/firebase.json).
- [assets/test/review.test.js](../assets/test/review.test.js).

## The flow

After a finished game, once the player reaches a calm screen, the review prompt may run if all of these hold:

| Rule | Color Match value | Config |
|---|---|---|
| Games finished, all modes together | at least **15**; the 15th and any later game qualify | `review.minGamesFinished` |
| Launches | **1**: the first launch is allowed | `review.minLaunches` |
| Time since an interstitial **finished** | at least **15 seconds**, if one played this launch | `review.minSecondsAfterAd` |
| Time since the last request | at least **30 days** | `review.minDaysBetween` |
| Delay before the calm-screen recheck | **800 ms** | `review.calmDelayMs` |

A **calm screen** means home, the level list, the daily calendar or the random-puzzle screen, with no `.overlay` open, the boot splash gone, and the app visible. It never appears on the board, over the result card or any dialog, or on the website.

An ad or reminder offer shown while leaving the result card skips this opportunity; the next finished game can try again. Starting a level, including "Next level", also cancels it.

Platforms differ:

- **iOS:** our question, **"Enjoying the game?"**, appears first.
  - **Yes** calls Apple's `requestReview()` sheet.
  - **Not really** opens the private form titled **"What could we do better?"**.
- **Android:** goes straight to Google's in-app review card. Google forbids asking anything before it.

The request time is saved before the plugin call, under `colourjars.review.v2`, separately from progress. "Reset progress" therefore does not reset the 30-day limit. Escape on the iOS question counts as asked.

Neither store reports whether a sheet appeared or what the rating was. The game stores only `{launches, lastAt, requests}`.

## Do not turn it into review gating

Never add stars, ask for a predicted rating, or send only happy players to a store page. Yes calls the store's own review API and never opens the store listing. "Not really" goes only to private feedback.

Apple guideline 5.6.1 and Google Play's In-App Review rules restrict custom review prompts. Android has no question for this reason. The iOS question was copied from Football All-in-One at the owner's request; that does not guarantee App Review approval.

## Pieces

| Piece | What it does |
|---|---|
| `@capacitor-community/in-app-review` **8.0.0** | `InAppReview.requestReview()`. Needs no Info.plist key or permission. |
| `@capacitor/app` and `@capacitor/device` | App version, OS, model and locale for feedback. |
| `js/review-config.js` | `window.REVIEW_CONFIG`: game name and ID, rules, text, Firebase project, collection, public client keys and limits. Load it before `review.js`. |
| `js/review.js` | `Review` decides when to ask and calls the platform flow. `Feedback` runs the Settings and "Not really" form and writes Firestore through REST `fetch()`. |
| `Ads.lastAdAt()` in `ads.js` | Time the last interstitial actually played. Do not use the frequency-cap timestamp: it starts at launch. |
| `leaveWin()` in app wiring | Holds review while the win card closes, an ad may show, navigation runs and the reminder offer decides. |
| `isCalm()` and `levelReached()` | Game-specific screen check and feedback context. |
| `sync-dependencies.js` | On Android Gradle Plugin 9+, rewrites the review plugin's `proguard-android.txt` to `proguard-android-optimize.txt` on every sync. |

Analytics events go through `track()`, so analytics consent applies:

- `review_prompt {action: "requested"}`
- `review_ask {games}`
- `review_answer {enjoying: true | false | null}`
- `feedback_open {from}`
- `feedback_sent {with_email, length}`
- `feedback_failed {reason}`
- `feedback_cancelled`

Feedback message text is never sent to analytics.

## Feedback form

- **Entry points:** Settings → **Send feedback** → **Write…**, or iOS → **Not really**.
- **Copy:** Settings uses "Send us feedback". "Not really" uses "What could we do better?" and "This goes straight to us, not to the app store."
- **Fields:** a required message of up to 1000 characters, with a counter, and an optional email of up to 254 characters.
- **Validation:** an empty message shows "Please write a few words first." An invalid email shows an error and blocks sending.
- **Sending:** Send changes to "Sending…" and Cancel is disabled. A request times out after **15 seconds**.
- **Success:** shows a thank-you panel and clears the fields.
- **Failure:** keeps the text and shows an offline or retry message.
- **Closing:** Cancel or Escape closes the form. From Settings, closing returns to Settings.

## Firestore write

`Feedback` sends one REST `:commit` request with `currentDocument.exists: false`, so it can only create a document. The document ID is a random 20-character alphanumeric ID. `createdAt` comes from the server clock.

Fields: `message`, `email` (or null), `gameId`, `appVersion`, `platform`, `osVersion`, `deviceModel`, `locale`, `levelReached`, `createdAt`.

The rules allow only create, require exactly those fields, and reject client read, update or delete. They also enforce the message and field lengths and require `createdAt == request.time`. Read submissions in the Firebase console.

The API keys in `review-config.js` are public client keys from the platform Firebase files. Published rules, not secret keys, protect the collection.

Before adding a field, update the rules and publish them **before** shipping the build that sends it. Otherwise that build is rejected with 403.

## Per-app setup

1. Install the plugins and run sync:
   ```sh
   npm install --save-exact @capacitor-community/in-app-review@8.0.0
   npm install @capacitor/app@^8.1.2 @capacitor/device@^8.0.3
   npx cap sync
   ```
   `npx cap ls ios` and `npx cap ls android` must list `in-app-review`, `app` and `device`.
2. Copy `review-config.js`, `review.js`, the current `ads.js` (for `lastAdAt()`), `sync-dependencies.js` and `review.test.js`.
3. Edit `review-config.js`:
   - `gameName` and `gameId`.
   - `review`: 15 games, 1 launch, 30 days, 15 seconds after an ad, 800 ms calm delay and `debugForce: false`. Change these only if the game needs different rules.
   - `firebase.projectId`, `collection` and the platform `apiKeys`.
   - All player-facing text.
4. Rename `colourjars.review.v2` in `review.js` and the test for the new game.
5. Port the HTML, CSS and app wiring:
   - Load `review-config.js`, then `review.js`, after `ads.js` and before `app.js`.
   - Hook game finish, level start, screen change, the reminder offer, win-card buttons and Escape.
   - Adapt `CALM_SCREENS`, `statsNow().solved` and `levelReached()` to the game.
6. Create Firestore in the app's own Firebase project, in production mode. Merge or deploy [firestore.rules](../assets/firebase/firestore.rules), then verify that the rules are live:
   ```sh
   npx firebase-tools deploy --only firestore:rules --project <PROJECT>
   ```
   Deploying replaces every rule in that database, so merge any existing rules first.
7. Run `node --check js/review-config.js js/review.js js/ads.js js/app.js` and `npm test`.

## Testing

- **TestFlight:** the iOS question and feedback form work, but Apple disables the review sheet, so **Yes shows nothing**. That is expected.
- **iOS debug or Simulator:** use this to see the review sheet.
- **App Store:** Apple shows a review request at most 3 times in 365 days. It may show none.
- **Android:** the review card appears only for installs from Google Play, such as internal testing or internal app sharing. Sideloaded and debug builds get no card.
- **Feedback:** send a message from Settings and from "Not really", then check `feedback/{id}` in Firestore. Use a message with no email, then one with a valid email.
- **Forcing it:** set `debugForce: true` only in a temporary local build. It asks at the first calm moment of every launch. Revert it before release.
- **Debug console:** in Safari Web Inspector or `chrome://inspect`:
  - `Review.state()` explains the current decision.
  - `Review.debugShow()` asks now.
  - `Review.debugReset()` forgets the last request.
- **Clearing all state:** delete and reinstall, or clear app data.

## Store privacy declarations

Feedback can include free text, an optional email address, app version, OS, device model, locale and furthest level. Update the store forms and privacy policy accordingly.

- **App Store Privacy:** declare user content. If an email can be sent, also declare contact info. It is used for app functionality/support, is not used for tracking, and is not linked to identity unless the email makes it so.
- **Play Data safety:** declare user-generated content and the optional email. Collection is optional and data is not shared.
- **Privacy policy:** say that feedback is stored by the developer in Google Firebase.
