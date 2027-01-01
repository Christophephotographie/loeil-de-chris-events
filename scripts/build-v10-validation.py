#!/usr/bin/env python3
"""Build the static assets for the dedicated V10 Cloudflare Pages project."""

import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
SUPABASE_URL = "https://kfmznlbaahvmvncbdbco.supabase.co"
SUPABASE_KEY = "sb_publishable_L3fOCiHpiGVf8F25ZSpL9w_24mI6o94"
ASSETS = (
    "accueil.html", "manifest.webmanifest", "pwa.css", "spontaneous.js",
    "site-links.js", "guest-install.js", "code-entry.js", "photo-workspace.js", "assets/marseille-vieux-port.jpg",
    "assets/allura-latin.woff2", "assets/allura-OFL.txt", "assets/apple-touch-icon.png",
    "assets/pwa-192.png", "assets/pwa-512.png",
    "assets/loeil-icon-v2-180.png", "assets/loeil-icon-v2-192.png", "assets/loeil-icon-v2-512.png",
    "assets/vendor/heic-to-1.4.2.js", "assets/vendor/heic-to-LICENSE.txt",
    "assets/vendor/supabase-js-2.89.0.min.js", "assets/vendor/supabase-js-LICENSE",
    "assets/vendor/qrcodejs-1.0.0.min.js", "assets/vendor/qrcodejs-LICENSE",
)


def files(instagram_url):
    config = {
        "url": SUPABASE_URL,
        "key": SUPABASE_KEY,
        "accessUrl": "/spontaneous-access",
    }
    public_config = f"window.spontaneousConfig = {json.dumps(config)};\n"
    if instagram_url:
        if not re.fullmatch(r"https://(?:www\.)?instagram\.com/[A-Za-z0-9._]+/?", instagram_url):
            raise ValueError("Indiquez l’URL HTTPS du profil Instagram sans paramètres.")
        public_config += f"window.loeilInstagramUrl = {json.dumps(instagram_url)};\n"

    for asset in ASSETS + ("index.html",):
        content = (ROOT / asset).read_bytes()
        if b"pvebijcqrecvqsfsmrep" in content or b"sb_secret_" in content:
            raise ValueError(f"Configuration interdite dans {asset}")
        yield asset, content
    yield "spontaneous-config.js", public_config.encode()
    yield "_headers", (
        "/*\n"
        "  X-Robots-Tag: noindex, nofollow\n"
        "  Referrer-Policy: no-referrer\n"
        "  X-Content-Type-Options: nosniff\n"
        "  Permissions-Policy: camera=(self), microphone=(), geolocation=()\n"
        "  Cross-Origin-Opener-Policy: same-origin\n"
        "  Cross-Origin-Resource-Policy: same-origin\n"
        f"  Content-Security-Policy: default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; "
        f"script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        f"media-src 'self' blob:; connect-src 'self' {SUPABASE_URL}; font-src 'self'\n"
        "/spontaneous-config.js\n"
        "  Cache-Control: no-cache\n"
    ).encode()
    yield "_redirects", b"/photographe /index.html?admin=1 302\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Nouveau dossier ou fichier .zip")
    parser.add_argument("--instagram-url")
    args = parser.parse_args()
    try:
        assets = dict(files(args.instagram_url))
        if args.output.suffix == ".zip":
            with ZipFile(args.output, mode="x", compression=ZIP_DEFLATED) as archive:
                for name, content in assets.items():
                    archive.writestr(name, content)
        else:
            args.output.mkdir()
            for name, content in assets.items():
                destination = args.output / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(content)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
