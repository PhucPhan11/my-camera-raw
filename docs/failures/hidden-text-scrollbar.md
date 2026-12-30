# Hidden text added a second scrollbar

## What happened

Changing a setting added a second scrollbar to the window, and everything moved 2.5 pixels to the left. During a drag, a point of the tone curve then ended beside the pointer.

## Cause

The word "(changed)" is hidden with `.visually-hidden`, for screen readers only. That class uses `position: absolute`. No element around it was positioned, so the browser placed it relative to the whole page instead of the scrolling panel, and the page grew.

## Rule

An element with `position: absolute` needs a positioned parent inside the scrolling area. For settings, that is `.row`, which has `position: relative`.

## Detection

- `tests/e2e/edit.test.ts` checks that the page itself never scrolls after a change
- The same file checks that a dragged curve point ends exactly under the pointer
- In a screenshot, look for two scrollbars side by side
