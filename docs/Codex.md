# Use Folio with Codex

After [installing the bridge](Development.md), the local server is registered as **folio** for this Mac user. Its 102 tools and page resources are available to Codex independently of the Folio window. The personal skill is installed at `~/.agents/skills/folio/SKILL.md`.

## Everyday requests

- “Use Folio to show me overdue tasks and their owners. Include links.”
- “Use Folio to list open checklist items mentioning the launch.”
- “Open Welcome to Folio in a new Folio window.”
- “Use Folio to find the tasks waiting on other work. Trace their dependencies and link to the blocking rows.”
- “Show the exact paragraph in Folio and the previous version of that passage.”
- “Use Folio to turn these notes into a project brief under this page.”
- “Use Folio to compare the two latest versions and explain what changed.”
- “Use Folio to attach this file to the meeting note and check the saved copy.”

Give Codex a **Copy link** address from a page menu to disambiguate similar names. An original Notion address can also identify its local copy when you explicitly ask for Folio. For a linked database, specify the saved view when its filtering matters. A bare request to edit online Notion remains a separate operation.

If a conversation started before installation, start a fresh Codex chat for tool discovery or use the command line below. A connection in Codex on this Mac does not make the server available to unrelated web or mobile clients.

For dates mentioned in text, use `list_date_mentions` or enable `include_date_mentions` in `calendar_list_events`. The latter uses the date as written in the source time zone. Select the exact date with its block, zero-based ordinal and link in `at`, together with the current `expected_revision`. Give `remind_at` a full ISO timestamp including its offset for a local Inbox alert. Sending `null` dismisses that alert while keeping the date. A page reminder and any number of inline reminders can coexist.

Use `open_in_folio` to show a page, saved view or paragraph on this Mac. The default opens a tab. Choose `window` for a separate window or `current` to navigate the active one. A preview checks the local target without launching the app. Opening a page can add it to Recently visited.

## Terminal

```sh
folio
folio status
folio search "Welcome to Folio"
folio tools
folio tools update_page
printf '%s' '{"state":"open","limit":10}' | folio call list_checklist_items
printf '%s' '{"source":"databases","limit":20}' | folio call list_pages
printf '%s' '{}' | folio call workspace_health
```

Use real page and file IDs from the results in place of the example names below. Quote paths with spaces.

```sh
folio fetch PAGE_ID
folio open PAGE_ID
folio attach PAGE_ID "/absolute/path/to/a/file.pdf"
folio save FILE_ID "/absolute/path/to/a/new-copy.pdf"
```

`folio attach` gets the revision, hashes the selected file, uploads it in chunks and checks the returned digest. Its limit is 256 MiB. `folio save` verifies the entire file before publishing a new copy, and refuses an existing destination. Use **Save a copy** in Folio on volumes that lack hard link support.

## Connection details

