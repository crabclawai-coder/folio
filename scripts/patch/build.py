"""Create a Mac patch only from two verified public release archives."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ID = "uk.folio.localworkspace"
BLOCK = 16384


def run(*args):
    subprocess.run(args, check=True)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_release(archive, digest, dest):
    if sha(archive.read_bytes()) != digest:
        raise ValueError("Release checksum mismatch")
    run("/usr/bin/ditto", "-x", "-k", archive, dest)
    app = dest / "Folio.app"
    if app.is_symlink() or list(dest.iterdir()) != [app]:
        raise ValueError("Expected just Folio.app")
    run("/usr/bin/codesign", "--verify", "--strict", "--deep", app)
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    version = info["CFBundleShortVersionString"]
    if info["CFBundleIdentifier"] != ID or not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Unexpected application or version")
    return app, version


def index(root):
    result = {}
    for p in sorted(root.rglob("*")):
        key = p.relative_to(root).as_posix()
        if p.is_symlink():
            if not p.resolve(strict=True).is_relative_to(root):
                raise ValueError("Link outside bundle")
            result[key] = "link:" + os.readlink(p)
        elif p.is_dir():
            result[key] = "directory"
        elif p.is_file():
            result[key] = sha(p.read_bytes())
        else:
            raise ValueError("Unexpected file type")
    return result


def changes(old, new, before, after, output):
    if before.keys() - after.keys():
        raise ValueError("Removed paths require a full release")
    edits = []
    with output.open("wb") as stream:
        for key, digest in after.items():
            if before.get(key) == digest:
                continue
            if len(digest) != 64 or len(before.get(key, digest)) != 64:
                raise ValueError("Structural changes require a full release")
            path = new / key
            chunks = []
            src = (old / key).read_bytes() if key in before else b""
            dst = path.read_bytes()
            for start in range(0, len(dst), BLOCK):
                part = dst[start:start + BLOCK]
                if part != src[start:start + BLOCK]:
                    chunks.append(dict(offset=start, size=len(part)))
                    stream.write(part)
            edits.append(dict(path=key, size=len(dst), mode=path.stat().st_mode & 0o777, chunks=chunks))
    return edits


def build(args, work):
    old, source = read_release(args.old, args.old_sha, work / "old")
    new, target = read_release(args.new, args.new_sha, work / "new")
    if tuple(map(int, target.split("."))) <= tuple(map(int, source.split("."))):
        raise ValueError("Expected a newer version")
    stem = f"Folio-Patch-{source}-to-{target}-mac-arm64"
    archive = args.output.resolve() / (stem + ".zip")
    if archive.exists():
        raise FileExistsError(archive)
    bundle = work / f"Update Folio to {target}.app"
    contents = bundle / "Contents"
    exe = contents / "MacOS/UpdateFolio"
    res = contents / "Resources"
    exe.parent.mkdir(parents=True)
    res.mkdir()
    before, after = index(old), index(new)
    edits = changes(old, new, before, after, res / "blocks")
    manifest = dict(source=source, target=target, before=before, after=after,
                    edits=edits, digest=sha((res / "blocks").read_bytes()))
    plan = json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode()
    (res / "plan.json").write_bytes(plan)
    (work / "Pin.swift").write_text(f'let planHash = "{sha(plan)}"\n')
    shutil.copyfile(new / "Contents/Resources/electron.icns", res / "Folio.icns")
    shutil.copyfile(new / "Contents/Resources/LICENSE", res / "LICENSE")
    info = dict(CFBundleName="Update Folio", CFBundleExecutable=exe.name,
                CFBundleIdentifier=ID + ".patch", CFBundlePackageType="APPL",
                CFBundleIconFile="Folio.icns", CFBundleShortVersionString=target,
                CFBundleVersion=target, LSMinimumSystemVersion="13.0",
                NSHighResolutionCapable=True, LSApplicationCategoryType="public.app-category.utilities")
    (contents / "Info.plist").write_bytes(plistlib.dumps(info))
    run("/usr/bin/swiftc", "-O", "-target", "arm64-apple-macos13.0",
        HERE / "main.swift", work / "Pin.swift", "-o", exe)
    run("/usr/bin/codesign", "--force", "--sign", "-", bundle)
    run("/usr/bin/codesign", "--verify", "--deep", "--strict", bundle)
    run("/usr/bin/ditto", "-c", "-k", "--norsrc", "--keepParent", bundle, archive)
    archive.with_suffix(".zip.sha256").write_text(sha(archive.read_bytes()) + "  " + archive.name + "\n")
    print(archive.name, len(edits), "changed files,", archive.stat().st_size, "bytes")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("old", type=Path)
    ap.add_argument("old_sha")
    ap.add_argument("new", type=Path)
    ap.add_argument("new_sha")
    ap.add_argument("output", type=Path)
    with tempfile.TemporaryDirectory() as folder:
        build(ap.parse_args(), Path(folder).resolve())
