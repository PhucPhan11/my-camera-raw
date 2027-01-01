# Saving settings

**Decision:** change only the text of the edited properties in the `.xmp` file, check the result, and swap the file in one step.

## Why not write a new document

An XMP file can hold data that this app does not know, such as masks, history or data of other programs. Creating the file again from parsed data would lose or reorder some of it. `src/shared/xmp/scan.ts` finds where each property is in the text, and `src/shared/xmp/write.ts` replaces only those parts. Quotes, line ends and padding stay as they are.

## How a save works

1. Read the file. If it is not the version that was opened, stop and ask. The user can then add their changes to the new version.
2. Change the text.
3. Parse the old and the new text and compare them. If anything else is different, stop with `UnsafeChangeError`.
4. Copy the original to `<name>.xmp.bak`, unless that file exists. The first backup is the one from before this app.
5. Write a temporary file beside the original and flush it to the disk.
6. Check once more that no other program changed the original, then rename the temporary file over it.

## Details

- `xmp:MetadataDate` is updated if the file has it.
- Camera Raw ignores most settings without a process version. If a file has none, `Version`, `ProcessVersion` and `HasSettings` are added, with the values of `example/PP_06598.xmp`.
- A RAW photo without a sidecar gets a new one, with `photoshop:SidecarForExtension`.
- Files with a document type are refused. Real XMP files have none.
- JPEG photos keep their settings inside the photo, so they cannot be saved.

## Ratings and labels

- They are saved at once, without a Save button. They do not depend on the rest of the file, so they are added to whatever version is there, and nobody is asked.
- If that photo is open, saving its settings afterwards still notices changes by other programs.
- Labels are stored by name, as other programs do. After renaming a label in this app, photos keep the old name and are found under "other labels".
- Photos in JPEG files keep their ratings inside the photo, so they can be shown but not changed.

## Limits

- The check in step 6 and the rename are two steps. Another program could save in between, within a few milliseconds.
- The example file seems to have been written by a tool, so it does not show what Camera Raw itself writes. `tests/fixtures/camera-raw-18.6.xmp` does: Camera Raw 18.6 handed these settings to Photoshop, for a photo with a glow and two masks. Everything but its own settings was removed.

## Checked with Camera Raw

Camera Raw 18.6 opened two photos that this app had saved, one with an older sidecar and one without. Exposure, Highlights and one point of the curve were changed. Camera Raw used every value of both files. Only `Version` and `AlreadyApplied` were different in its result, and Camera Raw writes those itself.
