# Kolla for Mac and Windows

A small [Tauri 2](https://v2.tauri.app) window around the Kolla site. The app has no logic of its own, so a new version of the
site reaches everyone at once. Build a new app only when something in this folder changes.

- The address is fixed at build time by `KOLLA_URL` (required, must start with `https://`).
- The site sees `window.__DESKTOP__ === true`. It cannot call Tauri: there are no commands and no capabilities.
- Only the site's own origin opens in the window. Other links open in the normal browser.
- `ui/` is the page shown while there is no internet. The app tries again by itself and then opens the site.
- Window size and position are remembered.
- `app-icon.png` (1024 x 1024) is the only icon in git. All others are made from it at build time.

## Build

Needs Node 22+ and Rust 1.94+. Run everything in `desktop/`. A Mac app must be built on macOS and a Windows app on Windows.

### macOS runner (`macos-latest`), Intel and Apple silicon in one file

```sh
rustup toolchain install stable --profile minimal
rustup default stable
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm ci
export KOLLA_URL="https://<site>"
npm run build:mac
cargo test --manifest-path src-tauri/Cargo.toml
cp src-tauri/target/universal-apple-darwin/release/bundle/dmg/Kolla_*_universal.dmg Kolla.dmg
```

### Windows runner (`windows-latest`), use `shell: bash`

```sh
rustup toolchain install stable --profile minimal
rustup default stable
npm ci
export KOLLA_URL="https://<site>"
npm run build:windows
cp src-tauri/target/release/bundle/nsis/Kolla_*_x64-setup.exe Kolla-Setup.exe
```

The site serves the results as `/downloads/Kolla.dmg` and `/downloads/Kolla-Setup.exe`.

To try it on your own computer: `npm run icons && KOLLA_URL=https://<site> npx tauri build --debug --no-bundle`, then start
`src-tauri/target/debug/kolla`. `tauri dev` is not used, because there is no local frontend to develop here.

## Versions

Direct Rust dependencies are pinned in `src-tauri/Cargo.toml`. The first build writes `src-tauri/Cargo.lock`; commit that file so later
builds use the same indirect ones. The version number of the app is in `package.json`.

## First start

The apps are not signed with a paid certificate (the Mac app has only an ad hoc signature), so the computer asks once:

- **Mac:** open Kolla, close the warning, then choose System Settings > Privacy & Security > Open Anyway.
- **Windows:** choose More info > Run anyway.
