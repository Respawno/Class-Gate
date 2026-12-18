# Class Gate — Slides Video Blocker

A Chrome extension for managed student Chromebooks that blocks video
insertion and playback inside **Google Slides**. It closes the loophole where
students reach YouTube through **Insert > Video** (search, by-URL, or Drive)
even when youtube.com is blocked at the network level.

Google Workspace for Education has no admin setting that disables this
feature — the video browser rides on Google's own domains, so a network-level
YouTube block can't remove it. Class Gate enforces the policy at the browser
level instead.

---

## How it blocks (4 layers)

| Layer | What it does | Where |
|---|---|---|
| 1 | Hides the **Insert > Video** menu item the moment the menu opens (in ~20 UI languages, so switching Google account language doesn't sneak past it) | `content.js` |
| 2 | If the **Insert video** dialog ever appears (keyboard, Help > Search the menus), it is closed automatically and a "blocked" notice appears | `content.js` |
| 3 | Kills embedded video players — YouTube/Drive iframes and `<video>` elements — on the slide canvas **and in Present mode**, so decks shared with videos in them are dead too | `content.js` |
| 4 | Network kill-switch: blocks YouTube-related requests (`youtube.com`, `ytimg.com`, `googlevideo.com`, …) **only when initiated from docs.google.com / drive.google.com pages**. Nothing else on the Chromebook is touched. | `rules.json` |

The layers are deliberately redundant. Google changes Slides' obfuscated DOM
regularly; if a UI selector ever stops matching, Layer 4 still makes videos
unplayable while you patch the selector.

## Files

```
manifest.json       MV3 manifest: content script on docs.google.com/presentation/*, DNR ruleset
content.js          Layers 1–3 (menu, dialog, players) — tweakable messages are at the top
block.css           Styling for hidden elements, toast, and fallback overlay
rules.json          Layer 4 network rules
icons/              16/48/128 px icons
tools/make_icons.py Regenerates the icons (stdlib-only): python3 tools/make_icons.py
```

---

## Installing from the Chrome Web Store

Class Gate is published as an **unlisted** store item: it never shows up in
search results or category listings — it can only be installed through its
direct listing URL. You can grab the listing URL and the **Item ID** (the long
string in the item's dashboard URL) from the
[Developer Dashboard](https://chrome.google.com/webstore/devconsole).

### Try it on one device first

1. Sign in to a test Google account on a Chromebook (or any Chrome browser).
2. Open the extension's store listing URL and click **Add to Chrome**.
3. Open a Google Slides deck and run through the checklist below.

Manual installs are fine for evaluation, but a student can remove a
manually-installed extension — use the force-install below for real
deployment.

### Deploy to all students (force-install)

1. [admin.google.com](https://admin.google.com) → **Devices → Chrome → Apps & extensions → Users & browsers**.
2. Select your **Students** organizational unit (not the top-level org — you
   don't want teachers getting this).
3. **Additional → Add a Chrome app or extension by ID** → paste the Item ID.
4. Set the installation policy to **Force install** (and optionally *Force
   pinned* if you want the icon visible).
5. Save. Chromebooks pick it up on the next policy sync (minutes to a few hours).

Force-installed extensions cannot be uninstalled or disabled by the user on a
managed device. Pilot with a small OU or a few student accounts before rolling
out to every student OU.

### Test checklist

- [ ] **Insert menu**: open Insert → the **Video** item is gone.
- [ ] **Search the menus bypass**: press `Alt + /`, type "video" — the dialog
      flashes and closes itself with the blocked notice.
- [ ] **Dialog tabs**: even if you catch the dialog mid-close, you can't
      search YouTube, paste a URL, or pick a Drive video.
- [ ] **Existing YouTube video** (use a deck that already has one): the play
      button does nothing / the player vanishes with a "playback blocked" notice.
- [ ] **Present mode**: same deck, present it — the video will not play.
- [ ] **Drive video**: a deck with a video inserted from Drive — playback is
      blocked there too.
- [ ] **Language switch attempt**: change the account's display language
      (myaccount.google.com → Personal info → Language), reload Slides — the
      Video item is still hidden in the languages listed in `content.js`.
- [ ] **Everything else works**: text, shapes, images, comments, collaboration.

---

## Maintenance

### Testing local changes (developers)

`chrome://extensions` → turn on **Developer mode** → **Load unpacked** →
select this folder. Re-run the checklist after any edit.

### After a Google Slides UI update

Re-run the test checklist. If Layers 1–2 stopped working (item visible /
dialog survives), the fix is almost always a one-line selector or label tweak
in `content.js`. Until you patch it, videos still can't *play* (Layer 4) —
students would only see dead thumbnails.

### Shipping an update to the store

1. Bump `"version"` in `manifest.json`.
2. Package the runtime files (leave out docs and dev tooling):

   ```bash
   zip -r class-gate-vX.Y.Z.zip manifest.json content.js block.css rules.json icons/
   ```

3. In the Developer Dashboard, open the item and upload the zip as a new
   package. Force-installed extensions update automatically within a few
   hours.

## Known gaps & edge cases

- **Thumbnails may still appear** on old embedded videos (Google sometimes
  proxies thumbnail images through its own CDNs, which we can't block without
  breaking Slides). They're dead images — clicking play goes nowhere.
- **Google Forms / Classroom / Sites** are out of scope for v1. (If Forms ever
  matters: add `"https://docs.google.com/forms/*"` to the `matches` array in
  `manifest.json` — the same `content.js` logic works there unchanged.)
- **Audio** (`Insert > Audio`) is not blocked. Say the word if you want it.
- **Present-to-Meet** from inside Slides is a rare edge: participant tiles in
  that mode use `<video>` and would be blanked. If your students use that
  feature, exclude it in `content.js`.
- Layer 2 intentionally closes *any* dialog whose title mentions a video word —
  worst case is an obscure "Video options" panel also getting closed, which is
  in the spirit of the mission.

## Privacy

- No analytics, no browsing data, no accounts, no remote code.
- The content script only runs on `docs.google.com/presentation/*`.
- The DNR rules only block requests to YouTube domains initiated from
  `docs.google.com` / `drive.google.com` — students' other browsing is never
  touched by this extension.
- Everything happens on-device; the extension never sends data anywhere.

For the store listing, describe it as: *"Runs on Google Slides pages only, to
block video insertion/playback per school policy. Does not collect or transmit
any user data."*

## FAQ

**Why not just block youtube.com harder at the filter?**
The insert-video *search* runs through Google's own backend (docs.google.com),
and thumbnails/playback ride on several different domains — a network block
can't remove the feature itself without breaking Google Workspace. Feature-level
UI blocking is the only clean fix.

**Can students remove it?**
No. Force-installed extensions can't be uninstalled or disabled by the user on
a managed device.

**What about teachers who need videos in their lessons?**
Deploy only to student OUs. Teachers never see the extension, so their decks
work normally — students just can't *play* those videos on their own accounts
(that's the "block everything" behavior by design).

**Where do I change the messages students see?**
Top of `content.js`: `MENU_MSG` and `PLAY_MSG`.

## 12/18/26
I found that some students found a workaround this extension. They downloaded the google 
slides app from the google play webstore. I found that if you go into your google admin
and under Devices > Chrome > Apps & extensions. You can add google slides an app at block
it from installing. Also find the Allow/block setting and turn it to "Block all apps, admin
manages allowlist." 
