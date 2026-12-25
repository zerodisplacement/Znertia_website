#!/usr/bin/env python3
"""Upload a single file to an existing Internet Archive item using parallel
S3 multipart upload with per-part retries.

Credentials are read from IA_ACCESS_KEY and IA_SECRET_KEY (environment).
Never put credentials in this file or in workflow logs.
"""
import argparse
import base64
import hashlib
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import quote, urljoin

import requests

_print_lock = threading.Lock()


def log(msg):
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    with _print_lock:
        print(line, flush=True)


def request_follow(method, url, headers=None, data=None, timeout=(30, 300)):
    """Send a request, following redirects manually while keeping Authorization."""
    current = url
    for _ in range(8):
        resp = requests.request(
            method, current, headers=headers, data=data, timeout=timeout, allow_redirects=False
        )
        if resp.status_code in (301, 302, 303, 307, 308) and resp.headers.get("Location"):
            current = urljoin(current, resp.headers["Location"])
            continue
        return resp
    raise RuntimeError(f"too many redirects for {url}")


def file_md5(path, chunk_size=8 * 1024 * 1024):
    h = hashlib.md5()
    with open(path, "rb") as fh:
        while True:
            chunk = fh.read(chunk_size)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def item_file_matches(item, name, size, md5=None):
    try:
        resp = requests.get(f"https://archive.org/metadata/{item}", timeout=30)
        data = resp.json()
        for f in data.get("files", []):
            if f.get("name") != name:
                continue
            if str(f.get("size")) != str(size):
                continue
            if md5 and f.get("md5") and f.get("md5") != md5:
                continue
            return True
    except Exception as exc:
        log(f"metadata check skipped: {exc}")
    return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", required=True, help="local file to upload")
    parser.add_argument("--item", default="znertia-1.0", help="existing Internet Archive identifier")
    parser.add_argument("--remote-name", default=None, help="filename inside the item (defaults to basename)")
    parser.add_argument("--part-size-mib", type=int, default=16, help="multipart part size in MiB")
    parser.add_argument("--concurrency", type=int, default=8, help="parallel part uploads")
    parser.add_argument("--max-retries", type=int, default=6)
    parser.add_argument("--force", action="store_true", help="upload even if the item already has a matching file")
    args = parser.parse_args()

    access_key = os.environ.get("IA_ACCESS_KEY")
    secret_key = os.environ.get("IA_SECRET_KEY")
    if not access_key or not secret_key:
        raise SystemExit("IA_ACCESS_KEY and IA_SECRET_KEY must be set in the environment")

    local_path = os.path.abspath(args.file)
    if not os.path.isfile(local_path):
        raise SystemExit(f"file not found: {local_path}")
    remote_name = args.remote_name or os.path.basename(local_path)
    size = os.path.getsize(local_path)
    part_size = args.part_size_mib * 1024 * 1024
    total_parts = (size + part_size - 1) // part_size
    auth = f"LOW {access_key}:{secret_key}"
    auth_headers = {"Authorization": auth, "User-Agent": "znertia-ia-upload/1.0"}
    s3_url = f"https://s3.us.archive.org/{quote(args.item)}/{quote(remote_name)}"

    log(
        f"file={local_path} size={size} item={args.item} remote={remote_name} "
        f"parts={total_parts} part_size={part_size} concurrency={args.concurrency}"
    )

    local_md5 = file_md5(local_path)
    log(f"local md5={local_md5}")

    if not args.force and item_file_matches(args.item, remote_name, size, local_md5):
        log("matching file already present in item metadata; skipping upload")
        return

    # Validate access to the existing item.
    resp = request_follow("GET", f"https://s3.us.archive.org/{quote(args.item)}/", headers=auth_headers, timeout=60)
    if resp.status_code != 200:
        raise SystemExit(f"item {args.item} is not accessible with these credentials: HTTP {resp.status_code}")
    log("item accessible")

    # Start a multipart upload.
    init_headers = {
        **auth_headers,
        "x-archive-size-hint": str(size),
        "x-archive-keep-old-version": "0",
    }
    resp = request_follow("POST", s3_url + "?uploads", headers=init_headers, timeout=(30, 180))
    if resp.status_code != 200:
        raise SystemExit(f"initiate failed: HTTP {resp.status_code} {resp.text[:500]}")
    m = re.search(r"<UploadId>([^<]+)</UploadId>", resp.text, re.IGNORECASE)
    if not m:
        raise SystemExit(f"no UploadId in IA response: {resp.text[:500]}")
    upload_id = m.group(1)
    log(f"upload id={upload_id}")

    def upload_part(part_number):
        offset = (part_number - 1) * part_size
        with open(local_path, "rb") as fh:
            fh.seek(offset)
            data = fh.read(part_size)
        content_md5 = base64.b64encode(hashlib.md5(data).digest()).decode("ascii")
        headers = {
            **auth_headers,
            "Content-Length": str(len(data)),
            "Content-MD5": content_md5,
        }
        url = f"{s3_url}?partNumber={part_number}&uploadId={upload_id}"
        last_error = None
        for attempt in range(1, args.max_retries + 1):
            started = time.time()
            try:
                r = request_follow("PUT", url, headers=headers, data=data, timeout=600)
                if r.status_code == 200:
                    etag = r.headers.get("ETag")
                    if not etag:
                        raise RuntimeError("missing ETag")
                    elapsed = max(time.time() - started, 0.001)
                    log(
                        f"part {part_number:03d}/{total_parts:03d} ok "
                        f"({len(data)} bytes in {elapsed:.1f}s, {len(data)/elapsed/1048576:.2f} MiB/s)"
                    )
                    return part_number, etag
                last_error = f"HTTP {r.status_code} {r.text[:200]}"
                if r.status_code in (400, 403):
                    break
            except Exception as exc:
                last_error = f"{type(exc).__name__}: {exc}"
            if attempt < args.max_retries:
                delay = min(3 ** attempt, 30)
                log(f"part {part_number:03d} attempt {attempt} failed ({last_error}); retry in {delay}s")
                time.sleep(delay)
        raise RuntimeError(f"part {part_number} failed: {last_error}")

    parts = {}
    started_all = time.time()
    with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
        futures = {pool.submit(upload_part, n): n for n in range(1, total_parts + 1)}
        try:
            for fut in as_completed(futures):
                n, etag = fut.result()
                parts[n] = etag
                done_bytes = sum(
                    min(part_size, size - (p - 1) * part_size) for p in parts
                )
                elapsed = max(time.time() - started_all, 0.001)
                log(
                    f"progress {len(parts)}/{total_parts} parts, "
                    f"{done_bytes/1048576:.1f}/{size/1048576:.1f} MiB, "
                    f"{done_bytes/elapsed/1048576:.2f} MiB/s"
                )
        except Exception:
            for fut in futures:
                fut.cancel()
            raise

    # Complete the multipart upload.
    complete_xml = (
        "<CompleteMultipartUpload>"
        + "".join(
            f"<Part><PartNumber>{n}</PartNumber><ETag>{parts[n]}</ETag></Part>"
            for n in sorted(parts)
        )
        + "</CompleteMultipartUpload>"
    ).encode("utf-8")
    complete_headers = {
        **auth_headers,
        "Content-Type": "application/xml",
        "x-archive-queue-derive": "0",
        "x-archive-keep-old-version": "0",
    }
    for attempt in range(1, args.max_retries + 1):
        r = request_follow("POST", f"{s3_url}?uploadId={upload_id}", headers=complete_headers, data=complete_xml, timeout=(30, 600))
        if r.status_code == 200:
            log("multipart upload completed")
            log(f"https://archive.org/download/{args.item}/{remote_name}")
            return
        log(f"complete attempt {attempt} failed: HTTP {r.status_code} {r.text[:300]}")
        time.sleep(min(3 ** attempt, 30))
    raise SystemExit("failed to complete multipart upload")


if __name__ == "__main__":
    main()
