# Drone Show Photos ✨

Upload photos → each one turns into a glowing drone-show portrait.

Flow per photo: swarm flies in → glowing sphere → burst → dotted portrait + your name → dissolve → next photo.
Rockets and fireworks fly in from the left and right in the background, with a heading on top.

Everything runs in the browser (HTML canvas). Photos never leave the device. No backend, no env vars.

## Run locally

```bash
npm install
npm run dev
# open http://localhost:3000  (on a phone: use your computer's LAN IP)
```

## Put it on GitHub

```bash
git init
git add .
git commit -m "Drone show photos"
git branch -M main
# create an empty repo on github.com first, then:
git remote add origin https://github.com/<your-username>/<repo-name>.git
git push -u origin main
```

## Deploy on Vercel

1. Go to https://vercel.com/new and import the GitHub repo.
2. Framework is detected as **Next.js**. Leave the defaults and click **Deploy**.
3. Every `git push` to `main` redeploys automatically.

(Or with the CLI: `npm i -g vercel && vercel --prod`.)

## How to use

1. Add photos (front-facing, good light, face in the upper-middle works best).
2. Type the name that should appear under each photo (optional).
3. Edit the heading if you like (default: `hayee baby... ✨`).
4. Tap **Start show**. Use **Record** to save one full loop as a video for a reel
   (mp4 on iPhone/Safari, webm on Chrome). The recording captures the show only, not the buttons.

## Tweak the look (all in `lib/`)

| What | Where |
| --- | --- |
| Number of drones / detail | `GRID_COLS`, `MAX_PHOTO_POINTS` in `lib/points.ts` |
| Dot colour | `makeSprite(...)` calls in `lib/show.ts` |
| Phase timings | `DUR` in `lib/show.ts` (swarm, burst, form, hold, dissolve) |
| Fireworks frequency / types | `lib/fireworks.ts` |
| Sky and skyline | `lib/background.ts` |
| Heading font | Google Font link in `app/layout.tsx` + `buildHeading()` in `lib/show.ts` |

## Notes

- If the show lags on an older phone, lower `GRID_COLS` to `64` and `MAX_PHOTO_POINTS` to `4500`.
- HEIC photos only work where the browser can decode them (Safari). Elsewhere, use JPG/PNG.
- Fonts (Pacifico, Poppins) load from Google Fonts. Offline, it falls back to system fonts.
