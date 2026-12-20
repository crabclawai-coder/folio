import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  protocol,
  session,
  Menu,
  clipboard,
  Notification,
  nativeTheme,
  systemPreferences,
  net,
  type MenuItemConstructorOptions,
} from 'electron'
import { checkRelease, choose, recheck, stageUpdate, replaceApp, type Release, type Staged } from './updates'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  statSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  constants,
} from 'node:fs'
import { clipId, clipboardClip, queuedClips, readClip, releaseClip, saveClip } from '../core/clips'
import { connectClipper, clipperLocation } from './clipperSetup'
import { Workspace, fileUrl } from '../core/store'
import { createFolder, folderView, updateFolder } from '../core/fileFolders'
import { saveMeeting, setMeetingDefault, setupMeetingDatabase } from '../core/meetings'
import { parseLaunch } from '../core/launch'
import { previewRows, importRows } from '../core/spreadsheet'
import { submitForm } from '../core/forms'
import { readDocument } from '../core/documents'
import { saveChat } from '../core/chats'
import { checkAlerts, reminderAlerts } from '../core/alerts'
import { schedules, setSchedule, runDue } from '../core/repeat'
import { readSprints, editSprint } from '../core/sprints'
import { startAudio, pauseAudio, endAudio } from './output'
import { runButton } from '../core/actions'
import { applyFill, previewFill } from '../core/autofillRunner'
import { askGlimmer, previewGlimmer, glimmerAvailable, cancelGlimmer } from '../core/glimmer'
import { blocksText, parseMarkdown } from '../core/blocks'
import {
  importFiles,
  portable,
  csvRows,
  mediaType,
  restoreSnapshot,
  backupFolder,
  restoreFolder,
} from '../core/transfer'
import { isLocalFile, isPageLink, linkedUrl } from '../core/types'
import { exportLibrary } from '../core/library'
import { exportHtml } from '../core/offline'
import { speechAvailable, transcribe, cancelSpeech } from '../core/speech'
import { createEvents, exportCalendar, importCalendar } from '../core/calendar'

