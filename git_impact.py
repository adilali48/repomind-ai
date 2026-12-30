"""Read committed Python blobs without checking out either revision."""

import os
import subprocess


def git(root, *args, data=None):
    try:
        result = subprocess.run(
            ["git", "-C", str(root), *args], input=data, capture_output=True, check=True
        )
    except subprocess.CalledProcessError as exc:
        raise ValueError(exc.stderr.decode(errors="replace").strip()) from exc
    except OSError as exc:
        raise ValueError(f"Cannot start Git: {exc}") from exc
    return result.stdout


def resolve(root, ref):
    return git(root, "rev-parse", "--verify", "--end-of-options",
               ref + "^{commit}").decode().strip()


def snapshot(root, commit):
    """Index regular Python files relative to the selected import root."""
    entries = {}
    for record in git(root, "ls-tree", "-rz", commit, "--", ".").split(b"\0"):
        if not record:
            continue
        metadata, name = record.split(b"\t", 1)
        mode, kind, oid = metadata.split()
        if mode in (b"100644", b"100755") and name.endswith(b".py"):
            entries[os.fsdecode(name)] = (mode, oid)
    return entries


def read_blobs(root, ids):
    """Fetch unique objects in one process, respecting binary record sizes."""
    if not ids:
        return {}
    payload = b"".join(oid + b"\n" for oid in sorted(ids))
    data = git(root, "cat-file", "--batch", data=payload)
    blobs = {}
    offset = 0
    for oid in sorted(ids):
        end = data.index(b"\n", offset)
        actual, kind, size = data[offset:end].split()
        offset = end + 1
        if actual != oid or kind != b"blob":
            raise ValueError("Unexpected Git object")
        blobs[oid] = data[offset:offset + int(size)]
        offset += int(size) + 1
    return blobs
