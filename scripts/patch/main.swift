import AppKit
import CryptoKit
import Darwin
import Foundation

let fm = FileManager.default
let appID = "uk.folio.localworkspace"
struct Problem: LocalizedError {
  let reason: String
  init(_ reason: String) { self.reason = reason }
  var errorDescription: String? { reason }
}
struct Chunk: Decodable { let offset: Int, size: Int }
struct Edit: Decodable { let path: String, size: Int, mode: Int, chunks: [Chunk] }
struct Patch: Decodable {
  let source: String, target: String, digest: String
  let before: [String: String], after: [String: String], edits: [Edit]
}
func hash(_ data: Data) -> String {
  SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}
func loadPatch(_ directory: URL) throws -> (Patch, Data) {
  let plan = try Data(contentsOf: directory.appendingPathComponent("plan.json"))
  guard hash(plan) == planHash else {
    throw Problem("The patch instructions are damaged. Download a new copy.")
  }
  let patch = try JSONDecoder().decode(Patch.self, from: plan)
  let blocks = try Data(contentsOf: directory.appendingPathComponent("blocks"))
  guard hash(blocks) == patch.digest else {
    throw Problem("The patch data is damaged. Download a new copy.")
  }
  return (patch, blocks)
}
func validate(_ root: URL, _ files: [String: String]) throws {
  let mismatch = Problem(
    "This copy differs from the official release. Use the full Folio download. No changes were made."
  )
  guard try root.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true else {
    throw mismatch
  }
  var failed = false
  guard
    let paths = fm.enumerator(
      at: root,
      includingPropertiesForKeys: [.isSymbolicLinkKey, .isDirectoryKey, .isRegularFileKey],
      errorHandler: { _, _ in
        failed = true
        return false
      })
  else { throw mismatch }
  var count = 0
  for case let url as URL in paths {
    let key = url.pathComponents.dropFirst(root.pathComponents.count).joined(separator: "/")
    guard let expected = files[key] else { throw mismatch }
    let info = try url.resourceValues(forKeys: [
      .isSymbolicLinkKey, .isDirectoryKey, .isRegularFileKey,
    ])
    if info.isSymbolicLink == true {
      guard try "link:" + fm.destinationOfSymbolicLink(atPath: url.path) == expected else {
        throw mismatch
      }
    } else if info.isDirectory == true {
      guard expected == "directory" else { throw mismatch }
    } else {
      guard info.isRegularFile == true,
        try hash(Data(contentsOf: url, options: .mappedIfSafe)) == expected
      else { throw mismatch }
    }
    count += 1
  }
  guard !failed, count == files.count else { throw mismatch }
  let verify = Process()
  verify.executableURL = URL(fileURLWithPath: "/usr/bin/codesign")
  verify.arguments = ["--verify", "--deep", "--strict", root.path]
  try verify.run()
  verify.waitUntilExit()
  guard verify.terminationStatus == 0 else { throw mismatch }
}
func checkVersion(_ app: URL, _ patch: Patch) throws {
  guard app.lastPathComponent == "Folio.app",
    try app.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true,
    let info = NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist")),
    info["CFBundleIdentifier"] as? String == appID,
    let version = info["CFBundleShortVersionString"] as? String
  else {
    throw Problem("Select the installed Folio.app in your Applications folder.")
  }
  guard version != patch.target else { throw Problem("Folio \(version) is already installed.") }
  guard version == patch.source else {
    throw Problem(
      "This patch needs Folio \(patch.source). You have \(version). The app has been left unchanged."
    )
  }
}
func apply(_ patch: Patch, _ blocks: Data, _ copy: URL) throws {
  var offset = 0
  for edit in patch.edits {
    let dest = copy.appendingPathComponent(edit.path)
    var data = patch.before[edit.path] == nil ? Data() : try Data(contentsOf: dest)
    data.count = edit.size
    for part in edit.chunks {
      let end = offset + part.size
      guard end <= blocks.count, part.offset >= 0, part.offset + part.size <= data.count else {
        throw Problem("Invalid patch data.")
      }
      data.replaceSubrange(part.offset..<(part.offset + part.size), with: blocks[offset..<end])
      offset = end
    }
    guard hash(data) == patch.after[edit.path] else {
      throw Problem("The updated file did not pass verification.")
    }
    try data.write(to: dest, options: .atomic)
    try fm.setAttributes([.posixPermissions: edit.mode], ofItemAtPath: dest.path)
  }
  guard offset == blocks.count else { throw Problem("Unexpected patch data.") }
}
func prepareCopy(_ parent: URL, _ app: URL, _ patch: Patch, _ data: Data, _ running: () -> Bool)
  throws -> URL
{
  let busy = Problem("Quit Folio with ⌘Q before running the update again.")
  guard !running() else { throw busy }
  try checkVersion(app, patch)
  try validate(app, patch.before)
  let output = parent.appendingPathComponent(
    "Folio \(patch.target) Update \(UUID().uuidString.prefix(6))", isDirectory: true)
  let copy = output.appendingPathComponent("Folio.app", isDirectory: true)
  let backup = output.appendingPathComponent("Previous version", isDirectory: true)
  try fm.createDirectory(
    at: output, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
  var complete = false
  defer { if !complete { try? fm.removeItem(at: output) } }
  try fm.createDirectory(at: backup, withIntermediateDirectories: false)
  let previous = backup.appendingPathComponent("Folio.app", isDirectory: true)
  try fm.copyItem(at: app, to: previous)
  try validate(previous, patch.before)
  try fm.copyItem(at: previous, to: copy)
  try apply(patch, data, copy)
  try validate(copy, patch.after)
  try validate(app, patch.before)
  guard !running() else { throw busy }
  // Finder handles the final replacement with the user's normal file permissions.
  try fm.createSymbolicLink(
    at: output.appendingPathComponent("Drag Folio here"),
    withDestinationURL: app.deletingLastPathComponent())
  complete = true
  return output
}

#if PATCH_TESTS
  // The test binary is built separately. The distributed installer has no unattended mode.
  do {
    let paths = CommandLine.arguments.dropFirst().map { URL(fileURLWithPath: $0) }
    let (patch, data) = try loadPatch(paths[0])
    var checks = 0
    let output = try prepareCopy(paths[2], paths[1], patch, data) {
      checks += 1
      return ProcessInfo.processInfo.environment["OPEN_AT"] == String(checks)
    }
    print(output.path)
  } catch {
    print(error.localizedDescription)
    exit(1)
  }
#else
  final class Installer: NSObject, NSApplicationDelegate {
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 504, height: 278),
      styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
    let heading = NSTextField(labelWithString: "Update Folio")
    let detail = NSTextField(wrappingLabelWithString: "")
    let primary = NSButton(title: "Done", target: nil, action: nil)
    let secondary = NSButton(title: "Cancel", target: nil, action: nil)
    var action: () -> Void = { NSApp.terminate(nil) }
    var busy = false
    func applicationDidFinishLaunching(_ notification: Notification) {
      window.title = "Folio Update"
      window.isReleasedWhenClosed = false
      let icon = NSImageView(frame: NSRect(x: 22, y: 180, width: 68, height: 68))
      icon.image = NSApp.applicationIconImage
      icon.imageScaling = .scaleProportionallyUpOrDown
      heading.frame = NSRect(x: 102, y: 196, width: 388, height: 32)
      heading.font = .systemFont(ofSize: 22, weight: .semibold)
      detail.font = .systemFont(ofSize: 14)
      detail.frame = NSRect(x: 30, y: 62, width: 444, height: 112)
      detail.isSelectable = true
      primary.target = self
      primary.action = #selector(confirm)
      primary.keyEquivalent = "\r"
      secondary.target = self
      secondary.action = #selector(done)
      secondary.keyEquivalent = "\u{1b}"
      for view in [icon, heading, detail, primary, secondary] {
        window.contentView?.addSubview(view)
      }
      window.center()
      window.makeKeyAndOrderFront(nil)
      NSApp.activate(ignoringOtherApps: true)
      show("Checking the patch…", "", nil)
      DispatchQueue.main.async { self.prepare() }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
      busy ? .terminateCancel : .terminateNow
    }
    @objc func done() { if !busy { NSApp.terminate(nil) } }
    @objc func confirm() { if !busy { action() } }
    func show(_ title: String, _ text: String, _ label: String?, _ other: String? = nil) {
      heading.stringValue = title
      detail.stringValue = text
      detail.lineBreakMode = .byWordWrapping
      primary.title = label ?? ""
      primary.isHidden = label == nil
      secondary.title = other ?? ""
      secondary.isHidden = other == nil
      var x: CGFloat = 484
      for b in [primary, secondary] {
        b.bezelStyle = .rounded
        b.sizeToFit()
        let width = max(b.frame.width + 16, 96)
        x -= width
        b.frame = NSRect(x: x, y: 18, width: width, height: 34)
      }
    }
    func failed(_ error: Error) {
      action = { NSApp.terminate(nil) }
      show("Folio was left unchanged", error.localizedDescription, "Done")
    }
    func prepare() {
      do {
        let (patch, blocks) = try loadPatch(Bundle.main.resourceURL!)
        let candidates = [
          fm.homeDirectoryForCurrentUser.appendingPathComponent("Applications/Folio.app"),
          URL(fileURLWithPath: "/Applications/Folio.app"),
        ].filter { fm.fileExists(atPath: $0.path) }
        if candidates.count == 1 {
          select(candidates[0], patch, blocks)
        } else {
          show(
            "Choose Folio \(patch.source)",
            "Select the Folio.app you want to update to version \(patch.target).", "Choose Folio…",
            "Cancel")
          action = {
            let picker = NSOpenPanel()
            picker.canChooseDirectories = false
            picker.canChooseFiles = true
            picker.beginSheetModal(for: self.window) { answer in
              if answer == .OK, let app = picker.url { self.select(app, patch, blocks) }
            }
          }
        }
      } catch { failed(error) }
    }
    func running() -> Bool {
      !NSRunningApplication.runningApplications(withBundleIdentifier: appID).isEmpty
    }
    func select(_ app: URL, _ patch: Patch, _ blocks: Data) {
      do {
        try checkVersion(app, patch)
        show(
          "Folio \(patch.source) → \(patch.target)",
          "\(app.path)\n\nQuit Folio. Allow 700 MB for the new app and backup. You’ll finish in Finder. Your workspace and Codex bridge stay untouched.",
          "Update Folio", "Cancel")
        action = {
          self.busy = true
          self.window.standardWindowButton(.closeButton)?.isEnabled = false
          self.show(
            "Updating Folio…",
            "Checking your app and preparing a verified copy. Please keep Folio closed.", nil)
          DispatchQueue.global(qos: .userInitiated).async {
            let result = Result {
              try prepareCopy(fm.homeDirectoryForCurrentUser, app, patch, blocks, self.running)
            }
            DispatchQueue.main.async {
              self.busy = false
              self.window.standardWindowButton(.closeButton)?.isEnabled = true
              switch result {
              case .failure(let error): self.failed(error)
              case .success(let folder):
                self.show(
                  "Finish in Finder",
                  "Drag Folio.app onto “Drag Folio here” and choose Replace. Your old app is saved in Previous version.\n\nUpdate folder in Home\n\(folder.lastPathComponent)",
                  "Show in Finder", "Done")
                self.action = {
                  NSWorkspace.shared.open(folder)
                  NSApp.terminate(nil)
                }
              }
            }
          }
        }
      } catch { failed(error) }
    }
  }
  let application = NSApplication.shared
  let installer = Installer()
  application.delegate = installer
  application.setActivationPolicy(.regular)
  application.run()
#endif
