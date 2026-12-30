# Electron missing or slow on first launch

## Summary

After a clean install, the Electron program was not there. Separately, an end-to-end test timed out while waiting for the first window on a busy computer.

## Cause

Since it no longer has its own install script, the Electron package downloads the program the first time it is launched, which can take minutes. On a computer whose processor is fully busy, one launch can also take 20 seconds or more.

## Prevention

- `postinstall` in `package.json` downloads Electron during `npm install`.
- CI installs with `--ignore-scripts` and runs `npx install-electron` only in the job that needs it. See `.github/workflows/ci.yml`.
- Each end-to-end test file launches the app once and shares it. Timeouts and the number of workers are set in `playwright.config.ts`.

## Detection

`npm run test:e2e` fails with a timeout at `firstWindow`. Run `npx install-electron`, check how busy the computer is, and try again before looking for a bug in the app.
