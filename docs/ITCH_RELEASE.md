# Releasing to itch.io

The website (Vercel) deploys every merge to `main` automatically. itch.io only changes when someone uploads a new ZIP. This page covers building that ZIP, uploading it by hand, and keeping the two in step.

## 1. Build the ZIP

From an up-to-date `main`:

```bash
git checkout main && git pull
```

```bash
VITE_NET_URL=https://<your-relay>.workers.dev VITE_ONLINE=1 npm run build:itch
```

**Use the same values as the Vercel production project** (Vercel › dojang › Settings › Environment Variables):

| Variable | What it does | If unset |
|---|---|---|
| `VITE_NET_URL` | The multiplayer relay | Online is hidden. Same-device play still works. |
| `VITE_ONLINE` | `1` shows Online to everyone | Online is hidden unless enabled with `?online=1`, which itch.io players can't add. Set it if the website has it. |
| `VITE_INVITE_URL` | Where "Copy link" invites point (default: the website) | Not needed; the default is right for itch.io. |

**Output:**
- `release/itch/dojang-itch-<build id>.zip`: upload this.
- `release/itch/dojang-itch-<build id>.txt`: commit, build id, online settings, file count and SHA-256.

`dist-itch/` holds the unzipped files. `release/` and `dist-itch/` are git-ignored.

**What the script checks before zipping:**
- `index.html` is at the root.
- Every path is relative, with no `/assets/…` that would break under itch.io's `/html/<id>/` path.
- Every file `index.html` references exists.
- Fewer than 1,000 files.
- The build id is baked in.

It warns if the tree is dirty, if `HEAD` isn't `origin/main`, or if `VITE_NET_URL` is missing.

**Online across the website and itch.io:**
- The relay only pairs players with the same build id, which is the first 12 characters of the commit.
- Vercel and `build:itch` derive it the same way. Build the ZIP from the commit that production runs, and website and itch.io players can play each other.
- Players on an older itch.io upload get a "different version" error. That is the main reason to keep itch.io in step.

## 2. Upload (manual)

1. Open https://itch.io/dashboard and choose **DOJANG** › **Edit game**.
2. **Kind of project:** HTML.
3. **Uploads:**
   - Upload the new `dojang-itch-<build id>.zip`.
   - Tick **This file will be played in the browser**.
   - Delete the old HTML5 upload, or untick "played in the browser" on it. Only one upload can be the playable one.
4. **Embed options:**
   - **Viewport dimensions:** 1280 × 720.
   - **Fullscreen button:** on.
   - **Mobile friendly:** on, **Orientation:** Landscape.
   - **Automatically start on page load:** off ("Click to launch"). This gives the browser the user gesture that audio needs.
   - **SharedArrayBuffer support:** off. The game doesn't use it, and turning it on adds cross-origin isolation headers that can block other things.
5. **Save**, then **View page**.

**After uploading, check on the itch.io page (2 minutes):**
- Click to launch. The menu shows, and keys work once you click the game; an embedded game only receives the keyboard after a click.
- Start Sparring in a new arena (for example Courtyard). It loads, and sound plays.
- Enter the Open. The quarterfinal is in the Community Gym.
- Finish a match, then **Watch replay** › **Export video** › **Save**. A file downloads. If it doesn't, see §3.
- If Online is enabled: Play a friend › Online › Create room. A room code appears. Join it from the website with the same code; both play.

## 3. How the embed behaves (tested in an itch.io-style cross-site iframe)

`scripts/dev/itch-embed-check.mjs <unzipped dir> [--online]` serves the package under `/html/<id>/` on one origin and frames it from another, with itch.io's usual iframe permissions.

| Area | Result in the frame |
|---|---|
| Loading | All files load from relative paths. Nothing is requested outside the package path. |
| Saves (settings, progress, the Open) | `localStorage` works in the frame and survives reloads. Saves belong to itch.io's game domain, so they are separate from the website's. Browsers that restrict third-party storage (Safari) may clear them sooner. |
| New arenas, the Open's venues | Work. |
| Replay video export | Records and saves (download) in the frame. The download needs the frame not to be sandboxed without `allow-downloads`; in a strict sandbox the browser blocks it. Check it once after upload (§2). If itch.io ever blocks it, players can still export on the website. |
| Online | WebSocket to the relay and the direct WebRTC link both work from the frame; no desync. The relay has no origin restriction. |
| Invite link | Builds after `claude/itch-release` point "Copy link" at the website (`https://dojang.balogunoluwasogo.com/?room=CODE`). In the frame, the Clipboard API is blocked, so the button copies through a fallback. Builds before it copy nothing in the frame, and players share the room code shown on screen instead. |
| "Install / Add to Home Screen" hint | Hidden in the frame after `claude/itch-release`; installing would add the itch.io page, not the game. |
| Keyboard focus | The game receives keys after the player clicks it. That's normal for embeds; Chrome blocks focus moves in a frame before the first click. |
| Fullscreen | Use itch.io's fullscreen button. |
| Authentication | None needed: the game has no login, no cookies, and no third-party requests except the optional relay and public STUN servers. |

## 4. Keeping itch.io in step (recommended workflow)

**Smallest sustainable option:** release itch.io from the same commit, right after each production deploy.

1. Merge to `main`. Vercel deploys.
2. On the same machine you work from, run the one command in §1 with the production values. Keep them in a local, uncommitted `.env.itch`, then `set -a; . ./.env.itch; set +a; npm run build:itch`.
3. Upload the ZIP (§2). Write the build id in the itch.io devlog or upload name, so you can tell at a glance whether itch.io matches the website.

**When releases get frequent, automate the build and keep the upload manual or automatic, your choice.** A GitHub Actions workflow on `push` to `main` can run the same script:
- Store `VITE_NET_URL` and `VITE_ONLINE` as repository variables.
- Keep the ZIP as a build artifact, so it's ready to download after each deploy.

Adding itch.io's `butler` and a `BUTLER_API_KEY` secret would make it upload automatically (channel `html5`), on exactly the commit Vercel deployed. Nothing like this is set up yet; it is a suggestion:

```yaml
# .github/workflows/itch.yml (suggestion; not committed)
name: itch.io package
on:
  push: { branches: [main] }
  workflow_dispatch:
jobs:
  package:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm run build:itch
        env:
          VITE_NET_URL: ${{ vars.VITE_NET_URL }}
          VITE_ONLINE: ${{ vars.VITE_ONLINE }}
      - uses: actions/upload-artifact@v4
        with: { name: dojang-itch, path: release/itch/ }
      # Optional automatic upload:
      # - run: |
      #     curl -L -o butler.zip https://broth.itch.zone/butler/linux-amd64/LATEST/archive/default && unzip butler.zip && chmod +x butler
      #     ./butler push dist-itch balogunsogo/dojang:html5 --userversion "$(git rev-parse --short=12 HEAD)"
      #   env: { BUTLER_API_KEY: ${{ secrets.BUTLER_API_KEY }} }
```
