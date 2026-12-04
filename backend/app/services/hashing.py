"""Streaming multi-digest hashing of evidence.

Reads the file once and computes MD5, SHA1, and SHA256 simultaneously, so even a
multi-hundred-GB image is hashed in a single pass with bounded memory. For a
fragmented acquisition (EWF/raw segment set) the parts are streamed in image
order through one set of hashers, yielding a single digest over the whole logical
image — the same value a reassembled single file would produce.
"""

from __future__ import annotations

import hashlib
from collections.abc import Iterable
from pathlib import Path

_CHUNK = 8 * 1024 * 1024  # 8 MiB


def compute_hashes_multi(paths: Iterable[Path], chunk_size: int = _CHUNK) -> dict[str, str]:
    """MD5/SHA1/SHA256 over the ordered concatenation of ``paths`` in one pass."""
    md5 = hashlib.md5()  # noqa: S324 - required for forensic interoperability, not security
    sha1 = hashlib.sha1()  # noqa: S324 - required for forensic interoperability
    sha256 = hashlib.sha256()
    for path in paths:
        with path.open("rb") as fh:
            while chunk := fh.read(chunk_size):
                md5.update(chunk)
                sha1.update(chunk)
                sha256.update(chunk)
    return {"md5": md5.hexdigest(), "sha1": sha1.hexdigest(), "sha256": sha256.hexdigest()}


def compute_hashes(path: Path, chunk_size: int = _CHUNK) -> dict[str, str]:
    return compute_hashes_multi([path], chunk_size)
