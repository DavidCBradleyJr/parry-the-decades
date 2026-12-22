# PARRY THE DECADES

Beat one boss through five decades of graphics: 1986, 1996, 2006, 2016 and 2026. Built with Vite, TypeScript and Three.js by Claude Opus 5.6. Character models made in Tripo.

    npm install
    npm run dev        # open the printed address in Chrome
    npm run build      # production build in dist/
    npm run preview    # serve that build

**Frame times on your GPU:** put the window at the size you film at and open `/?bench`. It runs the demo, then shows the average, p95 and worst frame of each morph, plus the GPU name. Benchmark `npm run build` + `npm run preview` rather than the dev server.

**The fight:** each year is its own fight. Parry a swing to open the Warden, then attack while the prompt is green. Three quick cuts chain into a combo. Hits on a closed guard only chip. Beating the Warden sends out the shockwave to the next year, and beating it in 2026 wins. If you fall, you retry the same year.

**GitHub Pages:** build with `SITE_URL=https://<user>.github.io/<repo>/ npm run build` so link previews work, then push `dist/` to the `gh-pages` branch.

| Key | Action |
| --- | --- |
| Space / right-click | Parry |
| Left-click / J / Enter | Attack |
| 1-5, [ ] | Jump to an era, previous / next era |
| E | Scrub bar: drag, or left / right arrows |
| V | 12-second demo |
| C | Cinematic camera |
| H M R F | HUD, mute, restart, fullscreen |

**On a phone:** tap the left half of the screen to parry and the right half to attack. The button on the right edge opens the demo, era, scrub, camera, HUD and mute controls. Phones start with lighter settings, and the loading screen times the heaviest morph to choose a resolution. To open a local copy from a phone on the same Wi-Fi, run `npm run dev -- --host`.

**Character models:** put `boss.glb` and `player.glb` in `public/models/`, plus `boss-low.glb` and `player-low.glb` for 1986 and 1996, then restart the dev server or rebuild. Any missing file falls back to the built-in character. A build packs these files into its scripts, so `dist/` works on hosts that don't serve `.glb`. Bones are named after the joints in `src/combat/rig.ts` (hips, spine, mid, chest, neck, head, uarmR ... footL) and the game poses them directly, so no animation clips are needed. Leave out weapons, capes and scarves, which the game adds. Material names pick the surface: armor, trim, horn, cloth or dark. A `boss.glb` with other bones plays its own clips named idle, sweep, slam, lunge, stagger and death.
