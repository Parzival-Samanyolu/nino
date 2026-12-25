# Nino's logo

Nino is the app's mascot and logo: a modern young woman with loose dark hair, drawn as black shapes on white. The art is drawn in code, from paths, with no photo behind it.

| File | Use |
|---|---|
| `nino.svg` | Her whole picture, in layers (hair, face, brows, eyes, mouth) |
| `nino-icon.svg`, `icon-1024.png` | App icon: a white rounded square on Apple's 1024 grid (824px body). The PNG is copied to `apps/desktop/build/icon.png`, which electron-builder turns into .icns/.ico/.png |
| `social-preview.png` | The picture GitHub shows when the repo is shared |
| `draw_nino.py` | Draws the SVGs |
| `apps/desktop/src/renderer/src/lib/nino.ts` | The same drawing inside the app, with her moods and movement |

On dark backgrounds her black hair gets a thin white outline (`ninoOutline` in `nino.ts`).

Up to version 5 the app was called Xarı Bülbül and its logo was a photo of the orchid *Ophrys caucasica*; those files are in the git history.
