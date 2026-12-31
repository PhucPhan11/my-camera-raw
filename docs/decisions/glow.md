# Glow

**Decision:** light spreads from bright places before the tone curve, calculated from a small copy of the whole photo. The settings are saved in a namespace of our own, because Adobe has not published names for its Glow.

## The styles

| Style     | What it does                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------ |
| Diffusion | Every place gives a part of its light to its surroundings. Even areas stay as bright as before   |
| Bloom     | Bright places add light to their surroundings, and lose none                                     |
| Halation  | Like the red light in old film: adds color only where the surroundings are brighter than a place |

- **Range** decides which tones glow. At 0 only what is nearly white, at 100 almost everything. Diffusion always uses the upper half, because a haze lies over the whole picture.
- **Spread** is how far the light goes, from 0.4% to 6.4% of the longer side. Each step makes it larger by the same factor.
- **Warmth** goes from cool to warm, and for Halation from yellow to red. It does not change how bright a haze is.
- Choosing a style sets Amount to 50, and moving Amount first chooses Diffusion, so that something is always visible.

The names of the styles and sliders are those of Camera Raw. **How it looks is our own choice**, and was not compared with Camera Raw.

## How it is calculated

1. When a photo is loaded, a copy with a longer side of 512 pixels is made.
2. For each change, the copy gets the same light as the picture: white balance, Exposure, Highlights and Shadows. The tones outside of Range become black.
3. Its colors are blurred with three averages of squares, which together are close to a round, soft blur. The size can have a fraction, so the glow grows evenly.
4. The picture adds it before Whites and the tone curve. There it is still light, so bright places become white like they do in a camera, and not gray.

The copy always shows the whole photo. So the glow is the same at every zoom, after scrolling, and in every strip of an export. It is calculated again only if the light or the glow changes.

Light above four times white does not glow more, otherwise raising Exposure would drown the picture.

`src/shared/color/glow.ts` has the same calculation for tests. `tests/e2e/glow.test.ts` compares it with the screen and with exports.

## How it is saved

- The namespace is `NS.mcr` in `src/shared/xmp/names.ts`. It is in the files of users, so it must never change.
- Camera Raw and Lightroom ignore these settings, and this app does not show the glow of Camera Raw. The panel says so.
- Not checked: whether Adobe's programs keep these settings when they save the same file.
- Inside the app the names start with `mcr:`. Names in XML have no colon, so they are never mistaken for one of Adobe's, even if Adobe uses the same word.
- If a real file ever shows Adobe's names, the app should read and write those instead. See issue #8.

## Measurements

One step of Exposure with the example, window of 1500 × 950, until the graphics card is done. On the computer of the maintainer, 40 steps each:

|                      | Middle value | Slowest 5% |
| -------------------- | ------------ | ---------- |
| Without a glow       | 15 ms        | 21 ms      |
| Bloom, Spread at 50  | 17 ms        | 25 ms      |
| Bloom, Spread at 100 | 21 ms        | 25 ms      |
