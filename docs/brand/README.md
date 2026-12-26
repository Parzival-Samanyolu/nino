# Nino and Ali

Nino is the app's mascot and logo: a modern young woman with loose dark hair, drawn as black shapes on white. The art is drawn in code, from paths, with no photo behind it.

| File | Use |
|---|---|
| `nino.svg` | Her whole picture, in layers (hair, face, brows, eyes, mouth) |
| `nino-icon.svg`, `icon-1024.png` | App icon: a white rounded square on Apple's 1024 grid (824px body). The PNG is copied to `apps/desktop/build/icon.png`, which electron-builder turns into .icns/.ico/.png |
| `social-preview.png` | The picture GitHub shows when the repo is shared |
| `draw_nino.py` | Draws the SVGs |
| `apps/desktop/src/renderer/src/lib/nino.ts` | The same drawing inside the app, with her moods and movement |

## Ali

Ali does the jobs Nino hands off to subagents, so his face is on their cards and next to hers in the status line. He is drawn the same way, in a chokha, facing her. He is never the app's icon or logo.

| File | Use |
|---|---|
| `ali.svg` | His whole picture, in layers |
| `apps/desktop/src/renderer/src/lib/ali.ts` | The same drawing inside the app, on Nino's rig: the same moods, with a moustache that moves with his mouth |
| `apps/desktop/src/renderer/src/components/Helper.tsx` | His name and where he appears; change it there |

## On dark backgrounds

On dark backgrounds Nino's black hair gets a thin white outline (`ninoOutline` in `nino.ts`).

Before it became Nino the app was called Xarı Bülbül and its logo was a photo of the orchid *Ophrys caucasica*; those files are in the git history.
