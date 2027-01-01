# Snap Regex v0.1 build

This project uses two version identifiers:

- **Application version:** `0.1.0`, declared in `Cargo.toml`, `src-tauri/Cargo.toml`, and
  `src-tauri/tauri.conf.json`.
- **Release tag:** `v0.1`, used for the first GitHub release.

## Local Windows build

Install Rust with the MSVC toolchain, Node.js 24, WebView2, and the Microsoft C++ build tools. Then run:

```powershell
npm ci
npm run tauri:build
```

The portable executable is written to:

```text
src-tauri\target\release\snap-regex-desktop.exe
```

Tauri installers are written below `src-tauri\target\release\bundle\`.

## Create the v0.1 release

Run these commands from a clean checkout after verifying the application version. This creates the GitHub
Release; the published-release workflow then builds the application and uploads only the `.exe` asset:

```powershell
git switch main
git pull --ff-only
git status --short
gh release create v0.1 --target main --title "Snap Regex v0.1" --generate-notes
```

Publishing `v0.1` starts `.github/workflows/release.yml` on GitHub Actions. The workflow builds the Windows
application, keeps the release files under `src-tauri\target\release`, and uploads only this application asset:

- `snap-regex-desktop.exe` — the directly downloadable portable executable from
  `src-tauri\target\release\snap-regex-desktop.exe`.

The GitHub Release contains only the built portable `.exe`, not a copy of the repository source code.
Download and run the executable directly.

The release can be downloaded from the repository's **Releases** page or through its asset URLs after the
workflow completes:

```text
https://github.com/geloquan/snap-regex/releases/tag/v0.1
```

`npm run tauri:build` builds the Laravel Rust API first and embeds it in the desktop executable. The desktop
executable extracts and starts the bundled API on `127.0.0.1:8000` before the frontend loads, then stops it
when the application exits. On Windows, the API runs as a hidden background process without opening a command
window, so the distributed `.exe` does not require a separately running API service.
