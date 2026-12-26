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

Run these commands from a clean checkout after verifying the application version:

```powershell
git switch main
git pull --ff-only
git status --short
git tag -a v0.1 -m "Snap Regex v0.1"
git push origin v0.1
```

Pushing `v0.1` starts `.github/workflows/release.yml` on GitHub Actions. The workflow builds the Windows
application, keeps the release files under `src-tauri\target\release`, and creates a GitHub Release with only
these application assets:

- `snap-regex-desktop.exe` — the directly downloadable portable executable from
  `src-tauri\target\release\snap-regex-desktop.exe`.
- `snap-regex-desktop.zip` — a ZIP containing that executable, created in `src-tauri\target\release`.

The GitHub Release assets are built application files, not a copy of the repository source code. Download the
`.exe` to run it directly, or extract the ZIP and run the executable inside it.

The release can be downloaded from the repository's **Releases** page or through its asset URLs after the
workflow completes:

```text
https://github.com/geloquan/snap-regex/releases/tag/v0.1
```

The desktop application does not include the Laravel Rust API. The API must be built and started separately,
and `VITE_API_URL` must point to that running service.
