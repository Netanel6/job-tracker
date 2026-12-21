"""Print a deterministic Cloud Run Python loader, without credentials or deployment."""
import base64
import json
from pathlib import Path
import zlib

FILES = ("diagnostics.py", "jobs_only.py", "firestore_io.py", "jobs_scan.py", "scan.py", "public_referrals.py", "tau_jobs.py", "registry.json")

def build():
    root = Path(__file__).resolve().parent
    files = {name: (root / name).read_text(encoding="utf-8") for name in FILES}
    for name, source in files.items():
        if name.endswith(".py"):
            compile(source, name, "exec")
    packed = base64.b64encode(zlib.compress(json.dumps(files, sort_keys=True).encode(), 9)).decode()
    return (
        "import base64,json,zlib,tempfile,pathlib,runpy,sys;"
        "p=pathlib.Path(tempfile.mkdtemp());"
        f"f=json.loads(zlib.decompress(base64.b64decode({packed!r})));"
        "[(p/k).write_text(v,encoding='utf-8') for k,v in f.items()];"
        "sys.path.insert(0,str(p));runpy.run_path(str(p/'jobs_only.py'),run_name='__main__')"
    )

if __name__ == "__main__":
    print(build())
