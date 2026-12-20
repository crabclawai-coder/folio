# Backups, recovery and local AI

Open **Settings** with **⌘ ,**. Use **Check data** to check SQLite and the attachments. Use **Show in Finder** to see the live folder. The command `printf '%s' '{}' | folio call workspace_health` also checks for missing links and search index coverage.

## Choose the right copy

| What you need | How to save it | How to recover |
| --- | --- | --- |
| An earlier state of one page | Edits are versioned when they are saved | **••• → Version history**, select the revision, review it, then restore |
| An item moved to the Bin | Keep the page in the **Bin** | Restore its parent first if necessary, then restore the item |
| A quick local checkpoint | **Settings → Take snapshot** | **Recover a saved snapshot → Recover copy** |
| A portable workspace | **Settings → Export ZIP → Export** | **Settings → Import**, then select the intact Folio ZIP |
| A large workspace | **Settings → Back up to folder**, then select a destination | **Recover from folder** and choose the folder containing `Backup.json` |

A snapshot depends on the existing **Files** folder. An independent backup contains the database information, attachments, local revisions, comments, settings and the Bin. A ZIP also includes human-readable Markdown and CSV copies. Use **Back up to folder** for large workspaces. ZIP processing is in memory and limited to 30,000 entries and 1 GiB of uncompressed data. Folder backup checks the attachment hashes and the database and handles one file at a time. Keep **Folio.sqlite**, **Files** and **Backup.json** together.

Restoring into a populated workspace creates a separate **Restored workspace** tree. Existing content and preferences stay in place. The restored pages get new IDs so internal links can point into their own copy. Original Notion addresses continue to identify the first import. Restoring into an empty workspace retains the original IDs and preferences. Use the intact Folio backup for this. Importing its readable files alone will lose the original layouts and links.

A backup contains private information and may include earlier content you have since removed from view. Folio does not add a password or encryption. Use a protected destination for independent copies. The migration archives are on this Mac. They cannot protect against loss of the Mac. There is no scheduled backup or off-device sync.

## Keep a readable offline library

Use **Export → Offline library** to choose an active workspace or a page and all its descendants. Pick a private destination. Open **index.html** in the folder Folio creates. Search by title, body or property text, narrow to a top-level section or a type and follow local links between pages, databases and rows. Use **⌘ K** to focus search and **Esc** to clear the filters.

Keep **Pages**, **Files** and **index.html** together. The index includes searchable text and properties, even for columns hidden by a view. Ordinary links to websites still need the internet. Page references outside an exported section appear as text. The library excludes templates, comments, earlier revisions and the Bin. Keep the separate ZIP or folder backup for restoring an editable workspace.

## Exporting a page

Use **⌘ ⇧ E** on an open page. Markdown retains readable text and links. The offline HTML option can include stored files and is suitable for viewing a page away from the app. Links to other local pages still require Folio. PDF captures the displayed view. A database CSV includes all its rows. Export a meeting or an event to an iCalendar file to move its dates. Review every export before sharing, particularly hidden database fields, linked data, the Bin and private attachments.

For later manual imports, **Settings → Import** accepts Markdown, CSV, plain text, HTML and compatible ZIPs. [Notion’s Markdown and CSV export](https://www.notion.com/help/export-your-content) can carry pages, files and tables. It cannot reliably recreate the original saved views or every property type. The initial migration used a richer direct capture through the connected account. Further imports are separate copies.

## Where everything lives

The private working location is `~/Library/Application Support/Folio`. Use **⇧ ⌘ G** in Finder to go to a path.

| Location | Purpose |
| --- | --- |
| `Workspace/workspace.sqlite` | Pages, properties, history, comments, search and settings |
| `Workspace/Files` | Attachment bytes stored by SHA-256 digest |
| `Workspace/Backups` | Local snapshots and workspace archives |
| `Bridge` | Bundled Codex server and Terminal client |
| `Speech` | On-device transcription executable and speech model |
| `Previous builds` | Previous versions of the Mac application bundle |
| `~/Applications/Folio.app` | Installed application |
| `~/.local/share/folio-glimmer` | Separate local language model and runtime |

Files under **Workspace** belong together. Copying the live SQLite file on its own can lose recent writes held in the write-ahead log. Use the backup commands. Keep the originals and the backups outside public repositories and public file shares. The backup contains your pages and files. It does not bundle the application, Codex configuration, or either model runtime.

## Glimmer

**⌘ J** opens **Ask Glimmer**. Use the current page, search the workspace, or choose **Chat only**. Click the paperclip to specify up to eight sources including four files. Use **Choose sources** to review or change them. A change of context starts a separate set of follow-up prompts. Selecting text can narrow the question. Glimmer receives a limited set of excerpts, so follow its citations and verify important claims against the originals. Saving or inserting a result is a separate action.

**Save page** keeps one answer and its source links. **Save chat** keeps the questions, answers and references in a local editable page under **Chat**. Open that page, choose **Ask Glimmer** with **This page** selected and ask a follow-up. **Add to chat** appends it. The chat page is part of local search, export and backup. Unsaved conversations are not added to the workspace.

Install the optional model using the [Glimmer setup guide](Development.md). The chat process runs locally on port `18766` with browser, shell and file tools disabled. It starts on demand and releases the model after replying. There is a 15-minute time limit. Run `~/.local/share/folio-glimmer/bin/glimmer-status` to check the port. An idle port between questions is normal.

## Whisper

**Meetings → Import recording** lets you choose an existing file. **Transcribe locally** uses [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and the multilingual small model. English and automatic language detection are available. The speech engine reads a temporary local audio conversion. On completion or a handled error Folio removes those temporary files. Your imported recording remains attached to the note. There is no continuous listening or cloud transcription.

Use supported audio or video up to two hours, subject to the 512 MiB app attachment limit and a 14-minute processing limit. The Mac installation uses `/opt/homebrew/bin/ffmpeg`. The Terminal and MCP upload limit is 256 MiB. If processing fails, check available storage, audio format and model availability. Keep the recording until you have reviewed the transcript.

## If access stops working

1. Open **Settings → Check data**. If there are issues, keep all existing files and backups in place.
2. Run `~/.local/bin/folio status` to check whether the local bridge can see the same workspace. A fresh Codex chat picks up the registered tool set. See [Codex and Terminal](Codex.md).
3. For installation repair or a new Mac, see [Build and maintenance](Development.md). Test recovery in a separate directory first. Avoid replacing a working copy with an older version.
