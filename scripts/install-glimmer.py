"""Optional on-device Folio assistant. Run on Apple silicon with Python 3.12."""
import argparse, hashlib, json, os, platform, shutil, subprocess, sys, tempfile
from pathlib import Path

os.umask(0o077)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--model", type=Path, help="Use an existing verified Metal INT4 text model.pte")
parser.add_argument("--destination", type=Path, default=Path.home()/".local/share/folio-glimmer",
                    help="Override for a separate test installation only")
args = parser.parse_args()
root = args.destination.expanduser().absolute()
if root.exists() or root.is_symlink():
    sys.exit("Destination exists. No files changed. Use a fresh directory.")
if sys.version_info[:2] != (3,12) or platform.machine() != "arm64" or sys.platform != "darwin" or int(platform.mac_ver()[0].split('.')[0]) < 26:
    sys.exit("Use native Apple silicon Python 3.12 on macOS 26 or later.")
if any(c.isspace() for c in str(root)):
    sys.exit("Choose an installation path without spaces for executable scripts.")
for tool in ("uv","node","npm","sandbox-exec"):
    if not shutil.which(tool):
        sys.exit("Install "+tool+" first. See the setup guide.")
if int(subprocess.check_output(["node","-p","process.versions.node.split('.')[0]"])) < 22:
    sys.exit("Install Node 22 or later.")
if shutil.disk_usage(Path.home()).free < 22 * 1024**3:
    sys.exit("Please allow at least 22 GiB of free space.")
rev="e4cab39bf92fded98bd502316b57d62662c3ca3d"
model_sha="43fa4068d0709a7c430ebed4ed8ee642a3778fc69f6767c6a038d0581ac37a6c"
repo="meta-models/Muse-Glimmer-1.5-30B-ExecuTorch"
wheel="muse_inference-0.1.0rc5-py3-none-macosx_26_0_arm64.whl"
wheel_sha="2f0146c46487c2c9b2af6ca2b2a69bbb0a9dcf53a111c9f31347d253b95852a8"
def run(*cmd):
    subprocess.run(cmd,check=True,cwd=root)
def verify(path,digest):
    with path.open("rb") as f:
        if hashlib.file_digest(f,"sha256").hexdigest()!=digest:
            sys.exit("Digest mismatch for "+path.name+". Installation stopped.")
def download(url,path,digest):
    run("/usr/bin/curl","-q","--proto","=https","--fail","--location","--retry","3","--progress-bar","-o",path,url)
    verify(path,digest)
root.mkdir(parents=True,mode=0o700)
python=root/"venv/bin/python"
run("uv","venv","--python",sys.executable,"venv")
with tempfile.TemporaryDirectory(dir=root) as d:
    whl=Path(d)/wheel
    download("https://github.com/meta-models/muse-inference/releases/download/v0.1.0rc5/"+wheel,whl,wheel_sha)
    run("uv","pip","install","--python",python,whl)
(root/"package.json").write_text(json.dumps({"private":True}))
run("npm","install","--no-audit","--no-fund","--ignore-scripts","--save-exact","@earendil-works/pi-coding-agent@1.10.0")
cache=root/"hf/hub"/("models--"+repo.replace("/","--"))
blob=cache/"blobs"/model_sha
blob.parent.mkdir(parents=True)
if args.model:
    original=args.model.expanduser().resolve(strict=True)
    if subprocess.run(["/bin/cp","-c",original,blob]).returncode:
        shutil.copyfile(original,blob)
    verify(blob,model_sha)
else:
    download("https://huggingface.co/"+repo+"/resolve/"+rev+"/metal-int4-text/model.pte",blob,model_sha)
