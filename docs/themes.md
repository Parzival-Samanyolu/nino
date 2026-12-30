# Themes

A theme changes how Nino looks: colors, a strip beside the left edge, a pattern behind her, a scene on the start page, the send button and the ring around her. It never changes her face, the words or what the app does.

## Make one

Tell Nino in any chat: “Make me a theme like my city at night.” You can send a photo with it. She shows it live, and you change it by talking: “darker”, “less orange”, “no pattern”. **Keep** saves it under **Settings › Appearance › Your themes**, where you can rename, copy, share or delete it.

Making one costs nothing beyond the model you chat with.

## Share one

**Share as a file** saves a `.ninotheme` file. Open one with Nino, or drop it on her window, and she shows what it looks like and asks before she adds it.

## The file

A `.ninotheme` file is JSON with colors, pictures and a few choices. There is no place in it for code, a web address or a path: pictures are taken only as the bytes of a PNG, JPEG or WebP, colors only as `#rrggbb`, and every other field is dropped. A theme can't run anything or go online. Colors nobody could read are put right when it is opened, and a broken theme shows as Azerbaijan.

```json
{
  "format": "nino-theme",
  "version": 1,
  "name": "My city",
  "by": "Ada",
  "credit": "Drawn from a photo by …",
  "dark": {
    "colors": {
      "background": "#0a1420", "rail": "#071019", "panel": "#11202f", "raised": "#1a2f42",
      "line": "#22394e", "outline": "#6e8ba3", "text": "#edf5fa", "quiet": "#9db5c6",
      "accent": "#3fc3b8", "onAccent": "#04211e", "danger": "#ff8f86", "added": "#86d58a"
    },
    "stripe": ["#3fc3b8", "#e8b85a", "#1f5f9a"],
    "mark": "diamond",
    "border": { "image": "data:image/png;base64,…", "width": 32, "height": 48 },
    "pattern": { "image": "data:image/png;base64,…", "width": 64, "height": 64, "strength": 0.2 },
    "scene": { "image": "data:image/webp;base64,…" },
    "send": { "image": "data:image/png;base64,…", "icon": "#04211e" }
  }
}
```

`light` and `dark` are both possible in one file; then the theme follows the computer. The app's own themes are files like this in `apps/desktop/resources/themes`.

## Pictures

The scenes of four themes are drawn from photos on Wikimedia Commons. The drawings are shared under the same licenses as the photos, not under the app's MIT license.

| Theme | Photo | By | License |
|---|---|---|---|
| Yanar Dağ | [Yanar Dagh.JPG](https://commons.wikimedia.org/wiki/File:Yanar_Dagh.JPG) | Frokor | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| Old City | [Shamakhi gates of the Fortress of Baku.jpg](https://commons.wikimedia.org/wiki/File:Shamakhi_gates_of_the_Fortress_of_Baku.jpg) | Interfase | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| Sheki | [Palace of Shaki Khans (Şəki xan sarayı).jpg](https://commons.wikimedia.org/wiki/File:Palace_of_Shaki_Khans_(%C5%9E%C9%99ki_xan_saray%C4%B1).jpg) | Petar Milošević | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Göygöl | [Lake Goy-Gol and Kapaz mountain.jpg](https://commons.wikimedia.org/wiki/File:Lake_Goy-Gol_and_Kapaz_mountain.jpg) | GulyaH | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
