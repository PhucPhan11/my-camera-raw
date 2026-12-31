# JPEG photos were turned twice

## What happened

In a folder, the thumbnails of JPEG photos that were taken upright were upside down or on their side. RAW photos were right. The same happened to the first exports of JPEG photos.

## Cause

The code decoded the JPEG with `createImageBitmap` and `imageOrientation: 'none'`, and then turned it. But browsers ignore that option now: Chromium 156 always turns a JPEG with an orientation in its EXIF data. The preview inside a RAW photo usually has no EXIF data of its own, so the tests, which only had RAW photos in folders, did not notice.

## Rule

Decode JPEG data only with `decodeStored` in `src/renderer/src/render/upright.ts`, and turn it with `drawUpright`. `decodeStored` hides the EXIF data from the browser. For an `img` element, the style `image-orientation: none` still works.

## Detection

- `tests/e2e/folder.test.ts` compares the thumbnail of a turned JPEG with what the browser shows
- `tests/e2e/watermark.test.ts` does the same for exported JPEG photos and all 8 orientations
- Search for `createImageBitmap` with JPEG data outside of `upright.ts`
