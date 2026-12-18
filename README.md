# Habits

A habit tracker for iPhone, built as an installable, offline web app (PWA).

**Why a PWA:** it installs from Safari to the home screen with no App Store release or Mac/Xcode,
opens full screen, and works offline. It is plain HTML, CSS and JavaScript: no build step, no dependencies.

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | Page markup: today list, bottom bar, and the three bottom sheets |
| `styles.css` | All styling (light and dark mode, safe areas, large tap targets) |
| `app.js` | All logic: storage, streaks, rendering, export/import |
| `sw.js` | Service worker that caches the app for offline use |
| `manifest.webmanifest` | App name, icons and standalone display mode |
| `icons/` | Home-screen icons |
| `fonts/` | DM Sans and Patrick Hand (both SIL Open Font License), bundled so they work offline |

## Run locally

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000> on the same computer.

## Put it on your iPhone

Offline support needs HTTPS, so the phone cannot use the local server above. Host the folder on any
static HTTPS host. With this repository on GitHub:

1. On GitHub: **Settings → Pages → Deploy from a branch → `main` / root → Save**
   (free accounts need the repository to be public).
2. Open the Pages URL in **Safari** on the iPhone.
3. Tap **Share → Add to Home Screen → Add**.
4. Open it once from the home screen while online. After that it works offline.

The hosting only delivers the app's files. Your habit data never leaves the phone.

## Using it

- **Today** shows one card per habit with a heat map of the last 26 weeks (newest week on the right).
- **Month** is a table with days down the side and habits across the top. Tap a square to change that day.
- **Tap a habit** to mark it done for today. Tap again, or tap **Undo**, to reverse it.
- **Counted habits** (goal above 1, for example 8 glasses): each tap adds 1 and **Undo** takes it back.
  Tap **✎** to type today's amount. The day counts as done once the goal is reached; lighter squares mean partial progress.
- **Types** (a sub-tracker, for example Workout: `🏃 Run, 🧘 Yoga, Weights`): tapping the habit asks which type
  it was. The type's icon or first letter then shows on the card's squares, in the Month table and the calendar, and the detail view
  breaks the history down by type.
- **Colors:** pick a preset or tap the rainbow swatch for any color; text switches to dark on light colors.
- **Tap ›** on a habit for streaks, a month calendar, and Edit / Archive / Delete.
  Tap any day in the calendar to correct it.
- **Reorder:** hold a habit card for a moment, then drag it up or down. The Month table follows the same order.
- **⚙︎** holds the look (Crayon or Classic), Export JSON, Import JSON and the archived habits.

## Defaults chosen (easy to change)

- **Streak rule:** a done day adds 1, a missed scheduled day resets it, unscheduled days are skipped,
  and today does not count as missed until it is over. See `currentStreak` in `app.js`.
- **Look:** the crayon sketchbook theme is the default; switch to Classic in ⚙︎. The whole theme is one block at the
  end of `styles.css`.
- **Heat map length:** `HEAT_WEEKS` at the top of `app.js`.
- **Weeks start on Sunday:** change `WEEK_START` at the top of `app.js` to `1` for Monday.
- **Import replaces** all current data (after a confirmation) rather than merging.
- **Habits not scheduled today** are listed lower, dimmed, and can still be checked off.
- **Preset colors** are the `COLORS` list at the top of `app.js`; the accent is `--accent` in `styles.css`.
- **One type per day** per habit, and types apply to check-off habits only (goal of 1).

## Reminders: not included

There is no reliable way for this app to remind you on an iPhone:

- Web apps cannot schedule a local notification for a later time.
- iOS web push (16.4+, home-screen apps only) needs a server to send each notification,
  which this app deliberately does not have.

Use the built-in **Reminders** or **Clock** app, or a **Shortcuts** automation
(Time of Day → Open App → Habits).

## Known limitations

- Data is on one device only. Deleting the home-screen icon or clearing Safari website data erases it,
  so export a backup now and then.
- The home-screen app and the Safari tab keep **separate** data on iOS. Use export/import to move between them.
- Tested in Chromium at iPhone size, not yet on a real iPhone.
- App updates appear the second time you open the app after a deploy. Bump `CACHE` in `sw.js` when you change files.
- No haptic feedback (Safari does not offer it to web apps).
- Changing a habit's days or daily goal re-evaluates its past streaks under the new settings.

## Possible next features

- "X times per week" goals, and charts for counted habits
- Merge on import, and an automatic backup reminder
- Notes per day
- Web push reminders (would need a small server)
