# Licenses of other software

The built app contains these, next to the npm packages that have their license in `package.json`.

| Software                  | License                                                | Text                                                                                  |
| ------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| LibRaw 0.22.1             | LGPL 2.1 or CDDL 1.0, as you choose. Parts have others | [Notices](libraw/COPYRIGHT), [LGPL](libraw/LICENSE.LGPL), [CDDL](libraw/LICENSE.CDDL) |
| `@colorhythm/libraw-wasm` | MIT                                                    | [Text](libraw-wasm.txt)                                                               |
| `typed-cstruct`           | MIT                                                    | [Text](typed-cstruct.txt)                                                             |

LibRaw is not changed. It is a separate file in the built app, `libraw-*.wasm`, so it can be replaced with another version. Its source code is at [LibRaw/LibRaw](https://github.com/LibRaw/LibRaw), and that of the package at [colorhythm/libraw-wasm](https://github.com/colorhythm/libraw-wasm).

When updating the package, copy the texts again, because the notices can change.

## Logo

The logo `src/main/logos/Logo HT.png` belongs to its owner. It is not part of this project and has no open license. The app contains it only as a logo to choose for a watermark. Remove it from a copy of this project that is not for its owner.
