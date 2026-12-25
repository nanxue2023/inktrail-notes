"""Package reviewed InkTrail assets without copying a profile, Git metadata or exports."""
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
VERSION = json.loads((ROOT / "extension/manifest.json").read_text(encoding="utf-8"))["version"]
RUNTIME = [
    "manifest.json", "worker.js", "bridge.js", "reader.js", "model.js",
    "panel.html", "panel.css", "panel.js", "icons/logo.svg",
    "icons/16.png", "icons/32.png", "icons/48.png", "icons/128.png",
]
SOURCE = [
    ".gitignore", "README.md", "LICENSE", "PRIVACY.md", "package.py",
    "tests/article.html", "tests/browser.py", "tests/model.test.mjs",
    "docs/empty.png", "docs/notes.png", "docs/editor.png", "docs/preview.png",
] + ["extension/" + path for path in RUNTIME]


def package(name, files):
    output = ROOT / "dist" / f"InkTrail-{VERSION}-{name}.zip"
    output.parent.mkdir(exist_ok=True)
    with ZipFile(output, "w") as archive:
        for filename, source in files.items():
            path = ROOT / source
            if path.is_symlink() or not path.resolve().is_relative_to(ROOT):
                raise ValueError(source)
            info = ZipInfo(filename)
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED)
    with ZipFile(output) as archive:
        assert archive.testzip() is None
        assert set(archive.namelist()) == set(files)
    print(output.name, output.stat().st_size, "bytes")


if __name__ == "__main__":
    package("Chrome", {**{p: "extension/" + p for p in RUNTIME}, "LICENSE": "LICENSE"})
    package("Source", {"inktrail-notes/" + p: p for p in SOURCE})
