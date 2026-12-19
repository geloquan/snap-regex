<div align="center">

# EditBridge

**Paste a chatbot's response, pick a file or folder, and apply its changes. No per-edit copy-paste.**

![Rust](https://img.shields.io/badge/Rust-000000?style=flat&logo=rust&logoColor=white)
![Laravel](https://img.shields.io/badge/Laravel-FF2D20?style=flat&logo=laravel&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri%20v2-24C8DB?style=flat&logo=tauri&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB)
![Inertia.js](https://img.shields.io/badge/Inertia.js-9553E9?style=flat&logo=inertia&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL%2017-4169E1?style=flat&logo=postgresql&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows-0078D6?style=flat&logo=windows&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)
![Status](https://img.shields.io/badge/status-0.1-blue)
![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)

</div>

---

## Overview

When you ask a browser chatbot (ChatGPT, Claude, and others) to change a large file, you usually end up doing the tedious part yourself. You have to tell it to answer in find/replace format, then copy each replacement one by one and paste it into the right place.

EditBridge removes that step. Copy the chatbot's whole response, explanation included, and paste it into EditBridge. Tell it which file or directory to change, review the diff, and apply.

## The Workflow

**Before**

1. Make large changes to a file (for example, adjusting card orientation).
2. Copy the whole file.
3. Paste it into a browser chatbot.
4. The chatbot responds.
5. Explicitly instruct it to answer in find/replace format.
6. Copy and paste each edit individually.

**With EditBridge**

1. Make large changes to a file.
2. Copy the whole file.
3. Paste it into a browser chatbot.
4. The chatbot responds.
5. Copy the response, including its explanation.
6. Open EditBridge.
7. Paste the response into **LLM response**.
8. Enter the target in **What dir/file?**.
9. Click **Proceed**.
10. Review the diffs.
11. Click **Apply**.
12. EditBridge updates the files.

```mermaid
flowchart LR
    subgraph Input
        A[LLM response]
        B[Target dir/file]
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

- **Paste the whole response**: explanation and edits together. EditBridge pulls out the edits and ignores the prose.
- **File or directory target**: apply edits to one file, or traverse a directory and apply them across it.
- **Diff preview**: see every change before it is written.
- **One-click apply**: all edits are written in one action, not one paste at a time.
- **Regex mode**: use regex patterns for matching when exact text isn't enough.
- **Safety guardrails**: validated paths, safe regex handling, and operations confined to the target you chose.
- **Native desktop app**: a Windows app with native file dialogs, built with Tauri v2.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Language | Rust 1.100.1 |
| Backend Framework | Laravel (Rust) 0.1 |
| Web Server | Axum + Tokio (via Laravel Rust) |
| Desktop Shell | Tauri v2 |
| Frontend | React with Inertia.js (`inertia-laravel-rust` 0.1.1) |
| Database | PostgreSQL 17 |

## How It Works

EditBridge is two pieces that work together:

- **Laravel Rust backend**: serves the app and does the work of parsing edits, matching them against the target, building diffs, and writing files. It also serves the React and Inertia.js UI, and stores edit batches and history in PostgreSQL.
- **Tauri v2 shell**: opens the UI in a native window using the operating system's WebView, so there is no bundled browser engine, and provides native file and folder dialogs.

Neither piece needs a Node or PHP runtime at run time. Node is only used to build the React frontend.

## Getting Started

### Prerequisites

- Rust toolchain (1.100.1)
- PostgreSQL 17, running locally with a database named `laravel`
- Tauri v2 prerequisites for Windows (WebView2 and MSVC build tools)
- Node.js and a package manager, for building the React frontend at development time only

### Setup

```bash
cp .env.example .env
# set APP_KEY and check DATABASE_URL
```

### Development

```bash
# Start the Laravel Rust backend
laravel serve

# In a second terminal, start the Tauri shell
cargo tauri dev
```

### Build the executable

```bash
cargo tauri build
```

The installer and executable are written to `src-tauri/target/release/`.

## Safety

- Paths are validated and confined to the target you selected, so edits can't reach outside it.
- Regex patterns are handled safely to avoid pathological matching.
- Edits that match nothing, or match more than once, are reported instead of being silently skipped or applied blindly.
- Nothing is written until you click **Apply**.

## License

MIT
