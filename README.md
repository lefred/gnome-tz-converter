# World Clock Time Converter

GNOME Shell extension that converts an entered time between your current timezone and the time zones already configured in GNOME World Clocks.

## Install locally

```sh
mkdir -p ~/.local/share/gnome-shell/extensions/tz-converter@local
cp metadata.json extension.js stylesheet.css ~/.local/share/gnome-shell/extensions/tz-converter@local/
gnome-extensions enable tz-converter@local
```

If GNOME Shell does not pick it up immediately, log out and back in, then enable it with GNOME Extensions.

## Usage

Open the `TZ` menu in the top bar, choose the source clock under `From`, and enter a time. `Current Location` is selected by default.

- `14:30`
- `2:30 PM`
- `2026-06-02 14:30`

Leaving the field empty converts the current time. `Current Location` comes from the system timezone. The other clock entries come from `org.gnome.shell.world-clocks`, which is populated by GNOME Clocks and the World Clocks settings.

## Screenshot

<img width="409" height="446" alt="Screenshot From 2026-06-02 08-53-21" src="https://github.com/user-attachments/assets/4babec5c-464e-49b8-8bd4-72095edb455a" />

