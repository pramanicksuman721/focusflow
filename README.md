# FocusFlow

![FocusFlow screenshot](assets/screenshot.png)

*The screenshot shows sample tasks and a sample week of sessions.*

FocusFlow is a single-page Pomodoro timer for focused work. It combines a circular focus timer, a lightweight task list, and daily stats with a seven-day bar chart. It runs fully in the browser: no account, no API keys, no backend, and no build step.

## Features

- **Focus timer** — 25-minute focus sessions, 5-minute short breaks, and a 15-minute long break after every four focus sessions. Start, pause, resume, and reset with the buttons or keyboard. A circular progress ring, mode tabs, and a four-dot cycle indicator make the current state clear.
- **Reliable timing** — The countdown is based on a real end time, not on counting ticks, so it stays accurate in a throttled tab. A running or paused timer survives a reload. If a session ends while the tab is closed, FocusFlow records it on the next visit.
- **Task list** — Add, complete, re-open, and delete tasks. Pick one active task to show under the timer; each task keeps its own count of completed focus sessions. A progress bar tracks the list.
- **Daily stats** — Today's focus minutes, all-time completed sessions, a current streak, and a seven-day bar chart of focus minutes. Bars scale to a clean axis and the current day is highlighted.
- **Clear hand-offs** — When a focus session ends, the session is saved and the timer moves to a break. After a break, it returns to focus. The next session waits for you to press Start. A short chime plays on completion, and you can mute it.
- **Local-first** — Tasks, the active task, timer state, session history, and sound preference are stored in `localStorage`. Nothing is sent anywhere.
- **Responsive dark design** — One lime accent, bundled fonts, tabular timer numerals, soft glow, and layouts for desktop, tablet, and phone.

## Run it

You need Node.js 18 or newer. There are no dependencies to install.

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000).

To use another port:

```bash
PORT=8080 npm start
```

On Windows PowerShell, use `$env:PORT=8080; npm start`.

`server.mjs` is a small static server built only on Node's standard modules. Any static file server works too, for example `python3 -m http.server 3000` from this folder. Fonts are bundled in `assets/fonts/`, so the app needs no internet connection at runtime.

## Use it

1. Add a task. If no task is active, the new task becomes active.
2. Tap the target button on any open task to make it active. Tap it again to clear it.
3. Press **Start focus**. When the session ends, it is saved, the active task gets one more session, and the timer switches to a break. Press Start again for the break.
4. Check **Your rhythm** for today's minutes, total sessions, streak, and the seven-day chart.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` | Start or pause the timer when focus is not on a button, link, or form field |
| `R` | Reset the current timer |

### How the stats are counted

- **Focus today** — Total minutes from focus sessions completed today. Breaks are not counted.
- **Total sessions** — All completed focus sessions stored in this browser.
- **Last 7 days** — Focus minutes for each of the seven local calendar days ending today.
- **Current streak** — Consecutive days with at least one completed focus session. If today has no session yet, the count runs from yesterday, so the streak does not drop before the day ends. One full missed day resets it to 0.

## Android app

A complete Android Studio project is in [`android/`](android/README.md). It wraps this web app in a Java WebView, bundles every file locally, and works offline. App name **FocusFlow**, package **com.suman.focusflow**.

- Release APK: `dist/FocusFlow-1.0.0-release.apk`
- Debug APK: `dist/FocusFlow-1.0.0-debug.apk`
- Install steps and build steps: [`android/README.md`](android/README.md)

After changing web files, refresh the bundled copy and rebuild:

```bash
bash android/sync-web.sh
cd android && ./gradlew assembleRelease
```

The Android shell adds a native completion notification with sound (or silent when the in-app sound is off) using an exact alarm for the timer end time, keeps the timer in a WebView that is not reloaded on rotation, serves the assets from a local origin, and handles the Android back button. The web code only gained an optional `window.FocusFlowAndroid` hook that does nothing in a normal browser.

## Project structure

```text
focusflow/
├── index.html            Page structure and inline icon set
├── styles.css            Theme, components, animations, responsive rules
├── js/
│   └── app.js            Timer, tasks, stats, storage, sound, events
├── favicon.svg           App icon and favicon
├── assets/
│   ├── fonts/            Bundled Manrope, Space Grotesk, JetBrains Mono
│   └── screenshot.png    Preview image used in this README
├── android/              Android Studio project (Java WebView wrapper)
├── dist/                 Built APK files (not in git)
├── server.mjs            Zero-dependency static server
├── package.json          Start script and metadata
└── README.md
```

## Notes

- Data is saved under the `focusflow.v1` key in `localStorage`. Clearing site data resets tasks, history, and preferences.
- Stored data is validated and cleaned when it loads. Corrupt or blocked storage falls back to a clean state without breaking the page. Task titles are always rendered as text.
- Checked in Chromium during development: focus and break cycles, the four-session long break, pause/resume/reset, reload persistence, closed-tab completion, task add/complete/delete/pick, per-task session counts, chart scaling, day streaks, keyboard shortcuts, sound persistence, corrupt-storage recovery, and desktop/phone layouts.
- Fonts: Manrope, Space Grotesk, and JetBrains Mono are bundled under the SIL Open Font License 1.1.
- Built with plain HTML, CSS, and JavaScript. No framework and no build step.
