# Folio

[Compare Folio with Notion](docs/Parity.md) · [Explore the local workflows](docs/Features.md)

**A local-first Notion alternative for Apple silicon Macs.** Write notes, organise projects, search attachments and ask questions about your work. Your workspace lives in SQLite and ordinary files on your Mac. There’s no Folio account, subscription or hosted block quota.

[Download Folio for Mac](https://github.com/crabclawai-coder/folio/releases/latest) · [Build from source](docs/Development.md) · [Import a Notion export](docs/Verification.md) · [Connect Codex](docs/Codex.md)

![A fictional launch plan in the Folio editor](docs/images/editor.png)

**New in 1.17** · Choose **Folio → Check for Updates…** or find it under **Settings**. Folio contacts GitHub on request, checks the release signature and offers a compatible patch or the full app. Choose **Install and restart** when ready. Folio saves open pages and keeps the previous app for recovery.

## Choose your download

| Installed version | Apple silicon Mac download |
| --- | --- |
| New user, custom build or other version | [Full Folio 1.17.0 app](https://github.com/crabclawai-coder/folio/releases/download/v1.17.0/Folio-1.17.0-mac-arm64.zip) |
| Official 1.16.0 | [3.6 MB patch](https://github.com/crabclawai-coder/folio/releases/download/v1.17.0/Folio-Patch-1.16.0-to-1.17.0-mac-arm64.zip) |
| Official 1.14.0 | [4.2 MB patch](https://github.com/crabclawai-coder/folio/releases/download/v1.17.0/Folio-Patch-1.14.0-to-1.17.0-mac-arm64.zip) |

### Upgrading from 1.14 or 1.16

1. Quit Folio with **⌘Q**. Allow 700 MB of free space. Unzip the matching patch and open **Update Folio to 1.17.0**.
2. Check the location, click **Update Folio**, then **Show in Finder**.
3. Copy the new **Folio** app with **⌘C**, open **Drag Folio here**, press **⌘V** and choose **Replace**. Reopen Folio from Applications.

These older versions need this manual step once. The update folder in Home contains the original app under **Previous version**. The patch leaves workspaces, local models and the optional Codex bridge alone. Back up notes separately. The app and patches are ad hoc signed and lack Apple notarisation. If macOS prevents installation, see the [source build guide](https://github.com/crabclawai-coder/folio/blob/v1.17.0/docs/Development.md).

## Get started

Download the latest Mac arm64 ZIP from Releases, extract it and move **Folio.app** to the Applications folder in your home directory. This community build is ad hoc signed and has no Apple notarisation. macOS may block a downloaded build. If so, use the [source build instructions](docs/Development.md). The core app runs without Node, Codex or the AI models once packaged.

On a fresh Mac, Folio opens **Welcome to Folio**, its only example page. The screenshots here use fictional projects. Existing workspaces stay intact when you update. Start typing, press **⌘ N** for a new page or open **Templates** to create a project tracker.

| Try this | How |
| --- | --- |
| Write and organise | Type **/** for blocks and **@** to link pages. Add columns, tabs, maths, images, video or a checklist. |
| Find a note | Press **⌘ K** and search for a phrase. Use filters or jump to a block link. |
| Manage a project | Press **⌘ ⌥ N** to create a database. Add properties, formulas, relations, rollups and saved views. |
| See what’s next | Open **My tasks** or **Calendar**. Plan dependencies and move or resize dates on a timeline. |
| Work across windows | Press **⌘ ⇧ N**. Edit a page beside a project board. |
| Collect research | Copy a link or a passage and press **⌘ ⌥ V**. Extract text from images and PDFs on your Mac. |
| Recover work | Open version history or the Bin. Use Settings to export a complete ZIP or an offline HTML library. |

## Optional AI and integrations

- **Glimmer** runs a local language model on demand. Press **⌘ J** to work with selected notes and files. Preview database autofill before accepting changes.
- **Whisper** transcribes meetings and imported recordings locally. With everyone’s consent, you can record the microphone and optionally include Mac playback on macOS 14.2 or later. Review the transcript and source labels before saving.
- **Codex** can use the 102-tool MCP server to search, read, create and edit local records even when the window is closed. Try “Use Folio to list my overdue tasks with links.”
- **Web Clipper** offers an optional browser button for reviewing clips.

See [installation and model requirements](docs/Development.md), [the full feature guide](docs/Features.md) and [the MCP reference](docs/Codex.md).

## Your workspace

Back up your work under **Settings**. ZIPs and HTML exports contain readable content. Keep a separate copy on a protected drive. [Recovery guide](docs/Recovery.md)

Folio is for one Mac user. It supports local imports and exports. Hosted sharing, multi-user collaboration, live Notion synchronisation, browser embeds and hosted agents are outside its scope. Formatting and formulas can differ after conversion. Connecting a cloud assistant makes the content you request available in that session. Use the optional local assistant for on-device processing.

## Development and licence

Built with TypeScript, Electron, React, BlockNote and SQLite. Run `npm ci` and `npm run check` on a development Mac. Please use synthetic data when reporting bugs. Do not upload workspaces, private exports or credentials.

Released under GPL-3.0-only. See LICENSE and NOTICE.txt. Folio is an independent project, unaffiliated with Notion. Optional third-party models are downloaded separately and have their own terms.
