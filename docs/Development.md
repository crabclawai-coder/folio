# Build Folio and connect optional tools

## Mac build

Use Apple silicon on macOS 13 or newer for the core app. Install the Xcode Command Line Tools and use a current Node 26 with npm. The installer needs Python 3.11 or newer. The following example uses Homebrew, Python 3.12 and a new checkout. Run the developer tools command separately if needed and finish its system prompt before building.

```sh
xcode-select --install
```

```sh
brew install node python@3.12
git clone https://github.com/crabclawai-coder/folio.git
cd folio
npm ci
npm run check
npm run package
python3.12 scripts/install-local.py
open "$HOME/Applications/Folio.app"
```

Quit Folio before installing an update. The installer checks the application identifier, preserves a previous build and installs a local command and bridge. The core workspace stays in your user Library. Build products are in `out`. For development, run `FOLIO_HOME="$(mktemp -d)" npm start` to use an empty sandbox. Add `FOLIO_WELCOME=1` for the first-run page.

## Codex and MCP

Install Codex separately and sign in to your own account. From the built source directory, register the local server, CLI and skill without replacing the desktop app.

```sh
python3.12 scripts/install-local.py --bridge-only --configure-codex
~/.local/bin/folio status
CODEX_BIN="$(command -v codex)" node scripts/check-codex.mjs --skill
```

The last check requires the Codex CLI. In the desktop app, start a fresh Codex conversation and try “Use Folio to find Welcome to Folio”. The MCP server runs over standard input and output. It has read and write access to your local Folio workspace. Content requested through Codex enters that session. [Tool list and examples](Codex.md)

## Glimmer on Apple silicon

Folio works without a model. For optional AI, use macOS 26 or newer on Apple silicon. The 30B Metal INT4 text model is about 16.24 GB. Allow at least 22 GiB of free storage. A Mac with 64 GB unified memory is the tested configuration. Actual requirements vary with context length. Check [Meta’s release](https://github.com/meta-models/muse-inference/releases/tag/v0.1.0rc5) and [model terms](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-ExecuTorch) first.

From the source folder with Node and Python 3.12 available, run the following commands. Installation needs internet access. The installer creates a separate Python environment, downloads the pinned Muse wheel and model, checks SHA-256 and installs Pi locally. It refuses to replace an existing installation.

```sh
brew install uv
python3.12 scripts/install-glimmer.py
~/.local/share/folio-glimmer/bin/glimmer-status
```

An existing exact Metal INT4 text checkpoint can be supplied with `--model /path/to/model.pte`. It is copied and validated. Python and Node must stay installed. Reopen Folio and press **⌘ J**. Choose **Chat only** and ask a short question, then try **This page** with a test note. Look for numbered references. [Using local AI](Recovery.md)

The launcher starts Meta Muse Inference 0.1.0rc5 with a 65,536-token context and Pi 1.10.0 in chat-only mode. It restricts outbound connections to the localhost endpoint on port 18766 and disables tool access and Pi session storage. It uses the macOS sandbox-exec utility and a single session lock. If the port is occupied, finish the existing session first. A stopped model between questions is expected. The Folio build does not install coding or browser agents.

## Speech recognition

For optional local transcription, install the command line developer tools, then run the following in your source folder.

```sh
brew install ffmpeg cmake
python3.12 scripts/install-transcription.py
```

This compiles whisper.cpp and downloads the multilingual small model. Use **Meetings → Import recording** to test an audio file you have permission to process.

## Tests

`npm run check` covers TypeScript, unit tests, the build and MCP and CLI round trips. Run `npm run test:desktop` for Electron scenarios. Run `node tests/welcome.mjs` for first launch and restart. `npm run test:guide` uses an installed Chrome browser. With the local assistant installed, run `FOLIO_AI=1 node tests/autofill.mjs` to test model output on synthetic rows. `node scripts/check-codex.mjs --isolate --dev` tests Codex writes against a temporary workspace.

## Source map

- `core/store.ts` manages SQLite transactions, search, attachments and history.
- `core/mcp.ts` and `core/cli.ts` expose the local workspace.
- `desktop/` holds Electron, the protocol handlers, clipper and native document reader.
- `ui/` contains the React and BlockNote interface.
- `scripts/` builds the app, guide and optional installations.
