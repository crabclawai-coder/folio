"""Install the bundled server and Mac app locally. Never replace an unrelated app or MCP entry."""

import sys, os, shutil, subprocess, tempfile, time, tomllib, plistlib, json
from pathlib import Path

os.umask(0o077)
base = Path(__file__).resolve().parents[1]
home = Path.home()
root = home / "Library/Application Support/Folio"
bridge = root / "Bridge" / "folio-mcp.cjs"
bridge.parent.mkdir(exist_ok=True, parents=True, mode=0o700)
node = shutil.which("node")
assert (
    node
    and int(
        subprocess.check_output([node, "-p", 'process.versions.node.split(".")[0]'])
    )
    >= 22
)


def atomic(path, body, old=None):
    fd, name = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(body)
            f.flush()
            os.fsync(f.fileno())
        if old is not None and path.read_bytes() != old:
            raise RuntimeError("Settings changed during the update")
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


if "--bridge-only" not in sys.argv:
    built = base / "out/Folio-darwin-arm64/Folio.app"
    target = home / "Applications/Folio.app"
    target.parent.mkdir(exist_ok=True, parents=True)

    def check(app):
        if app.is_symlink():
            raise RuntimeError("Unexpected application symlink")
        with (app / "Contents/Info.plist").open("rb") as f:
            if plistlib.load(f)["CFBundleIdentifier"] != "uk.folio.localworkspace":
                raise RuntimeError("Another app has the name Folio")
        subprocess.run(
            ["/usr/bin/codesign", "--verify", "--deep", "--strict", app], check=True
        )

    check(built)
    if target.exists():
        check(target)
    if subprocess.run(["/usr/bin/pgrep", "-qx", "Folio"]).returncode == 0:
        raise RuntimeError("Folio is open. Quit it before changing this build.")
    stage = Path(tempfile.mkdtemp(prefix=".folio-stage-", dir=target.parent))
    staged = stage / "Folio.app"
    prior = root / "Previous builds" / str(time.time_ns())
    try:
        subprocess.run(["/usr/bin/ditto", built, staged], check=True)
        check(staged)
        if target.exists():
            prior.parent.mkdir(exist_ok=True, mode=0o700)
            target.rename(prior)
        try:
            staged.rename(target)
        except:
            if not target.exists() and prior.exists():
                prior.rename(target)
            raise
        check(target)
        print("Verified application at", target)
    finally:
        if stage.exists():
            shutil.rmtree(stage)
reader = bridge.with_name("folio-read")
if reader.is_symlink() or (reader.exists() and not reader.is_file()):
    raise RuntimeError("Unexpected reader destination")
reader_build = base / "build/folio-read"
subprocess.run(["/usr/bin/codesign", "--verify", "--strict", reader_build], check=True)
atomic(reader, reader_build.read_bytes())
reader.chmod(0o700)
subprocess.run(["/usr/bin/codesign", "--verify", "--strict", reader], check=True)
atomic(bridge, (base / "dist/folio-mcp.cjs").read_bytes())
print("Local MCP executable installed at", bridge)
atomic(bridge.with_name("folio-cli.cjs"), (base / "dist/folio-cli.cjs").read_bytes())
clip_dir = root / "Web Clipper"
if clip_dir.is_symlink() or (clip_dir.exists() and not (clip_dir / ".folio-extension").is_file()):
    raise RuntimeError("A different clipper folder already exists.")
clip_dir.mkdir(exist_ok=True, mode=0o700)
atomic(clip_dir/".folio-extension", b"uk.folio.clipper\n")
for name in ["manifest.json", "popup.html", "popup.css", "popup.js"]:
    atomic(clip_dir / name, (base / "desktop/clipper" / name).read_bytes())
for width in (16,32,128):
    atomic(clip_dir / f"{width}.png", (base / "build/Folio.iconset" / f"icon_{width}x{width}.png").read_bytes())
cliphost = bridge.with_name("clip-host.cjs")
atomic(cliphost,(base / 'dist/clip-host.cjs').read_bytes())
import shlex
wrapper = bridge.with_name("clip-host")
atomic(wrapper,("#!/bin/sh\n# Folio Web Clipper\nexec " + shlex.quote(node)+" "+shlex.quote(str(cliphost))+' "$@"\n').encode())
wrapper.chmod(0o700)
cli = home / ".local/bin/folio"
cli.parent.mkdir(exist_ok=True, parents=True, mode=0o700)
signature = "# Folio private local command"
if cli.is_symlink() or (
    cli.exists() and signature.encode() not in cli.read_bytes()[:80]
):
    raise RuntimeError("Another folio command already exists. It was left in place.")
atomic(
    cli,
    (
        "#!/bin/sh\n"
        + signature
        + "\nexec "
        + shlex.quote(node)
        + " "
        + shlex.quote(str(bridge.with_name("folio-cli.cjs")))
        + ' "$@"\n'
    ).encode(),
)
cli.chmod(0o700)
if "--configure-codex" in sys.argv:
    config = Path(os.environ.get("CODEX_HOME", str(home / ".codex"))) / "config.toml"
    if config.is_symlink():
        raise RuntimeError("Use Codex MCP settings to configure a symlinked profile")
    config.parent.mkdir(exist_ok=True, parents=True, mode=0o700)
    original = config.read_bytes() if config.exists() else b""
    settings = tomllib.loads(original.decode())
    entry = settings.setdefault("mcp_servers", {}).get("folio")
    old = original.decode()
    if not entry:
        if entry is not None:
            raise RuntimeError("Unrecognised Folio server entry")
        entry = {"command": node, "args": [str(bridge)], "tool_timeout_sec": 930}
        new = (
            old.rstrip()
            + "\n\n[mcp_servers.folio]\ncommand = "
            + json.dumps(node)
            + "\nargs = "
            + json.dumps(entry["args"])
            + "\ntool_timeout_sec = 930\n"
        )
        settings["mcp_servers"]["folio"] = entry
    elif entry.get("args") != [str(bridge)] or entry.get("command") != node:
        raise RuntimeError(
            "The Folio MCP name belongs to another command. It has been left in place."
        )
    elif "tool_timeout_sec" not in entry:
        section = "[mcp_servers.folio]\n"
        assert old.count(section) == 1
        new = old.replace(section, section + "tool_timeout_sec = 930\n")
        entry["tool_timeout_sec"] = 930
    else:
        new = old
    assert tomllib.loads(new) == settings
    if new != old:
        atomic(config, new.encode(), original if config.exists() else None)
    print(
        "Codex settings verified. Other MCP entries", len(settings["mcp_servers"]) - 1
    )
    skill = home / ".agents/skills/folio"
    source = base / "codex/folio"
    if (
        skill.is_symlink()
        or skill.exists()
        and not (skill / ".folio-local-skill").is_file()
    ):
        raise RuntimeError("A different Folio skill exists. It was left in place.")
    skill.mkdir(exist_ok=True, parents=True, mode=0o700)
    atomic(skill / ".folio-local-skill", b"uk.folio.localworkspace\n")
    for path in source.rglob("*"):
        if path.is_file():
            dest = skill / path.relative_to(source)
            dest.parent.mkdir(exist_ok=True, parents=True, mode=0o700)
            atomic(dest, path.read_bytes())
    print("Installed Folio skill and local command")
