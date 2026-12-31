# A late answer replaced what the user had chosen

## What happened

On a slow computer, the logo for an export disappeared right after it was chosen, and the logo was turned off again. It was noticed because a test of the watermark failed in CI, but only once in many runs.

## Cause

The page asks the main process for the saved watermark when it starts, and for the list of logos when the dialog opens. It put each answer into its state whenever it arrived. If the user had changed something in the meantime, the older answer replaced it.

## Rule

An answer that arrives later must not replace something newer. Either wait until it is there, as the Export button does for the saved watermark, or keep what is there already, as `useLogos` does. For work that ends after another file was opened, compare the ID or the folder, as `App.tsx` does.

## Detection

- `keeps what is chosen when saved data arrives late` in `tests/e2e/watermark.test.ts` holds both answers back
- Look for `window.api` calls in effects whose result goes directly into a state that the user can also change
- If a test fails only sometimes, do not just run it again. Delay the answers of the main process one by one, and see which one causes the same failure
