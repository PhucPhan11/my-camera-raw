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

The page never learns a path or the place of a photo. It gets a random ID for the chosen folder, and sends pixels. The main process makes the file name.

## Watermarks

- The marks are drawn on canvases of their own, in the color space of the export. `blendMarks` then mixes them into each part of 256 rows, before the part becomes a JPEG or a TIFF. Drawing on the canvas of the JPEG is wrong: it is an sRGB canvas that holds the numbers of Display P3, because the profile is added later. A TIFF never has a canvas.
- Only the pixels under a mark change. Without a watermark, the files are the same as before this feature, byte for byte.
- Sizes and margins are parts of the shorter side of the picture. The preview is therefore the same calculation with a small picture.
- The rules are those of [dupimg](https://github.com/PhucPhan11/filter-duplicate-img). With five photos and the same settings, the marks of both programs are at the same pixel. The letters differ a little at their edges.
- Logos are copied to the data folder of the app. An ID from the page is looked up in a list, and never used as a path. Files are checked by their content, and limited to 20 MB and 8192 pixels, because a small file can contain a huge picture.

## File names

`src/shared/export/names.ts` makes a name from a pattern. The main process does this, because the page does not know the folder of a photo, and because a name could lead to another folder. Characters that Windows forbids become `_`, on all systems, so that the files can be copied to Windows.

`{n}` counts the photos that are exported, in the order of the list. A photo that fails keeps its number, so that the others have the number that the user expects.

## JPEG photos

**They are exported only with a watermark.** Without one, the result would be a worse copy of the photo, and look as if its settings were lost. The browser decodes them, converts their colors and changes their size. The rest is the same as for RAW photos. A TIFF of a JPEG photo has 16 bits, but only the detail of 8.

## Privacy

- **The location is left out by default**, and the choice to include it is off again every time the dialog opens.
- Metadata is copied by a list of allowed tags in `src/shared/export/metadata.ts`. Serial numbers and the notes of the camera maker are not on it, because the notes can contain anything, even a location.
- The location is copied from the photo only. A location in the `.xmp` file is never exported.

## Files that exist already

- The user chooses before the export: add a number (the default), skip or replace.
- **Photos of one export never replace each other.** A RAW and a JPEG photo with the same name both become the same JPEG file, and a pattern without `{name}` or `{n}` gives all photos the same name. `ExportFolder` remembers what it wrote. The next photo gets a number, also with "skip" and "replace". A name with a number never replaces a file, because the user did not see that name.
- **A photo of the open folder is never replaced**, whatever was chosen. This matters for cameras that write a RAW and a JPEG photo with the same name. The export then adds a number.
- Files are written with `replaceFile`, so a crash or a full disk leaves no half of a picture.

## What was measured

With the example of 24 megapixels, on a laptop with an Intel Iris Xe:

- A JPEG in full size takes about 4 seconds, and a TIFF about 7. Most of it is decoding, and writing 144 MB for the TIFF.
- A watermark takes no time that can be measured. A JPEG photo takes about 3 seconds as JPEG, and 4 as TIFF.
- `Float32Array.from` with a function is slow: with it, a JPEG photo took 30 seconds more as TIFF than with a loop.
- An export in the size of the preview differs from it by at most 0.5 of 255 levels, which is rounding.
- ExifTool finds the files valid. LittleCMS, which many programs use for colors, reads both profiles correctly.

## Consequences

- An export uses a second renderer, so it needs memory for two photos on the graphics card for a moment.
- Settings that the preview ignores are missing in the export too. The dialog lists them by name, from `src/shared/xmp/effects.ts`. Remove an effect there when the app learns it. A test fails otherwise.
- JPEG photos are skipped without a watermark, and lose their Camera Raw settings with one. The dialog says so.
- TIFF files are not compressed, so that every program can read them. They are large.
- There is no sharpening for the smaller size.
