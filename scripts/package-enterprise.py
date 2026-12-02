"""Package one verified production web build for an Enterprise GitHub release."""

import argparse
import json
import re
import subprocess
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

TARGETS = {
    "chrome": "chromium.zip",
    "firefox": "firefox-unsigned-test.xpi",
    "safari": "macos-safari-web-test.zip",
}


def release_version():
    project = json.loads(Path("package.json").read_bytes())
    return f"{project['version']}.{project['enterpriseRevision']}"


def filename(version, browser):
    return f"voyager-enterprise-{version}-{TARGETS[browser]}"


def verify_set(directory):
    version = release_version()
    names = {filename(version, target) for target in TARGETS}
    if names != {path.name for path in directory.iterdir()}:
        raise ValueError("Release must contain exactly one package for each platform")
    for name in sorted(names):
        with ZipFile(directory / name) as archive:
            manifest = json.loads(archive.read("manifest.json"))
            if manifest["version"] != version or archive.testzip() is not None:
                raise ValueError(f"Invalid release package: {name}")
            print(name)


def package(browser, destination):
    root = Path(f"dist_{browser}")
    manifest = json.loads((root / "manifest.json").read_bytes())
    version = manifest["version"]
    if not re.fullmatch(r"[0-9]+(?:\.[0-9]+){3}", version):
        raise ValueError(f"Expected a four-part Enterprise version, got {version!r}")

    if version != release_version():
        raise ValueError(f"{root} was built for a different Enterprise release")

    subprocess.run(["node", "scripts/verify-release-privacy.mjs", root], check=True)
    files = sorted(path for path in root.rglob("*") if path.is_file())
    entries = [manifest["action"]["default_popup"], "_locales/en/messages.json"]
    background = manifest["background"]
    entries.extend(background.get("scripts", []))
    if "service_worker" in background:
        entries.append(background["service_worker"])
    for script in manifest["content_scripts"]:
        entries.extend(script.get("js", []))
        entries.extend(script.get("css", []))
    if not any(
        "https://vertexaisearch.cloud.google.com/*" in script["matches"]
        and "contentStyle.css" in script.get("css", [])
        for script in manifest["content_scripts"]
    ):
        raise ValueError("Enterprise content script missing")

    destination.mkdir(parents=True, exist_ok=True)
    archive = destination / filename(version, browser)
    with ZipFile(archive, "w", compression=ZIP_DEFLATED) as output:
        for path in files:
            output.write(path, path.relative_to(root).as_posix())
    with ZipFile(archive) as output:
        missing = set(entries) - set(output.namelist())
        if missing or output.testzip() is not None:
            raise ValueError(f"Invalid release archive {archive}; missing entries: {missing}")

    return archive


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("browser", nargs="?", choices=TARGETS)
    mode.add_argument("--verify-set", action="store_true")
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    if args.verify_set:
        verify_set(args.destination)
    else:
        print(package(args.browser, args.destination))
