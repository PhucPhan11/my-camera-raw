# The mouse of the computer disturbed e2e tests

## What happened

The test that drags a slider failed now and then in CI, and once on a developer's computer. The slider stopped in the middle, for example at `+66` instead of `+100`. Nothing had changed in the slider.

## Cause

Playwright sends its mouse events directly to the page, without moving the real pointer. When a window opens, closes or moves, Windows also sends a mouse event for the real pointer to the window below it. That event says that no button is pressed, so the browser ends the drag of the test. Two test files run at the same time and open and close windows, so it depends on luck. Moving the real mouse over a test window does the same.

A user is not affected, because all events of a real drag say that the button is pressed.

## Rule

Start the app in tests with `launchApp` from `tests/support/app.ts`. It makes the window ignore the real mouse.

## Detection

- ESLint reports e2e tests that start Electron themselves
- A drag in a test that ends too early, but only sometimes, points to this problem
