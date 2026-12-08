# Manual Tab Sleeper

Manually make Chrome tabs inactive using the **same native discard** as Chrome Memory Saver. No timers, no whitelist.

## How you can tell a tab is inactive

- **Favicon marker:** before discard we dim the site icon to grayscale + `Z` badge. Wake (click tab) reloads the page, so the site restores its own icon automatically. `chrome://`, Web Store, PDFs fall back to discard with no marker.
- **Extension badge:** toolbar button shows count of inactive tabs, e.g. `3`. Pin the extension to see it.
- **Native cue (optional):** `Settings > Performance >` turn on **Inactive tabs appearance** for the same faded look as Memory Saver.

Verify anytime at `chrome://discards` (`discarded: true`). Click the tab to reload/wake it.

## Install (unpacked)

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. **Load unpacked** -> select this folder
4. Optional: pin the extension to see the toolbar button

## Use

- Right-click a tab and choose **Make inactive**. For multiple tabs, Ctrl-click (Cmd-click on Mac) to select them, then right-click one of the selected tabs. Chrome versions without tab-strip extension menus offer **Make inactive** when you right-click inside the page instead.
- Click the toolbar button (pin it first) to sleep **all other tabs in the current window**, including tabs in collapsed groups, and keep your current tab active. Frozen tabs are discarded without the `Z` favicon marker.
- Shortcuts at `chrome://extensions/shortcuts`:
  - `Alt+Shift+S` = sleep Ctrl-selected tabs
  - assign your own for `Make all other tabs in this window inactive`

## Behavior notes

- Current/active tab is never slept by the button (you stay where you are).
- If you target just the active tab via the right-click menu or shortcut, the extension switches to a neighboring tab before discarding it. If there is no other tab, nothing happens.
- Already-discarded, `chrome://`, Web Store, `devtools://` tabs are skipped.
- Audible/pinned tabs *will* sleep if you explicitly select them — there is no whitelist by design.
- Never sets `autoDiscardable`, so Chrome's native Memory Saver is untouched.

## Files

- `manifest.json` — MV3, context menu and tab permissions, plus scripting and host permissions for favicon marking
- `background.js` — context menu, toolbar and shortcut handlers, favicon marking, and native tab discard
