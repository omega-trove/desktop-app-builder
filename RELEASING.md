# Releasing Omega Tracker

The app updates itself from `https://hrm.omegatrack.ai/downloads/desktop/`
(the `generic` provider in `package.json`). Updates are installed only when
signed by **Omega Trove LLC**, so a file placed there by anyone else is refused.

## 1. Build

1. Bump `version` in `package.json` (every release needs a higher number).
2. Push to `main` (or a `release/*` branch). The workflow runs the tests, then
   compiles and signs `window-tracker.exe`, records its checksum, and builds
   the signed installer. Without the Azure secrets in GitHub the Windows job
   fails instead of producing an unsigned build.
3. Download the `omega-tracker-windows` artifact:
   `Omega Tracker Setup <version>.exe`, its `.blockmap`, and `latest.yml`.

## 2. Check on the test PC (before anyone else gets it)

Install it over the previous version and run the checklist in
`TEST_PC_CHECKLIST.md`. Signatures: the installer, `Omega Tracker.exe` and
`resources/app.asar.unpacked/src/main/window-tracker.exe` all show
**Omega Trove LLC** as `Valid`.

## 3. Publish

On the web server, in `public_html/downloads/desktop/`:

1. Copy the installer and its `.blockmap` first.
2. Copy `latest.yml` **last**: it is what makes the installed apps update.
3. Replace `public_html/downloads/OmegaTracker-Setup.exe` (the dashboard's
   download link) with the same installer, for new installations.

Staged rollout: publish to one PC first by installing manually; only copy
`latest.yml` once that PC has run a full day.

## 4. Roll back

electron-updater never installs a lower version. To undo a bad release, build
the previous code again with a **higher** version number (e.g. 2.0.2 with the
2.0.0 code) and publish that. Keep the last good installer in
`downloads/desktop/previous/` for manual reinstalls.

## Moving from 1.0.0

Copies of 1.0.0 don't check update signatures, so 2.0.0 is installed by hand
on each PC (the dashboard download link). From 2.0.0 on, updates are automatic
and verified.
