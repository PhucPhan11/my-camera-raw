# Folders with many photos

**Decision:** list the folder first, read everything else later, and draw only what is in view.

## How it works

- `openFolder` returns names and IDs only. That takes a few milliseconds for 500 photos.
- The page asks for capture times in batches of 24. Sorting by time waits until all are known, so photos do not jump around.
- `PhotoList.tsx` puts only the photos in view into the page, plus a few rows around them.
- Thumbnails are made from the embedded preview, because the embedded thumbnail of the example is only 160 × 120 pixels. JPEG photos over 6 MB use their embedded thumbnail, if they have one.
- `thumbnail-cache.ts` makes four thumbnails at a time, newest request first, and keeps 600 as small JPEG files in memory.
- Hidden photos are only remembered until the folder is closed. Nothing is written to a file.

## Measurements

500 photos made from the first 620 KB of the example, window of 1300 × 850, on the computer of the maintainer with other programs running. Two runs:

|                                      | Run 1  | Run 2  |
| ------------------------------------ | ------ | ------ |
| List shown                           | 0.3 s  | 0.2 s  |
| Thumbnails of the first screen       | 1.6 s  | 1.5 s  |
| Capture times of all photos          | 1.7 s  | 1.6 s  |
| Frame while scrolling, middle value  | 17 ms  | 17 ms  |
| Frame while scrolling, slowest 5%    | 33 ms  | 17 ms  |
| Memory of the whole app at the start | 364 MB | 375 MB |
| Memory after scrolling through twice | 723 MB | 801 MB |

## Why the page is not drawn by the graphics card

By default, Chromium kept every displayed picture in graphics memory, about 2 MB for each. After a few passes through 500 thumbnails, the graphics process used 1.4 GB. It stayed there, so it was a cache and not a leak. Limits such as `force-gpu-mem-available-mb` did not change it, and neither did WebP or reusing the elements.

`disable-gpu-rasterization` in `src/main/index.ts` brings this down to about 0.2 GB. The cost is a few slower frames in very fast scrolling. It does not affect WebGL.

The canvas that makes thumbnails uses `willReadFrequently` for the same reason.
