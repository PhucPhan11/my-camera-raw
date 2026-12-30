# Panels overflowed sideways

## Summary

The settings panels ran off the right edge of the window instead of scrolling down. All tests passed, because the panels were still in the page. A screenshot showed the problem.

## Cause

`.panels` used CSS `columns` and was also the scrolling box with a limited height. Columns in a box of limited height fill it and then continue sideways.

## Prevention

The scrolling box and the columns are separate elements: `.content` scrolls, and `.panels` inside it has the columns. Keep them separate in `src/renderer/src/styles.css`.

## Detection

`tests/e2e/xmp.test.ts` checks that `.content` has no sideways overflow. For other layout changes, look at screenshots at a wide and a narrow window size, because tests only catch the problems they were written for.
