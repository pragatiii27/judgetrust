import tomllib
from pathlib import Path

from app import __version__


def test_version_matches_pyproject_and_frontend():
    root = Path(__file__).resolve().parents[1]
    py = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    import json

    fe = json.loads((root.parent / "frontend" / "package.json").read_text(encoding="utf-8"))["version"]
    assert __version__ == py == fe
