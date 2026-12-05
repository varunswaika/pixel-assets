# pixel-assets

Sunflowers, a small valley, chess pieces and friends, drawn pixel by pixel on one warm palette.

![Sunflowers, houses, a cat, a dev, a robot, chess pieces and icons](previews/hero.png)

## Try it

- **Browse and download:** the gallery at <https://varunswaika.github.io/pixel-assets/> shows one set at a time, up to 4x; animations hold still until you press Play. Click a sprite to get its PNG.
- **Files:** `sprites/<set>/<name>.png` at 1x. Scale by whole numbers with nearest-neighbour (`image-rendering: pixelated` in CSS).
- **Animations** are one strip, frames left to right. `sprites.json` gives each sprite's frame size, frame count, fps and palette colours. GIF previews are in `previews/<set>/`. A few never repeat exactly: `seam` counts the pixels that change where the strip wraps (50 at most), and `loop: false` marks the four that have no clean wrap.
- **Sheets:** `sprites/<set>/sheet.png`, with positions in `sheet.json`.
- **Palette:** `palette/` has it for GIMP and Aseprite (`.gpl`), Adobe (`.ase`), Lospec (`.hex`), CSS custom properties and JSON.
- **Fonts:** none here. For text that matches, use [Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans) or [crisptex](https://github.com/varunswaika/crisptex), both under the SIL Open Font License.

Sets: sunflowers, valley, chess, desk, cast, nature, ui, security, scenes and mathematicians.

## Build and test

The art is drawn in code in other projects. `scripts/export.ts` renders it from a pinned commit of each; `sprites.json` gives each sprite's project and commit. Node 24 or later, no dependencies.

```sh
make check    # palette colours only, sizes match the index, nothing stray (what CI runs)
make build    # rebuild sheets, previews and GIFs
make export   # render again from the sources (needs local clones)
```

Status: [STATUS.md](STATUS.md). The art is [CC BY 4.0](LICENSE); credit it as "Pixel art by Varun Agarwal, CC BY 4.0." The scripts are [MIT](LICENSE-MIT).