process.umask(0o077)
app.setName('Folio')
if (process.env.FOLIO_HOME) {
  const profile = join(process.env.FOLIO_HOME, 'Profile')
  mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
}
protocol.registerSchemesAsPrivileged([
  { scheme: 'folio-app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  {
    scheme: 'folio-asset',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
])
let db: Workspace
type WindowState = { ready: boolean; pending?: string; closing?: string; approved?: boolean }
const windows = new Map<BrowserWindow, WindowState>()
let last: BrowserWindow | undefined
let pending: string | undefined
let quitting = false,
  approvedQuit = false,
  sequence = 0
let glimmerWindow: BrowserWindow | undefined, speechWindow: BrowserWindow | undefined
const start = 'folio-app://ui/index.html'
const captureRequests = new Map<number, number>()
function allowMic(contents: Electron.WebContents | null) {
  return !!contents && contents.getURL() === start && (captureRequests.get(contents.id) || 0) > Date.now()
}
function currentWindow(): BrowserWindow | undefined {
  const current = BrowserWindow.getFocusedWindow()
  if (current && windows.has(current)) return current
  return last && windows.has(last) ? last : [...windows.keys()].at(-1)
}
function deliver(win: BrowserWindow | undefined, event: string, value?: string) {
  if (win && windows.has(win) && !win.isDestroyed() && !win.webContents.isCrashed())
    win.webContents.send('folio:event', event, value)
}
const send = (event: string, value?: string) => deliver(currentWindow(), event, value)
function openLink(href: string, win = currentWindow()) {
  const request = parseLaunch(href)
  if (!request && !clipId(href)) return
  if (request) href = request.url
  if (quitting) return
  if (!win) {
    if (app.isReady() && db && !quitting) createWindow(href)
    else pending = href
    return
  }
  if (request?.destination === 'window') {
    createWindow(href)
    return
  }
  const state = windows.get(win)
  if (!state) return
  if (!state.ready) state.pending = href
  else if (clipId(href)) deliver(win, 'reviewClip', clipId(href))
  else deliver(win, request?.destination === 'tab' ? 'linkedTab' : 'open', href)
  win.show()
  win.focus()
}
// Each editor flushes independently. Do not close any window during Quit if
// one still has a conflicting draft. Tokens reject late replies after cancellation.
function requestClose(win: BrowserWindow, state: WindowState) {
  if (state.closing || state.approved) return
  if (!state.ready || win.webContents.isCrashed()) {
    state.approved = true
    return
  }
  state.closing = String(++sequence)
  deliver(win, 'beforeClose', state.closing)
}
let release: Release | undefined, staged: Staged | undefined, transfer: AbortController | undefined
let installOnQuit = false
const installedApp = () => join(process.execPath, '../../..')
function updateStatus() {
  const current = app.getVersion()
  const asset = release && choose(release, current)
  return {
    current,
    latest: release?.version,
    notes: release?.notes,
    size: asset?.size,
    patch: asset?.name.startsWith('Folio-Patch-'),
    ready: staged?.target,
    downloading: !!transfer,
    packaged: app.isPackaged,
  }
}
function finishQuit() {
  if (!quitting || approvedQuit || [...windows.values()].some((v) => !v.approved)) return
  if (installOnQuit && staged) {
    installOnQuit = false
    const update = staged
    try {
      replaceApp(installedApp(), update, () => app.relaunch({ execPath: process.execPath, args: [] }))
      staged = undefined
    } catch {
      quitting = false
      for (const [win, state] of windows) {
        state.approved = false
        state.closing = undefined
        deliver(win, 'closeAborted')
      }
      const manual = existsSync(update.bundle)
      dialog.showErrorBox(
        'Folio could not switch versions',
        manual
          ? 'Quit Folio and move the verified app from Finder into Applications.'
          : 'Check your Applications folder and the previous version in ' + update.directory,
      )
      shell.showItemInFolder(manual ? update.bundle : update.directory)
      return
    }
  }
  approvedQuit = true
  setImmediate(() => app.quit())
}
function closeDecision(win: BrowserWindow, token: string, allowed: boolean) {
  const state = windows.get(win)
  if (!state || !token || token !== state.closing) return false
  state.closing = undefined
  if (!allowed) {
    for (const [w, s] of windows) {
      if (!quitting && win !== w) continue
      s.approved = false
      s.closing = undefined
      deliver(w, 'closeAborted')
    }
    quitting = false
    installOnQuit = false
    win.show()
    win.focus()
    return false
  }
  state.approved = true
  if (quitting) finishQuit()
  else
    setImmediate(() => {
      if (windows.get(win)?.approved && !quitting) win.close()
    })
  return true
}
app.on('open-url', (e, href) => {
  e.preventDefault()
  openLink(href)
})
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', (_e, argv) => {
  if (!argv.some((a) => parseLaunch(a) || clipId(a)) && !currentWindow() && db && !quitting) createWindow()
  currentWindow()?.show()
  currentWindow()?.focus()
  for (const a of argv) openLink(a)
})
function installMenus() {
  const command = (label: string, key: string, accelerator?: string): MenuItemConstructorOptions => ({
    label,
    accelerator,
    click: () => send(key),
  })
  const menus: MenuItemConstructorOptions[] = [
    {
      label: 'Folio',
      submenu: [
        { role: 'about' },
        command('Check for Updates…', 'updates'),
        { type: 'separator' },
        command('Settings…', 'settings', 'CmdOrCtrl+,'),
        { type: 'separator' },
        { role: 'services' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        command('New page', 'new', 'CmdOrCtrl+N'),
        {
          label: 'New window',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => {
            if (!quitting) createWindow('home')
          },
        },
        command('New database', 'database', 'CmdOrCtrl+Alt+N'),
        command('New tab', 'tab', 'CmdOrCtrl+T'),
        { type: 'separator' },
        command('Clip from Clipboard…', 'clipboardClip', 'CmdOrCtrl+Alt+V'),
        command('Pending Web Clips…', 'pendingClips'),
        command('Set up Web Clipper…', 'clipSetup'),
        { type: 'separator' },
        command('Import…', 'import'),
        command('Export…', 'export', 'CmdOrCtrl+Shift+E'),
        command('Print…', 'print', 'CmdOrCtrl+P'),
        { type: 'separator' },
        command('Close tab', 'closeTab', 'CmdOrCtrl+W'),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'selectAll' },
        { type: 'separator' },
        command('Search workspace', 'search', 'CmdOrCtrl+K'),
        command('Find in page', 'find', 'CmdOrCtrl+F'),
        command('Find and replace…', 'replace', 'CmdOrCtrl+Alt+F'),
        command('Copy link to block', 'block-link', 'CmdOrCtrl+Alt+C'),
        command('Comment on selection', 'newComment', 'CmdOrCtrl+Shift+M'),
      ],
    },
    {
      label: 'View',
      submenu: [
        command('Home', 'home', 'CmdOrCtrl+Shift+H'),
        command('Toggle sidebar', 'sidebar', 'CmdOrCtrl+\\'),
        command('Ask Glimmer', 'ai', 'CmdOrCtrl+J'),
        command('Previous page', 'back', 'CmdOrCtrl+['),
        command('Next page', 'forward', 'CmdOrCtrl+]'),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      label: 'Help',
      submenu: [
        command('Folio guide', 'guide'),
        {
          label: 'Folio guide and import help',
          click: async () => {
            const path = app.isPackaged
              ? join(process.resourcesPath, 'Folio.html')
              : join(__dirname, '../docs/Folio.html')
            const error = await shell.openPath(path)
            if (error) send('guide')
          },
        },
        command('Keyboard shortcuts', 'shortcuts'),
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(menus))
}
const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 150) || 'Untitled'
async function save(win: BrowserWindow, name: string, data: () => Uint8Array | string | Promise<Uint8Array>) {
  const target = await dialog.showSaveDialog(win!, { defaultPath: safeName(name) })
  if (target.canceled || !target.filePath) return null
  writeFileSync(target.filePath, await data(), { mode: 0o600 })
  return target.filePath
}
async function run(win: BrowserWindow, op: string, a: any) {
  const send = (event: string, value?: string) => deliver(win, event, value)
  switch (op) {
    case 'updateStatus':
      return updateStatus()
    case 'checkUpdates': {
      if (!transfer && !staged) release = await checkRelease()
      return updateStatus()
    }
    case 'cancelUpdate':
      transfer?.abort()
      return true
    case 'downloadUpdate': {
      if (!app.isPackaged || !release || release.version !== a.version || transfer || staged || quitting)
        throw Error('Check for updates again.')
      const current = app.getVersion(),
        asset = choose(release, current, a.full === true)
      if (!asset) throw Error('No new release available.')
      transfer = new AbortController()
      let last = -2
      try {
        staged = await stageUpdate(
          join(app.getPath('userData'), 'Updates'),
          installedApp(),
          current,
          release,
          asset,
          AbortSignal.any([transfer.signal, AbortSignal.timeout(600000)]),
          (n) => {
            const progress = n < 0 ? -1 : Math.floor((100 * n) / asset.size)
            if (last !== progress && !win.isDestroyed()) send('updateProgress', String(progress))
            last = progress
          },
        )
      } finally {
        transfer = undefined
      }
      return updateStatus()
    }
    case 'installUpdate': {
      if (!staged || quitting || installOnQuit || a.version !== staged.target)
        throw Error('No verified update is ready.')
      const update = staged
      await recheck(update)
      if (quitting || installOnQuit || staged !== update) return false
      installOnQuit = true
      app.quit()
      return true
    }
    case 'newWindow': {
      if (quitting) throw Error('Folio is closing')
      const id = a.id
      if (!id || id === 'home') return createWindow('home').id
      if (typeof id !== 'string' || (!isPageLink(id) && !/^[\w-]{1,120}$/.test(id)))
        throw Error('Choose a local page')
      const p = db.get(id)
      return createWindow(isPageLink(id) ? id : linkedUrl(p.id)).id
    }
    case 'index':
      return db.readSnapshot(() => ({
        serial: db.serial,
        pages: db.list(true),
        prefs: db.prefs(),
        comments: db.comments(),
        path: db.root,
        ai: glimmerAvailable(),
        speech: speechAvailable(),
      }))
    case 'extractText':
      return readDocument(db, a.id)
    case 'startMacAudio':
      return startAudio(win, a.consent)
    case 'stopMacAudio':
      endAudio(win)
      return true
    case 'pauseMacAudio':
      pauseAudio(win, a.paused === true)
      return true
    case 'requestMicrophone': {
      if (!win.isFocused() || a?.consent !== true) throw Error('Confirm consent in the meeting window first.')
      if (process.platform === 'darwin' && !(await systemPreferences.askForMediaAccess('microphone')))
        throw Error('Allow Folio under System Settings → Privacy & Security → Microphone, then reopen Folio.')
      if (win.isDestroyed() || win.webContents.getURL() !== start)
        throw Error('The meeting window has closed.')
      captureRequests.set(win.webContents.id, Date.now() + 15000)
      return true
    }
    case 'releaseMicrophone':
      captureRequests.delete(win.webContents.id)
      return true
    case 'transcribe':
      if (speechWindow) throw Error('A recording is already being transcribed')
      speechWindow = win
      try {
        return await transcribe(db, a.id, a.language)
      } finally {
        speechWindow = undefined
      }
    case 'cancelSpeech':
      if (speechWindow === win) cancelSpeech()
      return true
    case 'serial':
      return db.serial
    case 'reminderAlerts': {
      const supported = Notification.isSupported()
      if (a.enable === true && !supported) throw Error('Desktop notifications are unavailable.')
      return { supported, enabled: !!reminderAlerts(db, a.enable) }
    }
    case 'schedules':
      return schedules(db, a.id)
    case 'schedule':
      return setSchedule(db, a.id, a.template, a.version, a.pattern)
    case 'runButton':
      return runButton(db, a.id, a.property, a.rev, a.confirm, a.blockId)
    case 'get':
      return db.get(a.id, true)
    case 'backlinks':
      return db.backlinks(a.id)
    case 'attachments':
      return db.attachments(a.id)
    case 'checklists':
      return db.checklists(a.page)
    case 'tick':
      return db.tick(a.page, a.block, a.checked, a.rev)
    case 'previewPdf': {
      const { file, path } = db.file(a.id)
      if (!file.name.toLowerCase().endsWith('.pdf')) throw Error('Choose a PDF document')
      const preview = join(app.getPath('userData'), 'Preview')
      mkdirSync(preview, { recursive: true, mode: 0o700 })
      const name = join(preview, file.hash + '.pdf')
      copyFileSync(path, name, constants.COPYFILE_FICLONE)
      win?.previewFile(name, file.name)
      return true
    }
    case 'textPreview': {
      const { file, path } = db.file(a.id)
      if (!/\.(?:md|markdown|txt|csv|json|html?)$/i.test(file.name) || file.size > 2097152)
        throw Error('Save this file to view it in another app')
      return readFileSync(path, 'utf8')
    }
    case 'newFolder':
      return db.transaction(() => {
        const p = createFolder(db, a.title, a.parent, a.rev)
        return a.files?.length
          ? updateFolder(db, p.id, p.rev, { command: 'add_files', files: a.files }).folder
          : p
      })
    case 'readFolder':
      return folderView(db, a.id)
    case 'updateFolder':
      return updateFolder(db, a.id, a.rev, a.change)
    case 'meetingDatabase':
      return setupMeetingDatabase(db, a)
    case 'meetingDefault':
      return setMeetingDefault(db, a.id, a.expected)
    case 'create':
      if (a.kind === 'meeting' && !a.fromTemplate) return saveMeeting(db, a, a.databaseRevision)
      return a.fromTemplate ? db.createFromTemplate(a.parent, a.fromTemplate) : db.create(a)
    case 'updateDate':
      return db.updateDate(a.id, a.edit, a.rev)
    case 'applyTemplate':
      return db.createFromTemplate(a.parent, a.choice)
    case 'createEvents':
      return createEvents(db, a)
    case 'importCalendar': {
      const files = await dialog.showOpenDialog(win!, {
        title: 'Import calendar events',
        properties: ['openFile'],
        filters: [{ name: 'iCalendar', extensions: ['ics'] }],
      })
      if (files.canceled || !files.filePaths.length) return null
      const path = files.filePaths[0]
      if (statSync(path).size > 10000000) throw Error('Choose a calendar smaller than 10 MB.')
      if (db.one('SELECT id FROM pages LIMIT 1')) db.snapshot()
      return importCalendar(db, basename(path), readFileSync(path))
    }
    case 'update':
      return db.update(a.id, a.patch, a.rev)
    case 'configureSkill':
      return db.configureSkill(a.id, a.options, a.rev)
    case 'reviewPage':
      return db.reviewPage(a.id, a.change, a.rev)
    case 'renameField':
      return db.renameField(a.id, a.from, a.to, a.rev)
    case 'pairFields':
      return db.setRelationPair(a.id, a.name, a.paired, a.rev, a.targetRevision)
    case 'sprints':
      return readSprints(db, a.id)
    case 'editSprint':
      return editSprint(db, a.id, a.rev, a.change, a.serial)
    case 'project':
      return db.configureProject(a.id, a.options, a.rev)
    case 'duplicate':
      return db.duplicate(a.id, a.parent, a.title)
    case 'trash':
      return db.trash(a.id, !!a.restore)
    case 'history':
      return db.history(a.id)
    case 'version':
      return db.version(a.id, a.rev)
    case 'restoreVersion':
      return db.restoreVersion(a.id, a.rev, a.expected)
    case 'sidebarTabs':
      return db.updateSidebar(a.revision, a.tabs)
    case 'settings':
      return db.settings(a)
    case 'visit':
      return db.visit(a.id, !!a.preview)
    case 'search':
      return db.search(a.query, Math.min(a.limit || 100, 5000), a.parent, a.kind, a.offset || 0, a.options)
    case 'blockMenu': {
      if (!win || !a.id || !a.block) return
      const link = linkedUrl(a.id, undefined, a.block)
      if (!isPageLink(link)) return
      const items: MenuItemConstructorOptions[] = [
        {
          label: 'Copy link to block',
          accelerator: 'CmdOrCtrl+Alt+C',
          click: async () => {
            await clipboard.writeText(link)
            send('block-copied')
          },
        },
        { type: 'separator' },
        { label: 'Add comment', click: () => send('newComment', a.block) },
        { role: 'copy' },
        ...(!a.locked
          ? [{ role: 'cut' as const }, { role: 'paste' as const }, { role: 'pasteAndMatchStyle' as const }]
          : []),
        { role: 'selectAll' },
      ]
      Menu.buildFromTemplate(items).popup({ window: win })
      return true
    }
    case 'comment':
      return db.comment(a.page, a.text, {
        parent: a.parent,
        quote: a.quote,
        block: a.block,
        suggestion: a.suggestion,
      })
    case 'changeComment':
      return db.changeComment(a.id, a.patch)
    case 'append': {
      const p = db.get(a.id)
      return db.update(a.id, { blocks: [...p.blocks, ...parseMarkdown(a.markdown)] }, a.rev)
    }
    case 'parse':
      return parseMarkdown(a.markdown)
    case 'batch':
      return db.transaction(() => a.items.map((i: any) => db.update(i.id, i.patch, i.rev)))
    case 'chartImage': {
      const bytes = Buffer.from(a.bytes)
      if (bytes.length > 32000000 || bytes.readUInt32BE(0) !== 0x89504e47)
        throw Error('Expected a PNG chart.')
      return save(win, safeName(a.name).slice(0, 100) + '.png', () => bytes)
    }
    case 'copy':
      await clipboard.writeText(String(a.text))
      return true
    case 'copyPage': {
      const p = db.get(a.id)
      await clipboard.writeText('# ' + p.title + '\n\n' + blocksText(p.blocks, true))
      return true
    }
    case 'clipboardClip':
      return clipboardClip(await clipboard.readText())
    case 'pendingClips':
      return queuedClips(db.root).flatMap((entry) => {
        try {
          return [{ ...entry, title: readClip(db.root, entry.key).title }]
        } catch {
          return []
        }
      })
    case 'readClip':
      return readClip(db.root, a.key)
    case 'releaseClip':
      return releaseClip(db.root, a.key)
    case 'saveClip': {
      if (a.key) readClip(db.root, a.key)
      const page = saveClip(db, a.input)
      if (a.key) {
        try {
          releaseClip(db.root, a.key)
        } catch {
          return { page, pending: true }
        }
      }
      return { page }
    }
    case 'clipSetup':
      return clipperLocation()
    case 'connectClipper': {
      const folder = connectClipper(a.browser)
      const error = await shell.openPath(folder)
      if (error) throw Error('The extension folder could not be opened.')
      return true
    }
    case 'previewRows':
      return previewRows(db, a.id, a.sheet)
    case 'importRows':
      return importRows(db, a.id, a.sheet, a.rev, a.preview)
    case 'submitForm':
      return submitForm(db, a.id, a.view, a.rev, a.title, a.props)
    case 'saveChat':
      return saveChat(db, a.turns, a)
    case 'previewAI':
      return previewGlimmer(db, a.question, a.ids, !!a.workspace, a.files, a.skill)
    case 'applyAutofill':
      return applyFill(db, a)
    case 'previewAutofill':
    case 'ask':
      if (glimmerWindow) throw Error('Glimmer is already answering a question')
      glimmerWindow = win
      try {
        if (op === 'previewAutofill') return await previewFill(db, a, undefined, true)
        return await askGlimmer(db, a.question, a.ids, !!a.workspace, a.conversation, a.files, a.skill)
      } finally {
        glimmerWindow = undefined
      }
    case 'cancelAI':
      if (glimmerWindow === win) cancelGlimmer()
      return true
    case 'upload': {
      const f = db.addFile(String(a.name), String(a.type || mediaType(a.name)), new Uint8Array(a.bytes))
      return fileUrl(f)
    }
    case 'download': {
      if (!isLocalFile(a.link)) throw Error('No local attachment')
      const item = db.file(new URL(a.link).pathname.split('/')[1])
      return save(win, item.file.name, () => readFileSync(item.path))
    }
    case 'external': {
      const u = new URL(a.href)
      if (['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol) && !u.username && !u.password)
        return shell.openExternal(u.href)
      throw Error('Unsupported address')
    }
    case 'import': {
      const files = await dialog.showOpenDialog(win!, {
        title: 'Import to Folio',
        properties: ['openFile', 'multiSelections'],
        filters: [
          {
            name: 'Folio, Notion, calendar and documents',
            extensions: ['zip', 'md', 'markdown', 'csv', 'txt', 'html', 'htm', 'ics'],
          },
          { name: 'All files', extensions: ['*'] },
        ],
      })
      if (files.canceled) return null
      const input: Record<string, Uint8Array> = {}
      for (const path of files.filePaths) {
        if (statSync(path).size > 1024 * 1024 * 1024) throw Error('Choose files up to 1 GB')
        if (Object.hasOwn(input, basename(path))) throw Error('Choose files with different names')
        input[basename(path)] = readFileSync(path)
      }
      if (db.one('SELECT id FROM pages LIMIT 1')) db.snapshot()
      if (files.filePaths.length === 1 && /\.ics$/i.test(files.filePaths[0])) {
        const name = basename(files.filePaths[0])
        return importCalendar(db, name, input[name])
      }
      return importFiles(db, input, a.parent)
    }
    case 'backup':
      return db.snapshot()
    case 'backupFolder':
    case 'restoreFolder': {
      const restore = op === 'restoreFolder'
      const selected = await dialog.showOpenDialog(win!, {
        title: restore
          ? 'Choose a saved Folio backup folder'
          : 'Choose a destination for a new Folio backup folder',
        buttonLabel: restore ? 'Recover a copy' : 'Back up here',
        properties: restore ? ['openDirectory'] : ['openDirectory', 'createDirectory'],
      })
      if (selected.canceled || !selected.filePaths.length) return null
      const folder = selected.filePaths[0]
      if (!restore) return backupFolder(db, folder)
      if (db.one('SELECT id FROM pages LIMIT 1')) db.snapshot()
      return restoreFolder(db, folder)
    }
    case 'backups':
      return db.backups()
    case 'restoreSnapshot':
      return restoreSnapshot(db, a.name)
    case 'reveal':
      return shell.openPath(db.root)
    case 'health':
      return db.verify()
    case 'export': {
      const art = (name: string) => {
        if (!/^[a-z]+$/.test(name)) return
        const path = join(__dirname, 'assets', name + '.svg')
        if (existsSync(path)) return 'data:image/svg+xml;base64,' + readFileSync(path).toString('base64')
      }
      if (a.format === 'library' || a.format === 'tree') {
        if (a.format === 'tree' && !a.id) throw Error('Choose a page to export.')
        const selected = await dialog.showOpenDialog(win!, {
          title: 'Choose a destination for this private offline library',
          properties: ['openDirectory', 'createDirectory'],
        })
        if (selected.canceled || !selected.filePaths.length) return
        const output = exportLibrary(db, selected.filePaths[0], a.format === 'tree' ? a.id : undefined, art)
        shell.showItemInFolder(output.index)
        return output
      }
      if (a.format === 'ics')
        return save(win, a.id ? db.get(a.id).title + '.ics' : 'Folio calendar.ics', () =>
          exportCalendar(db, a.id),
        )
      if (a.format === 'zip')
        return save(win, 'Folio ' + new Date().toISOString().slice(0, 10) + '.zip', () => portable(db))
      const p = db.get(a.id),
        file = safeName(p.title)
      if (a.format === 'csv') return save(win, file + '.csv', () => csvRows(db, p.id))
      if (a.format === 'pdf')
        return save(win, file + '.pdf', async () =>
          win!.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true }),
        )
      if (a.format === 'html') {
        return save(win, file + '.html', () => exportHtml(db, p, art))
      }
      return save(win, file + '.md', () => '# ' + p.title + '\n\n' + blocksText(p.blocks, true) + '\n')
    }
    case 'print':
      win!.webContents.print({ printBackground: true })
      return true
    case 'find':
      if (a.query) win?.webContents.findInPage(a.query, { forward: !a.prev, findNext: a.next !== true })
      else win?.webContents.stopFindInPage('clearSelection')
      return true
    case 'close':
      win?.close()
      return true
    case 'allowClose':
    case 'cancelClose':
      return closeDecision(win, a.token, op === 'allowClose')
    case 'ready': {
      const state = windows.get(win)!
      const id = state.pending
      state.ready = true
      state.pending = undefined
      return id
    }
    default:
      throw Error('Unknown operation')
  }
}
function createWindow(target?: string) {
  const win = new BrowserWindow({
    title: 'Folio',
    width: 1390,
    height: 930,
    minWidth: 780,
    minHeight: 570,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#191a1c' : '#ffffff',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 17, y: 17 },
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true,
      devTools: !app.isPackaged,
    },
  })
  const state: WindowState = { ready: false, pending: target }
  windows.set(win, state)
  last = win
  const route = (url: string) => {
    if (url.startsWith('folio://')) openLink(url, win)
    else if (/^https?:\/\//.test(url)) deliver(win, 'external', url)
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    route(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    e.preventDefault()
    route(url)
  })
  win.webContents.on('will-attach-webview', (e) => e.preventDefault())
  win.webContents.on('render-process-gone', () => endAudio(win))
  win.webContents.on('did-start-loading', () => {
    endAudio(win)
    state.ready = false
  })
  win.on('focus', () => {
    last = win
  })
  win.on('close', (e) => {
    if (approvedQuit || state.approved || !state.ready || win.webContents.isCrashed()) return
    e.preventDefault()
    requestClose(win, state)
  })
  win.on('closed', () => {
    endAudio(win)
    if (glimmerWindow === win) cancelGlimmer()
    if (speechWindow === win) cancelSpeech()
    windows.delete(win)
    if (win === last) last = [...windows.keys()].at(-1)
    finishQuit()
  })
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show()
  })
  win.loadURL(start)
  return win
}
app.on('activate', () => {
  if (!app.isReady() || !db || quitting) return
  const win = currentWindow()
  if (win) win.show()
  else createWindow()
})
app.on('before-quit', (e) => {
  if (approvedQuit || !windows.size) return
  e.preventDefault()
  if (quitting) return
  quitting = true
  for (const [win, state] of windows) requestClose(win, state)
  finishQuit()
})
app.on('will-quit', () => {
  endAudio()
  cancelGlimmer()
  cancelSpeech()
  db?.close()
})
app.whenReady().then(() => {
  db = new Workspace()
  const tick = () => {
    try {
      runDue(db)
    } catch {
      console.warn('Folio could not check recurring templates. Will retry in a minute.')
    }
  }
  tick()
  const remind = () => {
    try {
      checkAlerts(db, (count) => {
        const n = new Notification({
          title: 'Folio',
          body:
            count === 1
              ? 'A reminder is due. Open your Inbox.'
              : count + ' reminders are due. Open your Inbox.',
          silent: true,
        })
        n.on('click', () => {
          if (quitting) return
          const win = currentWindow()
          if (!win) createWindow('inbox')
          else {
            win.show()
            win.focus()
            deliver(win, 'open', 'inbox')
          }
        })
        n.show()
      })
    } catch {
      console.warn('Folio could not check desktop reminders.')
    }
  }
  const timer = setInterval(() => {
    tick()
    remind()
  }, 60000)
  remind()
  timer.unref()
  app.once('will-quit', () => clearInterval(timer))
  if (
    (!process.env.FOLIO_HOME || process.env.FOLIO_WELCOME === '1') &&
    !db.one('SELECT id FROM pages LIMIT 1')
  ) {
    const page = db.transaction(() => {
      if (db.one('SELECT id FROM pages LIMIT 1')) return
      return db.create({
        title: 'Welcome to Folio',
        icon: '🌿',
        favourite: true,
        markdown: [
          'Folio keeps your notes, projects, files and meeting records together on this Mac. Start with this page or create your own. No account is required.',
          '## Start writing',
          '- [ ] Press ⌘ N to create a page. Give it a title and press Return.',
          '- [ ] Type / for headings, checklists, code, tables and more. Use @ to link another page.',
          '- [ ] Find your notes with ⌘ K. Favourite a page to pin it here.',
          '## Organise a project',
          'Press ⌘ ⌥ N to create a database or choose Templates in the sidebar. Each row opens as a page. Use + beside the views to switch between a table, board, calendar, timeline and more.',
          '## Bring your work with you',
          'Choose Import for Markdown, HTML, CSV or a supported Notion export. Open Settings to back up your workspace with its files. Keep a separate copy on another drive.',
          '## Optional assistants',
          'If you have installed Glimmer, press ⌘ J to ask a question on this Mac. You can also connect Codex using the local MCP server. Information you ask Codex to read enters that session.',
          'Open the Help menu for the offline guide. This page is yours to edit or move to the Bin.',
        ].join('\n\n'),
      })
    })
    if (page && !pending) pending = page.id
  }
  session.defaultSession.setPermissionRequestHandler((w, p, done, details) => {
    const allow =
      p === 'media' &&
      allowMic(w) &&
      details.isMainFrame &&
      'mediaTypes' in details &&
      details.mediaTypes?.length === 1 &&
      details.mediaTypes[0] === 'audio'
    done(!!allow)
  })
  session.defaultSession.setPermissionCheckHandler(
    (w, p, origin, details) =>
      p === 'media' &&
      allowMic(w) &&
      origin.replace(/\/$/, '') === 'folio-app://ui' &&
      details.mediaType === 'audio',
  )
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, done) => done({ cancel: true }),
  )
  protocol.handle('folio-app', (request) => {
    const url = new URL(request.url)
    if (url.host !== 'ui' || !/^\/(?:index\.html|ui\.(?:css|js)|assets\/[a-zA-Z0-9._-]+)$/.test(url.pathname))
      return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(join(__dirname, url.pathname.slice(1))).href)
  })
  protocol.handle('folio-asset', async (request) => {
    try {
      if (!isLocalFile(request.url)) return new Response(null, { status: 404 })
      const { path, file } = db.file(new URL(request.url).pathname.split('/')[1])
      const type = mediaType(file.name)
      if (!/^(image|audio|video)\//.test(type)) return new Response(null, { status: 403 })
      const range = request.headers.get('range')
      const response = await net.fetch(pathToFileURL(path).href, {
        headers: range ? { Range: range } : undefined,
      })
      const headers = new Headers(response.headers)
      headers.set('Content-Type', type)
      headers.set('Cross-Origin-Resource-Policy', 'cross-origin')
      headers.set('Access-Control-Allow-Origin', 'folio-app://ui')
      headers.set('X-Content-Type-Options', 'nosniff')
      return new Response(response.body, { headers, status: response.status })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  ipcMain.handle('folio:run', async (event, op, data) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (
      !win ||
      !windows.has(win) ||
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      event.senderFrame.url !== start
    )
      throw Error('Unauthorised sender')
    return run(win, op, data)
  })
  installMenus()
  if (app.isPackaged && !process.env.FOLIO_HOME) app.setAsDefaultProtocolClient('folio')
  if (!windows.size) createWindow(pending)
  pending = undefined
})
