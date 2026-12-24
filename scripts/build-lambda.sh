#!/usr/bin/env bash
# Builds backend/build/lambda.zip for Python 3.13 on arm64. The same input always gives the same file.
set -euo pipefail
cd "$(dirname "$0")/../backend"

rm -rf build
mkdir -p build/package
uv export --quiet --frozen --no-dev --no-emit-project --output-file build/requirements.txt
uv pip install --quiet --require-hashes --requirement build/requirements.txt --target build/package \
  --python-version 3.13 --python-platform aarch64-manylinux_2_28 --only-binary :all:
cp -R app build/package/app

uv run --no-project --python 3.13 python - <<'PY'
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path("build/package")
with ZipFile("build/lambda.zip", "w") as archive:
    for path in sorted(root.rglob("*")):
        name = path.relative_to(root)
        if not path.is_file() or "__pycache__" in name.parts or name.parts[0] == "bin" or name.name.startswith("."):
            continue
        info = ZipInfo(str(name), (1980, 1, 1, 0, 0, 0))
        info.external_attr = 0o644 << 16
        archive.writestr(info, path.read_bytes(), ZIP_DEFLATED)
PY
du -h build/lambda.zip
