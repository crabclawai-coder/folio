"""Test the installer engine on two disposable extracted Folio bundles."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from build import HERE, index, run, sha


def test(archive, old, new, temp):
    run("/usr/bin/ditto", "-x", "-k", archive, temp / "patch")
    bundle, = (temp / "patch").glob("*.app")
    run("/usr/bin/codesign", "--verify", "--strict", "--deep", bundle)
    res = bundle / "Contents/Resources"
    pin = sha((res / "plan.json").read_bytes())
    assert pin.encode() in (bundle / "Contents/MacOS/UpdateFolio").read_bytes()
    (temp / "Pin.swift").write_text(f'let planHash = "{pin}"\n')
    binary = temp / "engine"
    run("/usr/bin/swiftc", "-O", "-D", "PATCH_TESTS", HERE / "main.swift", temp / "Pin.swift", "-o", binary)
    app = temp / "Folio.app"
    run("/usr/bin/ditto", old, app)
    before, after = index(old), index(new)
    sample = temp / "Workspace" / "test"
    sample.parent.mkdir()
    sample.write_bytes(b"untouched")
    def attempt(error="", opened="", selected=app):
        result = subprocess.run([binary, res, selected, temp], capture_output=True, text=True,
                                env=dict(os.environ, OPEN_AT=opened))
        if error:
            assert result.returncode == 1 and error in result.stdout, (result.stdout, result.stderr)
            print("Refused", error)
        else:
            assert result.returncode == 0, (result.stdout, result.stderr)
        return result.stdout.strip()
    attempt("Quit Folio", "1")
    blocks = res / "blocks"
    data = blocks.read_bytes()
    blocks.write_bytes(data[:-1])
    attempt("patch data is damaged")
    blocks.write_bytes(data)
    changed = app / "Contents/Resources/Folio.html"
    original = changed.read_bytes()
    changed.write_bytes(b"local change")
    attempt("differs from the official release")
    assert changed.read_bytes() == b"local change"
    changed.unlink()
    changed.symlink_to(sample)
    attempt("differs from the official release")
    changed.unlink()
    changed.write_bytes(original)
    attempt("Quit Folio", "2")
    assert not list(temp.glob("Folio * Update *"))
    assert index(app) == before
    output = Path(attempt())
    backup = output / "Previous version"
    assert (output / "Drag Folio here").resolve() == app.parent
    assert index(app) == before
    app = output / "Folio.app"
    assert index(backup / "Folio.app") == before
    assert index(app) == after
    attempt("already installed", selected=app)
    assert sample.read_bytes() == b"untouched"
    for installed in (app, backup / "Folio.app"):
        run("/usr/bin/codesign", "--verify", "--strict", "--deep", installed)
    print("Updated files and original backup match both releases. Signatures verified.")
    for scenario in ("welcome", "icons", "sprints"):
        run("node", HERE.parent.parent / f"tests/{scenario}.mjs", app / "Contents/MacOS/Folio")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as root:
        test(*(Path(path).resolve() for path in sys.argv[1:]), Path(root).resolve())
