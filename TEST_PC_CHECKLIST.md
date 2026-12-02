# Test-PC checklist for 2.0.0

What can't be checked on the build server. Windows 10/11, one account with
2FA and one without, two monitors if possible. Tick each line.

## Install and signatures
- [ ] Install over 1.0.0. The app starts, still signed in.
- [ ] Right-click → Properties → Digital Signatures shows **Omega Trove LLC**, `Valid`, on:
      the installer, `Omega Tracker.exe`, and `resources\app.asar.unpacked\src\main\window-tracker.exe`.
- [ ] `resources\app-update.yml` says `provider: generic` and
      `url: https://hrm.omegatrack.ai/downloads/desktop/`, with the publisher name.

## Security settings (fuses)
- [ ] `"Omega Tracker.exe" --inspect` and `--remote-debugging-port=9222`: no debugger opens.
- [ ] `set ELECTRON_RUN_AS_NODE=1` then start the exe: the app starts normally (not a Node shell).
- [ ] Change one byte in `resources\app.asar` (on a copy of the install): the app refuses to start.
- [ ] Replace `window-tracker.exe` with any other exe: app names fall back to PowerShell (still real names), the replacement is not started.

## Sign-in
- [ ] Password-only account: signs in.
- [ ] 2FA account: the code step appears; a wrong code says so; the right code signs in.
- [ ] 2FA account with a recovery code: signs in, and the same code is refused the next time.
- [ ] Wait more than 5 minutes on the code step: back to the password with a message.
- [ ] Log out: you are on the sign-in screen, and the web app's token list no longer shows the desktop token.

## Tracking
- [ ] Start, switch between Word, Chrome and Explorer for a few minutes, stop. In the web app
      the activity shows `WINWORD`, `chrome`, `explorer`, not "Unknown".
- [ ] Meeting mode on: app names stay real; the title shows the meeting tag.
- [ ] A distracting app from the rules is blocked.
- [ ] Screenshots arrive and are not black, on both monitors.
- [ ] Location: a point arrives when Windows location is on; nothing when it is off (no IP lookup).

## Live view
- [ ] Open live view from the web app: the tray icon turns red with "Your screen is being viewed",
      and the red badge appears top-right. The badge is not visible in the stream.
- [ ] Close live view: icon and badge go away.
- [ ] A remote click lands where it was clicked, on each monitor (also at 125 %/150 % scaling),
      and Windows shows "A remote click was made on your screen".

## Network trouble
- [ ] Unplug the network for 10 minutes while tracking, plug back in: the session and its
      screenshots and activity all reach the server.
- [ ] Block the server only (hosts file to 127.0.0.1) for 10 minutes while tracking, then unblock:
      nothing is lost (this used to delete the queue after ~100 s).
- [ ] Kill the app in Task Manager while tracking, start it again: the session is closed and paid up
      to the kill, with its queued screenshots.
- [ ] Sleep the laptop for an hour while tracking: no activity row longer than 2 minutes.

## Quit
- [ ] Quit from the tray: no `Omega Tracker.exe` or `window-tracker.exe` left in Task Manager.
