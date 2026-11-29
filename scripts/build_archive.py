"""Package tracked source plus additions, excluding runtime/user data."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def main():
    output = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT.parent / 'navigator-115-sprint2-ready.zip'
    names = subprocess.check_output(['git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], cwd=ROOT).decode().split('\0')
    forbidden = {'.git', '.venv', '__pycache__', 'var', 'dist', 'node_modules'}
    files = []
    for name in sorted(set(names)):
        p = ROOT / name
        if not name or not p.is_file() or p.resolve() == output:
            continue
        if forbidden.intersection(p.relative_to(ROOT).parts) or p.suffix in {'.pyc', '.sqlite3', '.zip'} or p.name == '.env':
            continue
        if name.startswith(('data/real/', 'eval/cache/')):
            continue
        files.append(p)
    manifest = {'version': '0.2.0', 'source_commit': '13865c352be3cd04d3b24f7dde9fc23f18347ea7', 'sha256': {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}}
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for p in files:
            archive.write(p, 'navigator-115-sprint2/' + str(p.relative_to(ROOT)))
        archive.writestr('navigator-115-sprint2/PACKAGE-MANIFEST.json', json.dumps(manifest, ensure_ascii=False, indent=2))
    with zipfile.ZipFile(output) as archive:
        if archive.testzip() is not None:
            raise RuntimeError('ZIP integrity check failed')
    print(f'{output}: {len(files)} source files, {output.stat().st_size} bytes, sha256={hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    main()
