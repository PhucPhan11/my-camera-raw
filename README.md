# my-camera-raw

A desktop photo editor inspired by Adobe Camera Raw, built with Electron, TypeScript and React.

It is at an early stage: the app opens a window, and reading Camera Raw settings from `.xmp` sidecar files comes next.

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

| Command             | What it does                                                     |
| ------------------- | ---------------------------------------------------------------- |
| `npm run dev`       | Start the app with hot reload                                    |
| `npm run build`     | Build into `out/`                                                |
| `npm start`         | Run the built app                                                |
| `npm run lint`      | Check the code with ESLint                                       |
| `npm run format`    | Format files with Prettier (`format:check` only reports)         |
| `npm run typecheck` | Check types                                                      |
| `npm test`          | Run the unit tests                                               |
| `npm run test:e2e`  | Run end-to-end tests on the built app; run `npm run build` first |

## Project layout

| Path           | Contents                                                       |
| -------------- | -------------------------------------------------------------- |
| `src/main`     | Electron main process: windows and file access                 |
| `src/preload`  | The typed `window.api` bridge between the page and main        |
| `src/renderer` | React user interface, with no direct access to Node or files   |
| `src/shared`   | Code used by both sides, with no Electron or Node dependencies |
| `tests/e2e`    | Playwright tests that drive the real app                       |
| `example`      | A sample photo and its `.xmp` sidecar                          |

## Example photo

`example/PP_06598.ARW` is stored with Git LFS. To download it after cloning:

```sh
git lfs install
git lfs pull
```

GPS data has been removed from this file. RAW photos often contain the location where they were taken, so check for it before adding new ones.
