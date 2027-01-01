# Guide for AI coding tools

My Camera Raw is a desktop photo editor inspired by Adobe Camera Raw, built with Electron, TypeScript and React. Today it opens a photo (ARW or JPEG), a folder of photos or an `.xmp` sidecar, and shows the preview stored in the photo beside its Camera Raw settings, which can be changed and saved. It decodes RAW photos, and the basic settings, the tone curve and a glow change the picture. Other settings are only shown and saved. It exports the result as JPEG or TIFF, with a logo or a text on it if the user wants.

This file is the single source of instructions for AI tools. `CLAUDE.md` only imports it.

## Before you finish

1. Run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` and `npm run check:harness`. They are independent, so run them in parallel.
2. If the app's behavior or interface changed, run `npm run build`, then `npm run test:e2e`.
3. If the layout changed, look at a screenshot at a wide and a narrow window size. Tests have missed layout bugs before.
4. If the code no longer matches this file, `README.md` or `docs/failures/`, update them in the same pull request. `npm run check:harness` checks names and paths, but not whether an explanation is still true.

## Project layout

| Path             | Contents                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `src/main`       | Electron main process: windows, the file dialog and reading files                                                             |
| `src/preload`    | Exposes the typed `window.api` to the page. Built as CommonJS, as the sandbox needs                                           |
| `src/renderer`   | React interface. It has no access to Node or files                                                                            |
| `src/shared`     | Types, the photo reader, color math, the writers for exports, the XMP parser, the panel table and editing. Used by both sides |
| `tests/e2e`      | Playwright tests that drive the built app. Unit tests sit next to the code they cover                                         |
| `tests/support`  | Builds small photo files and a color chart for tests                                                                          |
| `tests/fixtures` | Test files. ExifTool wrote `newer-settings.xmp`, and Camera Raw 18.6 wrote `camera-raw-18.6.xmp`                              |
| `resources`      | The icon of the app. `icon.ico` and `icon.png` are made from the drawings                                                     |
| `scripts`        | The checks and graph commands described below                                                                                 |
| `.run`           | Run configurations for IntelliJ IDEA. They start the scripts of `package.json`                                                |

Opening a file goes: `App.tsx` → `window.api.openFile()` → `src/main/index.ts` (dialog) → `src/main/photos.ts`, which reads the photo with `src/shared/photo/read.ts` and the sidecar with `src/main/xmp-file.ts` → back to `App.tsx`. There, `PhotoView.tsx` asks for the preview by ID, and `src/shared/xmp/panels.ts` arranges the settings into panels.

A RAW photo is then decoded: `render/useRendering.ts` in the page gets the file with `getRaw`, `render/decode.worker.ts` unpacks the sensor data with LibRaw, and `render/renderer.ts` turns it into a picture on the graphics card with the programs in `render/shaders.ts`. `src/shared/color/look.ts` reads the settings for it. The glow is in `src/shared/color/glow.ts`, see `docs/decisions/glow.md`. `ScopePanel.tsx` shows the histogram and the vectorscope, with the counting in `src/shared/color/scope.ts`. Until then, or if it fails, the preview of the camera is shown. See `docs/decisions/rendering.md`.

`src/shared/photo/info.ts` reads the values of the "Photo Info" panel. RAW photos keep their settings in a sidecar with the same name. JPEG photos keep them inside the file.

Changes to settings live in `src/renderer/src/useEdits.ts`, which uses `src/shared/edit`: `edits.ts` keeps what differs from the file, `history.ts` does undo and redo, and `numbers.ts` writes numbers in Adobe's style. The settings of JPEG photos cannot be changed, because the app does not write photo files.

Saving goes: `App.tsx` → `window.api.saveSettings()` → `src/main/photos.ts` → `src/main/xmp-file.ts` → `src/shared/xmp/write.ts`, which changes the text, and `src/main/replace-file.ts`, which swaps the file. See `docs/decisions/saving.md`.

Exporting goes: `ExportDialog.tsx` → `useExport.ts` → `render/export-photo.ts`, which decodes and calculates the picture → `window.api.exportPhoto()` → `src/main/export.ts`, which adds the metadata, makes the file name and writes the file with the writers in `src/shared/export`. See `docs/decisions/export.md`.

The watermark of an export is a setting of this app: `useWatermark.ts` → `src/main/watermark.ts`, and `src/main/logos.ts` for the logos. `render/marks.ts` draws the marks, and `src/shared/export/watermark.ts` places them and mixes them into the picture. `WatermarkPreview.tsx` uses the same code. `src/shared/export/names.ts` makes file names from a pattern.

A folder is listed at once, and everything else about its photos is read later, a few at a time. `useLibrary.ts` keeps the order, selection and hidden photos with the functions in `src/shared/library`. `PhotoList.tsx` draws only the photos in view, and `thumbnail-cache.ts` makes their thumbnails. See `docs/decisions/folders.md`.

Changing several photos after one of them goes: `BatchDialog.tsx` → `useBatch.ts`, which reads the photos with `openPhoto`, works out every change with `src/shared/edit/copy.ts` or `match.ts`, and saves them one after the other with `saveSettings`. `BatchNotice.tsx` offers to undo all of it. See `docs/decisions/batch.md`.

Ratings and labels are `xmp:Rating` and `xmp:Label`. `src/main/photos.ts` saves them at once with `saveXmpFile`, on top of whatever is in the file. A label is only a name in the file. Its color is a setting of this app, see `src/main/labels.ts`. `src/shared/library/arrange.ts` filters and sorts.

### IPC calls

- `getAppInfo`: name and version of the app
- `openFile`: shows the file dialog, then opens the chosen photo or sidecar
- `openFolder`: shows the folder dialog, then lists the photos of the chosen folder
- `openPhoto`: opens a photo of the open folder, by its ID
- `getSummaries`: capture times, ratings and labels of photos of the open folder, by their IDs
- `ratePhotos`: saves a rating or a label for photos of the open folder, by their IDs
- `getLabels`: the names and colors of the labels, a setting of this app
- `setLabels`: changes them
- `getThumbnail`: a JPEG to make a thumbnail from, by the photo's ID
- `getPreview`: the JPEG to show for an open photo, by its ID
- `getRaw`: the whole file of an open RAW photo, to be decoded, by its ID
- `getWatermark`: the watermark for exports, a setting of this app
- `setWatermark`: changes it
- `getLogos`: the logos to choose from
- `getLogo`: the picture file of a logo, by its ID
- `addLogo`: shows the file dialog, and copies the chosen picture to the logos
- `removeLogo`: moves the copy of a logo to the recycle bin, by its ID
- `chooseExportFolder`: shows the folder dialog for an export
- `getExportName`: the file name that an exported photo gets, by its ID
- `exportPhoto`: writes an exported picture to that folder, with the metadata of a photo, by its ID
- `saveSettings`: writes changed settings to the open file or the photo's sidecar, by its ID

## Rules

- `src/shared` must not import Electron or Node modules, because the page uses it too. ESLint enforces this, except in tests.
- The page never sends a file path to the main process. The main process gets paths from its own dialog and gives the page random IDs, so the page cannot read arbitrary files.
- The Content Security Policy in `src/renderer/index.html` stays strict. `electron.vite.config.ts` relaxes it for the dev server only.
- The app never uses the network. `src/main/index.ts` blocks it, because the policy of the page does not cover workers.
- The colors are calculated twice: in `src/shared/color/develop.ts` and `glow.ts`, which tests can check, and in `src/renderer/src/render/shaders.ts` for the graphics card. Change both together. `tests/e2e/render.test.ts` compares them.
- Photo files are untrusted. Check every offset and size, and report damaged files with `InvalidPhotoError`. See `docs/decisions/photo-reading.md`.
- Never show, log or pass on the coordinates of a photo. The app only says that a photo has a location. The one exception is an export for which the user chose to include it. The main process then copies it, and the page never sees it.
- Never write to a photo file. Settings go to `.xmp` files, only through `saveXmpFile` in `src/main/xmp-file.ts`. Exports go to the folder that the user chose, only through `ExportFolder` in `src/main/export.ts`, which never replaces an open photo.
- Exported metadata is a list of allowed tags. Never copy a whole block of it.
- Draw on an exported picture only through `Marker` and `blendMarks`. The canvas of a JPEG export holds the numbers of another color space, and a TIFF export has no canvas.
- Two photos of one export can get the same name. A file that the export wrote itself is never replaced, and never a reason to skip a photo.
- Decode JPEG data only with `decodeStored` in `src/renderer/src/render/upright.ts`, because browsers turn it otherwise.
- Never make up names in Adobe's namespaces. Settings of this app itself go into `NS.mcr`, and their names inside the app start with `mcr:`. See `src/shared/xmp/names.ts`. That address must never change.
- Tests that save must work on copies in a temporary folder, never on `example/`. Tests that change labels start the app with their own `--user-data-dir`.
- XMP properties are matched by namespace URI, never by the `crs:` prefix.
- XMP values keep their original text in `raw`, so `+0.63` is shown as written.
- One action, such as a whole drag, is one step to undo. `useEdits.ts` counts actions, so components only call `set` and `reset`.
- A change of several photos shows every change before it writes anything. Its undo only touches photos that still have the values that it wrote.
- A missing setting is shown as "Not set", never as `0`.
- TypeScript stays at 6.0.x until typescript-eslint supports version 7.
- This repository is public. Do not commit paths from your computer, or RAW photos that contain GPS data.
- To change the icon, edit `resources/icon.svg` and `resources/icon-small.svg`, which is used up to 32 pixels. Then run `npm run icon`, which makes the other files.
- Import pictures into the page with `?no-inline`. Vite turns small ones into `data:` addresses otherwise, which the Content Security Policy blocks.
- Do not edit `out/` or `graphify-out/`. Both are generated.

## How to

**Show another Camera Raw setting:** add it to `PANELS` in `src/shared/xmp/panels.ts`. The parser already reads every setting, and unlisted ones appear under "Other". If it changes the picture, add it to `PREVIEWED` there too, otherwise it is marked. Give it a `range` to make it a slider, mark it `optional` to hide it when missing, give it `onlyWith` to hide it when another setting makes it useless, or `readOnly` if the app cannot set it correctly. If Camera Raw can switch it on, add it to `src/shared/xmp/effects.ts`. Take names from a real file or from [ExifTool's list](https://exiftool.org/TagNames/XMP.html#crs), never from a guess. `src/shared/xmp/describe.ts` makes nested data such as masks readable.

**Let a setting change the picture:** read it in `lookOf`, use it in `prepareDevelop` or `developPixel`, do the same in `DEVELOP` in `shaders.ts`, add it to `PREVIEWED`, remove it from `src/shared/xmp/effects.ts`, and add it to `SETTINGS` in `tests/e2e/render.test.ts`, which compares both calculations. See `docs/decisions/rendering.md`.

**Add an IPC call:**

1. Add the method to `Api` and its channel to `IPC` in `src/shared/api.ts`.
2. Call it in `src/preload/index.ts` and handle it in `src/main/index.ts`.
3. List it under "IPC calls" above, and in the test "keeps Node out of the page" in `tests/e2e/app.test.ts`.

## Known failures

Read the matching note in `docs/failures/` before working in one of these areas. Add a note when something fails in a way that could happen again, and always include a "Detection" section.

- [RAW photos can contain GPS data](docs/failures/raw-photo-gps.md)
- [Panels overflowed sideways](docs/failures/sideways-overflow.md)
- [Hidden text added a second scrollbar](docs/failures/hidden-text-scrollbar.md)
- [Electron missing or slow on first launch](docs/failures/electron-first-launch.md)
- [The mouse of the computer disturbed e2e tests](docs/failures/system-mouse-in-tests.md)
- [The graph said it was current, but was not](docs/failures/graph-refresh-race.md)
- [JPEG photos were turned twice](docs/failures/jpeg-turned-twice.md)
- [A late answer replaced what the user had chosen](docs/failures/late-answers.md)
- [Stacked pull request merged into the wrong branch](docs/failures/stacked-pr-wrong-base.md)

## Knowledge graph

[graphify](https://graphify.com) can build a map of the code in `graphify-out/`. It is local, optional and never committed. **If there is no graph, or graphify is not installed, search the code as usual.**

Run `npm run graph:status` first. If the graph is stale, run `npm run graph`; it takes under a minute and costs no tokens.

| Question                            | Command                           |
| ----------------------------------- | --------------------------------- |
| What could break if I change this?  | `graphify affected "parseXmp"`    |
| What is this, and what does it use? | `graphify explain "parseXmp"`     |
| How are these two connected?        | `graphify path "App" "parseXmp"`  |
| Where is the code for a topic?      | `graphify query "reading a file"` |

- Use `npm run graph`, not `graphify update` or `graphify hook install`. Those can miss edits made during a refresh and still report the graph as current.
- Read the source before editing. The graph shows where to look, not what the code does.
- **The graph does not follow IPC calls.** They are matched by name at run time, so `affected` on code in `src/main` does not list the page. Use the "IPC calls" list and `src/shared/api.ts` for that step.
- `npm run graph:setup` builds the graph and adds Git hooks that refresh it in the background after commits, merges, rebases and checkouts. The hooks do not run for uncommitted edits. Setup also adds reminders for Claude Code to `.claude/settings.local.json`, which is not committed.
- The graphify version this was tested with is `TESTED_VERSION` in `scripts/graph.mjs`.
