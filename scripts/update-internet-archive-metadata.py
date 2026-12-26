#!/usr/bin/env python3
"""Replace the old Znertia website URL in an Internet Archive item's metadata.

Reads the item's public metadata, builds a JSON Patch for every metadata field
that still contains the old workers.dev URL, and submits it through the
Internet Archive Metadata Write API using IA_ACCESS_KEY / IA_SECRET_KEY.
"""
import argparse
import json
import os

import requests

OLD_URL = "https://znertia.zerodisplacement-co.workers.dev/"
NEW_URL = "https://znertia.zerodisplacement.workers.dev/"


def replace_url(value):
    if isinstance(value, str):
        return value.replace(OLD_URL, NEW_URL)
    if isinstance(value, list):
        return [replace_url(v) for v in value]
    if isinstance(value, dict):
        return {k: replace_url(v) for k, v in value.items()}
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--item", default="znertia-1.0", help="Internet Archive item identifier")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    read_url = f"https://archive.org/metadata/{args.item}"
    resp = requests.get(read_url, timeout=60)
    resp.raise_for_status()
    metadata = resp.json().get("metadata", {})

    patch = []
    for key, value in metadata.items():
        if key in ("identifier", "mediatype"):
            continue
        new_value = replace_url(value)
        if new_value != value:
            patch.append({"op": "replace", "path": f"/{key}", "value": new_value})

    if not patch:
        print(f"No metadata fields for {args.item} contain {OLD_URL}; nothing to update.")
        return

    print(f"Fields to update for {args.item}: {', '.join(p['path'] for p in patch)}")
    if args.dry_run:
        return

    access_key = os.environ.get("IA_ACCESS_KEY")
    secret_key = os.environ.get("IA_SECRET_KEY")
    if not access_key or not secret_key:
        raise SystemExit("IA_ACCESS_KEY and IA_SECRET_KEY must be set in the environment")

    write = requests.post(
        read_url,
        data={"-target": "metadata", "-patch": json.dumps(patch)},
        headers={
            "Authorization": f"LOW {access_key}:{secret_key}",
            "User-Agent": "znertia-ia-metadata/1.0",
        },
        timeout=90,
    )
    print(f"HTTP {write.status_code}: {write.text[:500]}")
    write.raise_for_status()
    result = write.json()
    if not result.get("success"):
        raise SystemExit(f"Metadata update failed: {result.get('error', result)}")
    print(f"Metadata update queued (task_id={result.get('task_id')})")


if __name__ == "__main__":
    main()
