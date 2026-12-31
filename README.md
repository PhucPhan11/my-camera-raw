<img src="resources/icon.svg" width="128" alt="">

# my-camera-raw

A desktop photo editor inspired by Adobe Camera Raw, built with Electron, TypeScript and React.

It is at an early stage. For now it opens ARW and JPEG photos, or a folder of them as a grid, and shows them beside their photo info and Camera Raw settings. ARW photos are decoded on the graphics card, and look close to the camera's own JPEG. You can change the settings, with undo and redo, and save them to the `.xmp` file beside the photo. White balance, tone, curve, Vibrance, Saturation and Glow change the picture of an ARW photo at once. Settings that do not are marked with ○. Glow is a setting of this app: Camera Raw has one too, but its format is not public, so both ignore each other's. Hold B to see the photo without any settings. A histogram and a vectorscope show the colors of the edited photo. Drag in the histogram to change the tone settings, and click its triangles to mark places where details are lost.

In a folder you can rate photos with the keys 1 to 5, label them with 6 to 9, and filter by both. Ratings and labels are saved at once, in the `.xmp` file. You can also copy the settings of one photo to others, or make several photos equally bright. The app shows every change first, and can undo all of them at once.

The app never writes to photo files. The first time it saves an existing `.xmp` file, it keeps the original as `.xmp.bak`. It cannot save the settings or ratings of JPEG photos, because those are inside the photo. To try it, choose **Open…** and pick `example/PP_06598.ARW`, or `example/PP_06598.xmp` if you did not download the photo.

**Export…** saves the edited photo, or all selected ones, as JPEG or 16-bit TIFF in sRGB or Display P3. It can draw a logo, a text or both on the pictures, with a preview, and name the files from a pattern such as `Wedding_{date}_{n}`. With a watermark, JPEG photos are exported too, but without their Camera Raw settings. The place where a photo was taken is left out unless you choose otherwise. Settings marked with ○, such as crop and masks, are missing in the exported picture too, and the app says so before it starts.

## Requirements

- Node.js 24.15 or later (22.22.2 or later in the 22.x line also works)
- [Git LFS](https://git-lfs.com/), only if you want the example RAW photo

## Getting started

```sh
npm install
npm run dev
```

`npm install` also downloads the Electron binary, so the first run can take a few minutes.

## Scripts

| Command                 | What it does                                                      |
| ----------------------- | ----------------------------------------------------------------- |
| `npm run dev`           | Start the app with hot reload                                     |
| `npm run dev:debug`     | The same, and let a debugger connect, see below                   |
| `npm run build`         | Build into `out/`                                                 |
| `npm start`             | Run the built app                                                 |
| `npm run lint`          | Check the code with ESLint                                        |
| `npm run format`        | Format files with Prettier (`format:check` only reports)          |
| `npm run typecheck`     | Check types                                                       |
| `npm test`              | Run the unit tests                                                |
| `npm run test:e2e`      | Run end-to-end tests on the built app; run `npm run build` first  |
| `npm run check:harness` | Check that the docs still match the code                          |
| `npm run shortcut`      | Put a shortcut to the built app on the Windows desktop, see below |
| `npm run icon`          | Make the icon files again after changing a drawing                |
| `npm run graph:setup`   | Set up the optional knowledge graph, see below                    |

## Desktop shortcut

There is no installer yet. On Windows, this puts a shortcut on the desktop that starts the app without a terminal:

```sh
npm run build
npm run shortcut
```

The shortcut starts the last build in this folder. After changing the code, run `npm run build` again. After moving the folder, delete the shortcut and make a new one.

## IntelliJ IDEA

The run configurations in `.run/` appear in the run menu when you open the project. They need the Node.js and JavaScript Debugger plugins.

To stop at breakpoints:

1. **Run** "Dev with debugging", and wait for the window.
2. **Debug** "Attach to main process" for code in `src/main`, or "Attach to page" for code in `src/renderer`. Both can be connected at the same time.

While `npm run dev:debug` runs, other programs on your computer can connect to the app too. Use `npm run dev` when you do not need a debugger.

## Project layout

| Path             | Contents                                                       |
| ---------------- | -------------------------------------------------------------- |
| `src/main`       | Electron main process: windows and file access                 |
| `src/preload`    | The typed `window.api` bridge between the page and main        |
| `src/renderer`   | React user interface, with no direct access to Node or files   |
| `src/shared`     | Code used by both sides, with no Electron or Node dependencies |
| `tests/e2e`      | Playwright tests that drive the real app                       |
| `example`        | A sample photo and its `.xmp` sidecar                          |
| `resources`      | The icon of the app                                            |
| `scripts`        | Checks for the docs, and the other commands above              |
| `docs/decisions` | Why things are built the way they are                          |
| `docs/failures`  | Problems that happened before, and how to notice them          |

## Working with AI tools

[AGENTS.md](AGENTS.md) tells AI coding tools how this project works, and `CLAUDE.md` imports it for Claude Code. CI fails if these docs mention files, commands or IPC calls that no longer exist.

Optionally, [graphify](https://graphify.com) gives AI tools a map of the code. Install it with `uv tool install graphifyy`, then run:

```sh
npm run graph:setup
```

This builds the graph in `graphify-out/` and adds local Git hooks that keep it up to date. Nothing it creates is committed. To turn it off, delete `graphify-out/`: without a graph, the hooks do nothing.

## Licenses of other software

RAW photos are decoded with [LibRaw](https://www.libraw.org), in the WebAssembly package [`@colorhythm/libraw-wasm`](https://www.npmjs.com/package/@colorhythm/libraw-wasm). Their notices are in [`licenses/`](licenses/README.md).

## Example photo

`example/PP_06598.ARW` is stored with Git LFS. To download it after cloning:

```sh
git lfs install
git lfs pull
```

GPS data has been removed from this file. RAW photos often contain the location where they were taken, so check for it before adding new ones.
