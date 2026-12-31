# How RAW photos are shown

## Decision

LibRaw, compiled to WebAssembly, only unpacks the sensor data. Everything after that runs on the graphics card, with WebGL 2 programs of our own:

1. **Load, once per photo:** subtract the black level, apply the white balance of the camera, and find the two missing colors of every pixel (demosaicing). Areas that are too bright for the sensor are repaired, so that they are white and not pink.
2. **View, when the window or zoom changes:** average the visible part to the size that is shown. At 100%, only the visible pixels are used.
3. **Develop, for every change:** the steps below. It is fast, because it only works on the pixels of the screen.

### The order of the steps

1. **White balance** and the camera matrix, together in one matrix, to linear ProPhoto RGB. This color space is large enough for everything a camera records.
2. **Exposure:** one stop doubles the light.
3. **Highlights and Shadows**, by the brightness of the area around a pixel. So a dark detail in a bright area keeps its contrast. The areas follow edges, which avoids halos.
4. **Glow**, which adds light from bright places around. See `docs/decisions/glow.md`.
5. **Whites**, then the look before any edits (`baseCurve`), **Blacks**, **Contrast**, the **parametric curve** and the **point curve**. They only depend on the brightness, so they are one table.
6. The **curves for red, green and blue**
7. **Vibrance and Saturation**
8. Conversion to sRGB

Light up to four times brighter than white is kept until step 5, so Exposure, Highlights and Whites can bring back details.

## Why

| Option                                   | Why, or why not                                                                                 |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `@colorhythm/libraw-wasm`                | **Chosen.** MIT, works without threads, and gives the sensor data and the color matrix directly |
| `libraw-wasm`                            | Needs threads, which need special headers that a page from a file does not have                 |
| Let LibRaw calculate the picture as well | Takes several seconds for 24 megapixels, and would have to be repeated for changed settings     |
| A native module                          | Has to be built for every system, and a damaged photo could then attack the main process        |

The package has a small team, so its version is fixed. Only `src/renderer/src/render/decode.worker.ts` uses it, so it can be replaced.

## Histogram and vectorscope

- They are made from a second, small picture of the whole photo with a longer side of 512 pixels. So they do not depend on the zoom, and follow a drag with a delay of at most about 60 ms.
- A color counts as clipped if its stored value is 0 or 255, which is also what the marks in the photo use. One color is enough, so strong colors that sRGB cannot show are marked too.
- The histogram has six parts to drag: Blacks, Shadows, Contrast, Exposure, Highlights and Whites. Adobe does not document where its own parts are, so the place of Contrast is our choice.
- The vectorscope uses the color differences of video (BT.709), where red is near the top. Turned, red is at 3 o'clock.

## The look

- The camera matrix comes from LibRaw, which has the one that Adobe publishes for each camera.
- Sensor data looks dark and flat. `baseCurve` in `src/shared/color/curves.ts` is close to the JPEG that the camera of the example makes.
- **It is not the look of Camera Raw.** Adobe's profiles and formulas are not public. The colors are close, but not the same.
- `never makes a brighter place darker` in `src/shared/color/develop.test.ts` checks that no combination of the sliders turns tones around.
- Temperature and Tint start at the light that the camera assumed. If only one is set, the other one is saved too, because Camera Raw could assume something else.
- Colors that an sRGB screen cannot show are cut off, so very strong blue or purple light loses some detail.

## The strengths of the sliders

They are fitted to Camera Raw 18.6. The example was opened in both programs, with one slider at a time at ±100 and ±50 (Exposure at ±2), and everything off that this app does not show. The table compares how much each slider changes the brightness, from 0 to 100, of the picture without settings. It is the largest difference between both programs in any range of ten steps of brightness.

| Slider     | Before, ±100 | Now, ±100 | Now, ±50 |
| ---------- | ------------ | --------- | -------- |
| Highlights | 8.2          | 2.8       | 0.9      |
| Shadows    | 4.8          | 2.3       | 1.2      |
| Whites     | 10.4         | 2.6       | 1.8      |
| Blacks     | 18.7         | 1.7       | 1.3      |
| Contrast   | 4.8          | 2.3       | 1.1      |

- Vibrance strengthens red and orange less, which protects skin, and its first half does less than its second one. Its strength is within about 0.2 of the factor in Camera Raw for most hues, but it strengthens cyan and strong blue less.
- Exposure and Saturation were close already and did not change.
- The sliders were compared, not the look without settings, which still differs.
- **All of this comes from one photo.** Camera Raw may adapt some sliders to the photo, so others can differ more.
- Photoshop can be controlled by a script: `CameraRAWOpenOptions` with `CameraRAWSettingsType.SELECTEDIMAGE` opens a photo with its sidecar.

## What was measured

With the example of 24 megapixels, on a laptop with an Intel Iris Xe:

- The sensor data, black level and matrix are the same as those from `rawpy`, which uses LibRaw too.
- A known picture, turned into sensor data and back, differs by 45.3 dB. LibRaw's own methods reach 45.4 dB (AHD), 45.1 dB (PPG) and 36.1 dB (bilinear).
- Compared with LibRaw's AHD method, the average color of the example differs by less than 0.2 of 255 levels.
- It takes 1.6 to 3 seconds from choosing a photo to the decoded picture.
- One step of a slider takes about 17 ms, including the graphics card, in a window of 1300 × 850. 13 ms of that is JavaScript.
- The graphics process uses about 1 GB. It does not grow when more photos are opened, because only one is kept.

## Consequences

- **LibRaw shows a file that is cut off without any error**, with a part of it empty. So `src/shared/photo/sensor.ts` checks first that all sensor data is in the file.
- Every photo gets a new worker, which is stopped afterwards. That gives back its memory, and stops the work when the user moves on.
- The worker is not covered by the Content Security Policy of the page. The main process blocks the network for the whole app instead.
- Only sensors with the usual pattern of red, green and blue (Bayer) are supported. Others, and photos that cannot be decoded, keep the preview of the camera.
- The graphics card can lose its data, for example after sleep. The app then shows the preview until the photo is opened again.