The [Codex MCP configuration](https://developers.openai.com/codex/mcp/) starts a local Node process over standard input and output. The installed server is `~/Library/Application Support/Folio/Bridge/folio-mcp.cjs`. The command resolves to `~/.local/bin/folio`. The [personal skill](https://developers.openai.com/codex/skills/) gives Codex the right names and editing workflow.

No web server, public tunnel, Notion token or Notion subscription is required. An online Notion connection is independent. Glimmer uses a local loopback service only while answering. The MCP server can read and write this workspace with the permissions of your macOS user. Like any assistant context, returned excerpts may be processed by the model or service you use. Keep sensitive material within the in-app **Ask Glimmer** flow if it must stay on the Mac.

The resource `folio://workspace` lists top-level pages. `folio://page/{id}` exposes page content as Markdown. For the complete schema and all arguments of a particular tool, use `folio tools TOOL_NAME`.

| Purpose | Tools |
| --- | --- |
| Identity and context | `get_self`, `get_tool_access`, `get_context` |
| Knowledge and reviews | `get_wiki`, `set_page_verification` |
| Sidebar | `get_sidebar_tabs`, `update_sidebar_tabs` |
| Discovery | `open_in_folio`, `search`, `fetch`, `list_pages`, `list_page_backlinks`, `list_blocks` |
| Page decoration | `list_page_art` |
| Pages and blocks | `create_pages`, `update_page`, `edit_block`, `edit_passage`, `move_block`, `insert_linked_block`, `move_pages`, `duplicate_page`, `update_page_favorites`, `delete_pages`, `restore_pages` |
| Databases | `create_database`, `query_data_sources`, `update_data_source`, `set_relation_pair`, `create_view`, `update_view`, `preview_formula`, `reorder_rows`, `preview_row_import`, `import_rows` |
| Reviewed text replacement | `preview_replace`, `replace_text` |
| Reports and actions | `read_report`, `preview_button`, `run_button`, `set_database_rules` |
| Recurring templates | `list_template_schedules`, `set_template_schedule` |
| Database templates | `list_database_templates`, `set_default_template`, `use_database_template` |
| Forms | `get_form`, `submit_form` |
| Comments | `get_comments`, `create_comment`, `create_suggested_edit`, `update_comment` |
| Versions | `get_version_changes`, `view_version`, `restore_version` |
| Sprint planning | `get_sprint_plan`, `edit_sprint` |
| Work lists | `list_checklist_items`, `list_tasks`, `configure_task_links`, `get_task_plan` |
| Dates and reminders | `list_date_mentions`, `set_date_mention`, `list_reminders` |
| Calendar | `calendar_list_calendars`, `calendar_list_events`, `calendar_create_event`, `calendar_update_events`, `calendar_cancel_events` |
| Meeting notes | `list_meeting_databases`, `convert_to_meetings_database`, `set_default_meeting_database`, `create_meeting_note`, `query_meeting_notes`, `link_meeting_note_to_calendar_event` |
| File folders | `create_folder`, `get_folder`, `update_folder` |
| Files | `create_attachment`, `create_file_upload`, `upload_file_part`, `complete_file_upload`, `cancel_file_upload`, `list_attachments`, `get_file_content`, `extract_attachment_text`, `create_web_clip` |
| Writing skills | `get_enabled_skills`, `download_skill`, `upload_skill`, `convert_page_to_skill`, `update_skill_settings` |
| Database autofill | `preview_autofill`, `apply_autofill` |
| On-device AI | `preview_local_context`, `ask_local_ai`, `transcribe_attachment`, `list_chats`, `save_chat` |
| Recovery | `workspace_health`, `backup_workspace`, `export_library` |

## Reviewing autofill

Use `preview_autofill` to ask Glimmer for proposed values for up to eight rows of one database. Include `database`, the database’s `expected_revision`, the target `property` and `rows` with each row’s `id` and `expected_revision`. The optional `settings` object has a `task` and an `instruction`. Available tasks are `summary`, `actions`, `translate`, `custom` and `categorise`. For a translation the instruction names the target language. Choose `categorise` for select, multi-select or status.

For an approved change, use `apply_autofill` with the same database, property and revision, and `edits` containing only accepted IDs, revisions and values. Existing contents need `replace_existing` on both requests. Review the possible change rules in the proposal. A stale row or invalid option cancels the whole edit. Open the Folio app to keep the review entirely on the Mac.

## Finding the right record

- `search` accepts a quoted phrase, title-only search, favourites, a parent scope, author, content type and an edit window. Use `list_blocks` to find the matching passage in a page, then `fetch` with its block link.
- Use `get_wiki` without a page ID to find wikis and individually reviewed pages. Pass the wiki home ID to read its contents. Filter `search` or `get_wiki` by `verification`. Verify a page only at the owner’s request, after reading the latest revision.
- Pass the full `folio://page/ID?v=VIEW` address from a database `fetch` in `page_ids` to target a saved view. `preview_local_context` returns private excerpts without invoking Glimmer. `ask_local_ai` runs on this Mac. Use page IDs for whole documents and database summaries. Omit `search_workspace` to keep the scope to chosen inputs. A saved view respects its filters and visible columns. Links and formulas in those columns can include information from related pages.
- Folio writing skills are prompt pages. `get_enabled_skills` lists only those enabled for connected clients. `download_skill` returns the selected text and requires its current revision. With an explicit request, pass the chosen ID and revision in `skill` to `ask_local_ai`. A writing brief can guide the answer. It grants no authority to access other sources or carry out tasks.
- Use a block link from `list_blocks` or pass `block_id` to scope `get_comments`, `create_comment` or `create_suggested_edit` to a passage. Include a unique quote within that block for a suggestion. If the passage changed, fetch again before proposing another edit.
- For spreadsheet data use `preview_row_import` first. Inspect column destinations, proposed new properties, duplicates, skipped columns and errors. Submit the same data with `preview_id` and `expected_revision` to `import_rows` for an authorised import. Read back the added rows.
- A database `fetch` includes `db.layout` when customised. To change presentation use `update_data_source` with a complete `layout` containing ordered property names in `pinned`, `primary`, `hidden` and named `sections`. A section takes `title`, `fields`, `panel` and `collapsed`. Set `hideEmpty` to the field names to suppress when blank. Omitted fields appear in the main group. A null layout resets the presentation.
- To create a row template, pass `template: true` on a page under the database in `create_pages`. Use `list_database_templates`, then `fetch` the chosen template before `use_database_template`. Supply `expected_revision` for the database and `template_revision` for the template. The optional `existing` object takes the ID and revision of an empty row. Ordinary `create_pages` calls bypass template defaults.
- For a form, supply the database ID and the form view ID to `get_form`. Supply proposed answers in `properties` to reveal conditional questions. Use `submit_form` for a requested submission with its title and current revision. Each successful submission creates a row.
- `query_data_sources` respects a saved view and its filters. A copied view URL can specify the view. Rows can be identified by page ID or URL. Use `preview_formula` to test a calculation without editing the schema.
- `list_tasks` can find blocked, unblocked or blocking tasks. `get_task_plan` traces prerequisites. `list_checklist_items` covers checkboxes in notes separately.
- `get_version_changes` can list versions or compare two revisions. Zero and negative revision numbers identify read-only source snapshots where available. They cannot be restored over a current page.

## Editing safely

1. Search, then fetch the intended page. For long pages, follow `next_offset`. Use `include_blocks` when editing one block.
2. Pass the current `rev` as `expected_revision`. For row edits, use the row revision. Schema changes require the database revision.
3. The default Markdown update appends. To preserve formatting, prefer a block edit or an unambiguous quote in one text span. A full body replacement is explicit.
4. Re-fetch after a change. When a revision conflict occurs, inspect the newer page first. The desktop offers a separate recovery copy.
5. Page removal and cancellation of a local event move content to the Bin. Nothing invites participants or contacts another service.

`create_web_clip` creates a local bookmark or page from a supplied address and text. It makes no web request. For a database destination, specify an existing URL field and the database revision to populate the field.

Use `extract_attachment_text` on a selected file for paginated text with warnings for OCR or partial results. `ask_local_ai` accepts `page_ids` and `file_ids` together. Its references identify the page or the attachment. Sending this output to Codex puts the returned excerpts or answer in the session.

Files passed through the MCP protocol use IDs and base64 chunks. Multipart uploads belong to a single connection, expire after 20 minutes, and are attached only at completion. The command-line wrapper keeps that connection open. A `backup_workspace` call with `include_files` set to `true` makes a verified folder backup in the private Backups directory.
