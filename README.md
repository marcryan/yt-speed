# YouTube Speed Panel

A **Manifest V3** browser extension that adds **playback speed controls** on YouTube watch pages—next to the video description on wide layouts, and **above** the description when the window is narrow.

## What it does

- **Preset buttons** for the same rates YouTube uses in the player gear menu: 0.25× through 2×.
- A **range slider** (0.25×–2×, 0.05 steps) for fine control.
- A small **“Playing at …×”** readout that stays in sync with the actual `<video>` `playbackRate`.
- Drives speed by setting **`HTMLVideoElement.playbackRate`** on the page player, with `ratechange` / `loadedmetadata` listeners so the UI updates if speed changes elsewhere.
- **SPA-safe:** listens for YouTube navigation events and uses observers so the panel re-mounts and the video re-binds when you change videos or the DOM updates.

## Where it runs

Content script matches (see `manifest.json`):

- `https://www.youtube.com/watch*`
- `https://www.youtube.com/live*`
- `https://www.youtube-nocookie.com/embed/*`

## Install (load unpacked)

1. Open `chrome://extensions` (or Edge equivalent).
2. Enable **Developer mode**.
3. **Load unpacked** and choose this project folder (the one containing `manifest.json`).

No build step—plain JS and CSS.

## License

Add a license file if you publish this repo publicly.
