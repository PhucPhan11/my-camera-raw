# How photos are exported

## Decision

The page calculates the picture with the same programs that draw the preview, in parts of 256 rows. The main process adds the metadata and the color profile, and writes the file. Small writers of our own make the TIFF files, the EXIF data and the ICC profiles, in `src/shared/export/`.

## Why

| Option                        | Why, or why not                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| Own writers                   | **Chosen.** About 400 lines, no dependency, and only tags on a list are ever copied                  |
| `sharp`                       | Good, but a native module of about 20 MB, and the picture is already calculated on the graphics card |
| Exporting in the main process | Would need the calculation a third time, without the graphics card                                   |
| JPEG encoder of our own       | The browser has a good one                                                                           |

The page never learns a path or the place of a photo. It gets a random ID for the chosen folder, and sends pixels. The main process makes the file name from the one of the photo.

## Privacy

- **The location is left out by default**, and the choice to include it is off again every time the dialog opens.
- Metadata is copied by a list of allowed tags in `src/shared/export/metadata.ts`. Serial numbers and the notes of the camera maker are not on it, because the notes can contain anything, even a location.
- The location is copied from the photo only. A location in the `.xmp` file is never exported.

## Files that exist already

- The user chooses before the export: add a number (the default), skip or replace.
- **A photo of the open folder is never replaced**, whatever was chosen. This matters for cameras that write a RAW and a JPEG photo with the same name. The export then adds a number.
- Files are written with `replaceFile`, so a crash or a full disk leaves no half of a picture.

## What was measured

With the example of 24 megapixels, on a laptop with an Intel Iris Xe:

- A JPEG in full size takes about 4 seconds, and a TIFF about 7. Most of it is decoding, and writing 144 MB for the TIFF.
- An export in the size of the preview differs from it by at most 0.5 of 255 levels, which is rounding.
- ExifTool finds the files valid. LittleCMS, which many programs use for colors, reads both profiles correctly.

## Consequences

- An export uses a second renderer, so it needs memory for two photos on the graphics card for a moment.
- Settings that the preview ignores are missing in the export too. The dialog lists them by name, from `src/shared/xmp/effects.ts`. Remove an effect there when the app learns it. A test fails otherwise.
- JPEG photos are skipped, because their settings cannot be applied.
- TIFF files are not compressed, so that every program can read them. They are large.
- There is no sharpening for the smaller size.
