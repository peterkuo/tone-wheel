# Tone Wheel

A tactile, vintage-metal flywheel audio frequency tuner for room resonance sweeps, headphone L/R balance checks, 30-second speaker water ejection, and standard tuning forks.

Live site: [https://peterkuo.github.io/tone-wheel/](https://peterkuo.github.io/tone-wheel/)
More tools: [TaiOne Web Apps directory](https://peterkuo.github.io/webApps/)

## Features

- **Weighted metal flywheel**: Circular pointer drag with inertia and subtle damping, mouse wheel tuning, and arrow-key fine stepping across 20 Hz – 20 kHz (logarithmic scale).
- **Four practical scenarios**:
  - **Sweep**: Free logarithmic sweep with quick band jumps and optional auto-sweep to locate room resonances or transformer hums.
  - **L / R**: Stereo channel balance test (`L`, `L+R`, `R`) plus automatic L/R alternation.
  - **Drain**: 165 Hz low-frequency pulsed sine wave with a 30-second auto-stop ring to help clear water from phone speakers.
  - **Fork**: Standard tuning forks (A4 = 440 Hz, 432 Hz, C4, E4, C5, 1 kHz) with ringing strike decay or continuous hold.
- **Live visualizers**: Optional real-time waveform oscilloscope and frequency spectrum trace alongside a sliding analog vernier scale.
- **Safety volume rail**: Default 25% output, gentle perceptual scaling capped before a Web Audio soft limiter (`DynamicsCompressorNode`), smooth fade-in/out ramps to avoid clicks, and a high-level warning above 70%.
- **18 languages & RTL support**: Automatic browser primary-language detection (falling back to English) plus manual switching with RTL layout for Arabic.
- **Shareable settings**: Share or copy deep-link hashes (`#mode=...&freq=...&pan=...&wave=...`) from the top of the **?** Help dialog.

## Safety and device notes

Always start at a low level when wearing headphones and pause immediately if any tone feels uncomfortable. Phone mute switches, lock screens, or switching apps may pause browser audio. No silent keep-alive audio is ever used.

## Page views and privacy

All audio synthesis runs locally in your browser with zero accounts, zero uploads, and zero runtime CDNs. Preferences are saved only in local browser storage.

On the official site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/tone-wheel/`. The request excludes URL parameters, fragments, frequencies, and actions. Local previews, offline launches, and downloaded HTML files skip counting.

## Updates and offline use

Browser tabs check for updates when opened or reloaded. An installed Home Screen app keeps an independent copy and updates only via **? → Check for updates and install**. Download a standalone snapshot with **Ctrl+S**, **⌘S**, or **? → Download offline HTML** — the saved file never auto-updates.

- **iPhone / iPad**: Open in Safari, tap **Share → Add to Home Screen → Add**.
- **Android**: Open in Chrome, tap **⋮ → Install** or **Add to Home screen**.

## Version history

Open **?** and expand **Version history** while online to open or download earlier isolated snapshots stored in `history/index.json`.

## Development

Use Node.js 22.15+ or 24+ and Git. Run from the project root:

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md) · [Rights](docs/RIGHTS.md)
