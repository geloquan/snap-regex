<div align="center">

# Snap Regex

**Paste a chatbot's response, pick a project root, and apply its changes. No per-edit copy-paste.**

![Rust](https://img.shields.io/badge/Rust-000000?style=flat&logo=rust&logoColor=white)
![Laravel](https://img.shields.io/badge/Laravel-FF2D20?style=flat&logo=laravel&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri%20v2-24C8DB?style=flat&logo=tauri&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL%2017-4169E1?style=flat&logo=postgresql&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows-0078D6?style=flat&logo=windows&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)
![Status](https://img.shields.io/badge/status-0.1-blue)
![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)

</div>

---

## Overview

When you ask a browser chatbot (ChatGPT, Claude, and others) to change a large file, you usually end up doing the
tedious part yourself. You have to tell it to answer in find/replace format, then copy each replacement one by one and
paste it into the right place.

Snap Regex removes that step. Copy the chatbot's whole response, explanation included, and paste it into Snap Regex.
Tell it which project root to change, review the diff, and apply.

## The Workflow

**Before**

1. Make large changes to a file (for example, adjusting card orientation).
2. Copy the whole file.
3. Paste it into a browser chatbot.
4. The chatbot responds.
5. Explicitly instruct it to answer in find/replace format.
6. Copy and paste each edit individually.

**With Snap Regex**

1. Make large changes to a file.
2. Copy the whole file.
3. Paste it into a browser chatbot.
4. The chatbot responds.
5. Copy the response, including its explanation.
6. Open Snap Regex.
7. Paste the response into **LLM response**.
8. Enter the target in **Project root**.
9. Click **Proceed**.
10. Review the diffs.
11. Click **Apply**.
12. Snap Regex updates the files.

```mermaid
flowchart LR
  subgraph Input
    A[LLM response]
    B[Project root]
  end
  C[Parse edits]
  D[Match in target]
  E[Show diffs]
  F[Apply changes]
  A --> C
  B --> D
  C --> D
  D --> E
  E -- Yes --> F
```

## Features

- **Paste the whole response**: explanation and edits together. Snap Regex pulls out the edits and ignores the prose.
- **Project root target**: traverse the project root and apply edits to files under it.
- **Git-aware traversal**: the root project's `.gitignore` controls which files are discovered; `.gitignore` itself remains editable.
- **Diff preview**: see every change before it is written.
- **One-click apply**: all edits are written in one action, not one paste at a time.
- **Regex mode**: use regex patterns for matching when exact text isn't enough.
- **Safety guardrails**: validated paths, safe regex handling, and operations confined to the target you chose.
- **Native desktop app**: a Windows app with native file dialogs, built with Tauri v2.

## Tech Stack

| Layer             | Technology                      |
|-------------------|---------------------------------|
| Language          | Rust 1.99                       |
| Backend Framework | Laravel Rust 0.4                |
| Web Server        | Axum + Tokio (via Laravel Rust) |
| Desktop Shell     | Tauri v2                        |
| Frontend          | React + TypeScript + Vite       |
| Database          | PostgreSQL 17                   |

## How It Works

Snap Regex is two pieces that work together:

- **Laravel Rust API**: serves stateless JSON endpoints under `/api`; the desktop frontend communicates with it over
  HTTP.
- **Tauri v2 shell**: opens the React UI in a native window using the operating system's WebView. The frontend calls the
  Laravel Rust API over HTTP.

Neither piece needs a Node or PHP runtime at run time. Node is only used to build the React frontend.

## Getting Started

### Prerequisites

- Rust toolchain (1.99)
- PostgreSQL 17, running locally with a database named `laravel`
- Tauri v2 prerequisites for Windows (WebView2 and MSVC build tools)
- Node.js and a package manager, for building the React frontend at development time only

### Setup

```bash
cp .env.example .env
# set APP_KEY, check DATABASE_URL, and set VITE_API_URL if the API is not on localhost:8000
```

### Development

```bash
# Start the API, queue worker, frontend, and Tauri desktop shell
npm run dev

# Or start only the Laravel Rust API
laravel serve
```

### Build the executable

```bash
npm run tauri:build
```

The installer and executable are written to `src-tauri/target/release/`. The Laravel Rust API is a separate process and
must be deployed and running at `VITE_API_URL` (default: `http://localhost:8000`).

### Download v0.1 for Windows

The first release is tagged `v0.1`. GitHub Actions publishes a directly downloadable executable and a ZIP archive
on the [v0.1 release page](https://github.com/geloquan/snap-regex/releases/tag/v0.1):

- `snap-regex-desktop.exe` — portable executable from `src-tauri/target/release/`.
- `snap-regex-desktop.zip` — ZIP containing that executable.

See [`docs/BUILD.md`](docs/BUILD.md) for the exact build and release commands.

## Safety

- Paths are validated and confined to the target you selected, so edits can't reach outside it.
- Regex patterns are handled safely to avoid pathological matching.
- Edits that match nothing, or match more than once, are reported instead of being silently skipped or applied blindly.
- Nothing is written until you click **Apply**.
- The desktop app asks for in-app consent before enabling project-root selection. Drag-and-drop and the native
  picker provide the selected path; file contents are not uploaded by the picker.
- Administrator elevation is not required for normal user files. Windows still controls access to protected locations,
  which may require separate operating-system permissions.

## License

MIT