model=cache/"snapshots"/rev/"metal-int4-text/model.pte"
model.parent.mkdir(parents=True)
model.symlink_to(os.path.relpath(blob,model.parent))
lib=root/"venv/lib/python3.12/site-packages/muse_inference"
(root/"models.yaml").write_text((lib/"models.yaml").read_text().replace("714575d0b22c7d1b8a2afe35830c648fa6157bb5",rev))
(root/"chat/extensions").mkdir(parents=True)
(root/"chat/extensions/muse-inference.js").symlink_to(lib/"pi.mjs")
for name in ("auth.json","settings.json","models-store.json"):
    (root/"chat"/name).write_text("{}\n")
(root/"serve.toml").write_text('''host = "127.0.0.1"
port = 18766
context = 65536
concurrency = 1
prefix_cache_entries = 2
prefix_checkpoint_prompt_end = "every"
dflash_n_draft = 7
[backends.metal]
dflash = true
helion_attention = true
device_optimized_linears = true
kv_storage = "q4_gs32_zpf16"
''')
(root/"local.sb").write_text('''(version 1)
(allow default)
(deny network-outbound)
(allow network-outbound (remote ip "localhost:18766"))
''')
(root/"bin").mkdir()
def executable(name,body):
    path=root/"bin"/name
    path.write_text("#!"+str(python)+" -I\n"+body)
    path.chmod(0o700)
executable("pi",'''import json, os, sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
meta=json.loads(os.environ["MUSE_INFERENCE_PI_MODEL"])
if meta.get("baseUrl")!="http://127.0.0.1:18766/v1" or meta.get("id")!="glimmer_1_5":
    sys.exit("Unexpected local endpoint")
agent=str(root/"node_modules/.bin/pi")
os.environ["PATH"]=os.environ.pop("FOLIO_NODE_PATH")
os.execv(agent,[agent,*sys.argv[1:],"--offline","--no-extensions","--no-mcp","--no-skills","--no-prompt-templates","--no-themes","--models","muse-inference/glimmer_1_5","--thinking","low","--no-approve","--no-tools","--no-context-files","--system-prompt","You are a local writing assistant. Use UK English. You have no tools.","--no-session","-p"])
''')
executable("glimmer-status",'''import subprocess
from importlib.metadata import version
busy=subprocess.run(["/usr/sbin/lsof","-nP","-t","-iTCP:18766","-sTCP:LISTEN"],stdout=subprocess.DEVNULL).returncode==0
print("Muse Glimmer 1.5 30B · Metal INT4 ·",version("muse-inference"),"· port 18766", "in use" if busy else "idle")
''')
executable("glimmer-chat","model="+repr(str(model))+"\nnode_path="+repr(str(Path(shutil.which("node")).parent))+'''\nimport fcntl,os,sys,subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[1]
if sys.argv[1:]!=["--no-session","-p"]:
    sys.exit("Provide a question on standard input with --no-session -p")
lock=(root/"lock").open("a")
try:
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit("Glimmer in use")
os.set_inheritable(lock.fileno(),True)
if subprocess.run(["/usr/sbin/lsof","-nP","-t","-iTCP:18766","-sTCP:LISTEN"],stdout=subprocess.DEVNULL).returncode==0:
    sys.exit("Port 18766 occupied")
env={k:v for k,v in os.environ.items() if k in "HOME USER LOGNAME TMPDIR SHELL TERM LANG LC_ALL NO_COLOR".split()}
path=node_path+":/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
env.update(PATH=str(root/"bin")+":"+path,FOLIO_NODE_PATH=path,HF_HOME=str(root/"hf"),HF_HUB_OFFLINE="1",HF_HUB_DISABLE_TELEMETRY="1",PI_OFFLINE="1",PI_CODING_AGENT_DIR=str(root/"chat"),MUSE_INFERENCE_CATALOG=str(root/"models.yaml"),NO_PROXY="127.0.0.1,localhost")
cmd=["/usr/bin/sandbox-exec","-f",str(root/"local.sb"),str(root/"venv/bin/python"),"-I","-m","muse_inference","serve","pi","--config",str(root/"serve.toml"),"--model",model]
os.execve(cmd[0],cmd,env)
''')
print("Verified Glimmer files. Test with",root/"bin/glimmer-status")
