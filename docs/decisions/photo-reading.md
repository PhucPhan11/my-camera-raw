# How photo files are read

## Decision

The app reads photo files with its own small reader in `src/shared/photo/`. It finds the preview images, the orientation and other tags. It does not decode RAW image data.

## Why

| Option                         | License       | Why not, for this purpose                                                     |
| ------------------------------ | ------------- | ----------------------------------------------------------------------------- |
| Own reader                     | This project  | Chosen                                                                        |
| `exiftool-vendored`            | MIT           | Runs a separate program of about 35 MB, which has to be shipped with the app  |
| LibRaw as WebAssembly packages | MIT, ISC (\*) | Loads the whole file into memory, about 25 MB per photo, to get a small image |

(\*) These are the licenses of the packages. LibRaw itself has its own license, which has to be checked before it is used.

ARW files use the TIFF structure, so little code is needed. In the example photo, everything the app needs is in the first 0.6 MB of 25 MB. That matters for folders with hundreds of photos.

## Consequences

- Only formats that were tested are offered: ARW and JPEG. Add a format only together with a test file.
- Files that are not based on TIFF, such as CR3 and RAF, need another reader.
- Decoding the RAW image itself needs LibRaw or something similar. That is a separate decision.
- The reader gets untrusted data. Every offset and size is checked, and damaged files must end in an `InvalidPhotoError`.
