"""Build the optional Folio transcription engine for this Mac. No microphone, daemon or account."""

from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib, os, subprocess, shutil, tarfile

os.umask(0o077)
workspace = Path.home() / "Library/Application Support/Folio"
target = workspace / "Speech"
workspace.mkdir(exist_ok=True, parents=True, mode=0o700)
if target.exists() or target.is_symlink():
    raise SystemExit("Folio speech tools already present. Left unchanged.")
if not Path("/opt/homebrew/bin/ffmpeg").is_file():
    raise SystemExit("The local audio converter is unavailable.")


def fetch(url, path, digest):
    subprocess.run(
        [
            "/usr/bin/curl",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--max-time",
            "900",
            "--connect-timeout",
            "25",
            "-fsSL",
            "--retry",
            "3",
            url,
            "-o",
            str(path),
        ],
        check=True,
    )
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest:
            raise ValueError("Unexpected file digest")


with TemporaryDirectory(prefix=".speech-", dir=workspace) as scratch:
    stage = Path(scratch)
    source = stage / "source.tar.gz"
    output = stage / "Speech"
    output.mkdir()
    # Published checksum for whisper.cpp 1.9.6 from the Homebrew formula.
    fetch(
        "https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v1.9.6.tar.gz",
        source,
        "7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445",
    )
    with tarfile.open(source) as archive:
        archive.extractall(stage, filter="data")
    root = stage / "whisper.cpp-1.9.6"
    cmake = (
        ["uvx", "--from", "cmake==4.5.1", "cmake"] if shutil.which("uvx") else ["cmake"]
    )
    subprocess.run(
        cmake
        + [
            "-S",
            str(root),
            "-B",
            str(stage / "build"),
            "-DCMAKE_BUILD_TYPE=Release",
            "-DBUILD_SHARED_LIBS=OFF",
            "-DGGML_METAL=ON",
            "-DGGML_METAL_EMBED_LIBRARY=ON",
            "-DWHISPER_BUILD_TESTS=OFF",
            "-DWHISPER_BUILD_SERVER=OFF",
        ],
        check=True,
    )
    subprocess.run(
        cmake
        + [
            "--build",
            str(stage / "build"),
            "--target",
            "whisper-cli",
            "--config",
            "Release",
            "-j",
            "5",
        ],
        check=True,
    )
    exe = output / "whisper-cli"
    shutil.copy2(stage / "build/bin/whisper-cli", exe)
    shutil.copy2(root / "LICENSE", output / "whisper.cpp-LICENSE")
    subprocess.run(["/usr/bin/codesign", "-f", "-s", "-", exe], check=True)
    subprocess.run(["/usr/bin/codesign", "--verify", "--strict", exe], check=True)
    subprocess.run(
        [exe, "--help"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=True,
    )
    # The model is held separately from workspace data and is verified against the upstream LFS object.
    print("Executable built. Downloading the multilingual model.", flush=True)
    fetch(
        "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
        output / "ggml-small.bin",
        "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    )
    output.rename(target)
print("Folio speech engine installed and model verified.")
