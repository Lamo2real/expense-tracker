# Kolla for Mac, Windows and Linux

A small [Tauri 2](https://v2.tauri.app) window around the Kolla site. The app has no logic of its own, so a new version of the
site reaches everyone at once. Build a new app only when something in this folder changes.

- The address is fixed at build time by `KOLLA_URL` (required, must start with `https://`).
- The site sees `window.__DESKTOP__ === true`. It cannot call Tauri: there are no commands and no capabilities.
- Only the site's own origin opens in the window. Other links open in the normal browser.
- `ui/` is the page every start begins on. It asks the site over HTTPS and opens it as soon as it answers; until then it says that
  there is no internet. The site must therefore never send `Cross-Origin-Resource-Policy: same-origin` or `same-site` for `/`.
- Window size and position are remembered.
- `app-icon.png` (1024 x 1024) is the only icon in git. All others are made from it at build time.

## Build

Needs Node 22+ and Rust 1.94+. Run everything in `desktop/`. `npm test` checks the waiting page. Each app must be built on its own system.
A pull request that changes this folder builds all three with the address `https://kolla.example`, and publishes nothing.

### macOS runner (`macos-latest`), Intel and Apple silicon in one file

```sh
rustup toolchain install stable --profile minimal
rustup default stable
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm ci
export KOLLA_URL="https://<site>"
npm run build:mac
cargo test --locked --manifest-path src-tauri/Cargo.toml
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

### Linux runner (`ubuntu-24.04`), x86_64

```sh
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev patchelf xdg-utils
rustup toolchain install stable --profile minimal
rustup default stable
npm ci
export KOLLA_URL="https://<site>"
npm run build:linux
cp src-tauri/target/release/bundle/deb/Kolla_*_amd64.deb Kolla.deb
```

The file works on Ubuntu 24.04 or later and Debian 13 or later, x86_64 only. Do not build it on a newer Ubuntu: it would then stop
working on 24.04. Other Linux systems install Kolla from Chrome instead.

The site serves the results as `/downloads/Kolla.dmg`, `/downloads/Kolla-Setup.exe` and `/downloads/Kolla.deb`.

To try it on your own computer: `npm run icons && KOLLA_URL=https://<site> npx tauri build --debug --no-bundle`, then start
`src-tauri/target/debug/kolla`. `tauri dev` is not used, because there is no local frontend to develop here.

## Versions

Direct Rust dependencies are pinned in `src-tauri/Cargo.toml`, indirect ones in `src-tauri/Cargo.lock`. After changing the first,
run `cargo update --workspace` in `src-tauri/` and commit both. The version number of the app is in `package.json`.

## First start

The apps are not signed with a paid certificate (the Mac app has only an ad hoc signature), so Mac and Windows ask once:

- **Mac:** open Kolla, close the warning, then choose System Settings > Privacy & Security > Open Anyway.
- **Windows:** choose More info > Run anyway.
- **Linux:** open `Kolla.deb`, choose Install and type the computer's password. Or run `sudo apt install ./Kolla.deb` in the folder it
  is in. Kolla is then among the other apps. It has no passkeys on Linux: sign in with the code from the email.
