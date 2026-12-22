# Instagram posts

Makes carousel posts (1080×1350) from the app's word data and card art, and publishes them.
It expects the app and cards repos next to this one (`../onigiri-sensei`,
`../onigiri-sensei-cards`); override with `ONIGIRI_APP_DIR` / `ONIGIRI_CARDS_DIR`.

This repo is public, so anything committed under `posts/` can be seen before it is posted.

## Make a post

```bash
npm run social                  # render every post in social/posts/
npm run social -- miru-forms    # just this one
npm run social -- new quiz kaban kutsu megane --name quiz-2 --color sky
npm run social -- new words suki kirai kowai --name likes --title "Say how\nyou feel"
```

Output lands in `social/out/<post>/`: `01.jpg…`, `caption.txt`, `alt.json` (image
descriptions), and `sheet.jpg` to check the whole post at a glance.

- **Templates:** `quiz` (question, answer, score), `words` (cover, 3–8 words, a recap
  to save) and `conjugation` (one word through 2–8 forms). For a new conjugation
  post, copy `posts/taberu-forms.json`; the English is written by hand there,
  because "ate" can't be derived from "to eat". An optional `"en"` replaces the
  word's own meaning (みる as "to watch" instead of "to see").
  `"recap": false` leaves out the "at a glance" slide, and `"badge"` replaces the
  kanji on the cover (みる instead of 見る).
- **Word entries** are ids from `words.json`, or `{ "id", "en", "wrong" }` to
  override the English or a quiz's three wrong answers.
- **Caption:** put a `"caption"` in the post's JSON to replace the drafted one.
  `caption.txt` is overwritten by every render.
- **Colors:** coral, sky, bubblegum, lime, gold, violet.
- The name in the footer is `BRAND` in `templates.mjs`.
- The render stops if text or art doesn't fit, and warns when a word isn't in a
  released deck yet.

## Publish it

```bash
npm run social:post -- miru-forms --dry-run   # check it, upload and publish nothing
npm run social:post -- miru-forms             # shows the caption and account, asks, publishes
```

`--yes` skips the question; `--again` allows a second time. `posted.json` records what
went up: commit it, it is what stops a post going up twice.

Instagram only takes images from a public address, so the slides sit on the card CDN
(`…/social/<post>-<random>/`) for the minute or so it takes, then get deleted.

## One-time setup

1. **Account:** in the Instagram app, switch the account to a professional one
   (Business or Creator). No Facebook Page needed.
2. **App:** at <https://developers.facebook.com>, create a Business-type app and add the
   Instagram product. No App Review: that is only for posting to other people's accounts.
3. **Token:** in the app's dashboard, open Instagram > API setup with Instagram business
   login, click **Generate token** next to the account, log in, and allow content
   publishing. If the account isn't accepted there, add it under App roles as an
   Instagram Tester and accept the invite in Instagram's settings.
   Put the token in `.env.local` at the root of this repo (gitignored):
   ```
   IG_ACCESS_TOKEN=...
   ```
4. **Cloudflare:** uses the cards repo's wrangler login (`npx wrangler login` there).
5. Try `npm run social:post -- <post> --dry-run`: it should name your account.

The token lasts 60 days and every publish renews it. After 60 days without posting,
repeat step 3.
