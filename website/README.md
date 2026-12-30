# Nino's website

One page, black and white but for the app's own themes, in English, Azerbaijani, Turkish and Russian: https://parzival-samanyolu.github.io/nino/

`.github/workflows/website.yml` builds it and puts it on GitHub Pages when this folder, the faces or the logos change on `main`. A new release needs nothing here: the page finds the newest version by itself.

- `src/`: the page. Words in `strings.js`, look in `style.css`, behaviour in `app.js`. `canvas.ts` paints the app's own Nino and Ali, light enough for a phone.
- `node build.mjs` makes `dist/index.html`, with the pictures of the themes beside it. It needs only esbuild (`ESBUILD_FROM` can point to a file beside its `node_modules`). `SITE_URL` adds the address, icon and share picture.
- `test/same-faces.mjs`: the painted faces match the app's drawing in 64 poses. `test/page.mjs`: newest version, drifting pictures, the app's themes, day and night. Both need Playwright.

The download buttons take the newest version, alphas too, from GitHub's list of releases once a release has its Mac, Windows and Linux file. The links in `app.js` are what you get when GitHub can't be reached.

## Places that are ready

- **Clips of the app**: put `tasks.mp4`, `brief.mp4` or `media.mp4` in `src/clips/` (also `tasks-phone.mp4` and so on for narrow screens, and a `.webp` of the same name as the first picture), in black and white, without sound. They show by themselves; `tasks` takes the place of the screenshot.
- **Pictures Nino made**: put them in `src/img/made/` under the samples' names (`tea.webp`, `mist.webp`, `carpet.webp`, `lighthouse.webp`, `pomegranate.webp`, `city.webp`, `plant.webp`). "Sample pictures" goes away once all seven are there.

## What is real and what isn't

- The chat window is rebuilt from the app's own code, sizes and words, so it can play and speak four languages. It is not a recording.
- The Tasks picture and the live preview are screenshots of 0.0.8-alpha, in English, with sample chats, a sample site and a stand-in for the model. The Tasks one is made black and white.
- The theme pictures in `src/img/themes/` are screenshots of 0.0.8-alpha, in English, for wide and narrow screens. In the one where a theme is made, a stand-in for the model answered, so the page calls it a sample chat.
- The media pictures are samples drawn in code, not made by Nino.
- The example mail, times and jobs are samples from the app's test data.
- The Azerbaijani, Turkish and Russian words still need a read by someone who speaks them.

Four of the themes hold scenes traced from photos on Wikimedia Commons (CC BY-SA); the page's last lines name them, and so does [docs/themes.md](../docs/themes.md#pictures).

Font: Alegreya Sans (SIL Open Font License, see `src/fonts/OFL.txt`), cut to the letters used. Model logos: LobeHub icons (MIT), from the app.
