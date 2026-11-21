#!/usr/bin/env python3
"""Build a static, fail-closed validation archive for Cloudflare Pages."""

import argparse
import ipaddress
import json
import re
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
PRODUCTION_REF = "pvebijcqrecvqsfsmrep"
PRODUCTION_URL = f"https://{PRODUCTION_REF}.supabase.co"
DISABLED_EVENTS = "https://events-disabled.invalid"
ASSETS = (
    "accueil.html", "manifest.webmanifest", "pwa.css", "spontaneous.js", "site-links.js", "code-entry.js",
    "assets/marseille-vieux-port.jpg", "assets/allura-latin.woff2", "assets/allura-OFL.txt", "assets/apple-touch-icon.png", "assets/pwa-192.png", "assets/pwa-512.png",
)


def https_url(value, *, supabase=False):
    url = urlsplit(value)
    if (url.scheme != "https" or not url.hostname or url.netloc != url.hostname
            or url.query or url.fragment):
        raise ValueError("Utilisez une URL HTTPS sans identifiants, port, paramètres ou fragment.")
    if PRODUCTION_REF in url.hostname:
        raise ValueError("Le projet Supabase de production est interdit.")
    if supabase and (not re.fullmatch(r"[a-z0-9]{20}\.supabase\.co", url.hostname)
                     or url.path not in ("", "/")):
        raise ValueError("Indiquez l’URL racine d’un projet Supabase isolé.")
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", url.hostname):
        raise ValueError("Nom d’hôte invalide.")
    try:
        ipaddress.ip_address(url.hostname)
    except ValueError:
        pass
    else:
        raise ValueError("Utilisez un nom d’hôte HTTPS.")
    if not supabase and url.path != "/spontaneous-access":
        raise ValueError("L’URL de la passerelle doit se terminer par /spontaneous-access.")
    return value.rstrip("/")


def publishable(key):
    if not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", key or ""):
        raise ValueError("Seules les clés Supabase sb_publishable_… sont acceptées.")
    return key


def build(args):
    source = (ROOT / "index.html").read_text(encoding="utf-8")
    if source.count(PRODUCTION_URL) != 3:
        raise ValueError("Les références Supabase d’origine ont changé. Revoir le paquet.")
    legacy = re.search(
        r"supabase\.createClient\('" + re.escape(PRODUCTION_URL) + r"','([^']+)'\)", source
    )
    owner = re.search(r"const uid='([0-9a-f-]{36})'", source)
    if not legacy or not owner:
        raise ValueError("Configuration Événements introuvable.")
    if legacy[1] in (args.supabase_key, args.events_key):
        raise ValueError("La clé publiable de production est interdite.")

    config = None
    origins = set()
    if args.supabase_url or args.supabase_key or args.access_url:
        url = https_url(args.supabase_url or "", supabase=True)
        config = {"url": url, "key": publishable(args.supabase_key)}
        origins.add(url)
        if args.access_url:
            config["accessUrl"] = https_url(args.access_url)
            access = urlsplit(config["accessUrl"])
            origins.add(f"{access.scheme}://{access.netloc}")

    if any((args.events_url, args.events_key, args.events_owner)):
        events_url = https_url(args.events_url or "", supabase=True)
        events_key = publishable(args.events_key)
        events_owner = str(UUID(args.events_owner or ""))
        origins.add(events_url)
    else:
        events_url = DISABLED_EVENTS
        events_key = "sb_publishable_validation_disabled"
        events_owner = "00000000-0000-4000-8000-000000000000"
        source = source.replace(
            '<div id="eventAccessForm" class="hidden">',
            '<div id="eventAccessForm" class="hidden"><p>Les événements ne sont pas raccordés à ce site de validation.</p>',
        )
        source = source.replace(
            "</head>",
            "<style>#adminLogin,#adminTabs,#eventWorkspace,#gallery{display:none!important}</style></head>",
        )
    source = source.replace(PRODUCTION_URL, events_url).replace(legacy[1], events_key).replace(owner[1], events_owner)
    if PRODUCTION_REF in source or legacy[1] in source or owner[1] in source:
        raise ValueError("Une référence à la production subsiste dans le paquet.")
    policy = "connect-src 'self'" + "".join(f" {origin}" for origin in sorted(origins))
    source = source.replace(
        '<meta charset="utf-8">',
        f'<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{policy}">',
        1,
    )

    # Only this allowlist reaches Pages. Repository docs, SQL and secrets stay out.
    public_config = f"window.spontaneousConfig = {json.dumps(config)};\n"
    public_config += f"window.loeilValidationEvents = {json.dumps(events_url != DISABLED_EVENTS)};\n"
    if args.instagram_url:
        instagram = urlsplit(args.instagram_url)
        if (instagram.scheme != "https" or instagram.netloc not in ("instagram.com", "www.instagram.com")
                or instagram.query or instagram.fragment or not re.fullmatch(r"/[A-Za-z0-9._]+/?", instagram.path)):
            raise ValueError("Indiquez l’URL HTTPS du profil Instagram, sans paramètres.")
        public_config += f"window.loeilInstagramUrl = {json.dumps(args.instagram_url)};\n"
    with ZipFile(args.output, mode="x", compression=ZIP_DEFLATED) as archive:
        for asset in ASSETS:
            archive.write(ROOT / asset, asset)
        archive.writestr("index.html", source)
        archive.writestr("spontaneous-config.js", public_config)
        archive.writestr("_headers", "/*\n  X-Robots-Tag: noindex, nofollow\n  Referrer-Policy: no-referrer\n")
        archive.writestr("_redirects", "/photographe /index.html?admin=1 302\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Nouveau fichier ZIP, jamais écrasé")
    parser.add_argument("--supabase-url")
    parser.add_argument("--supabase-key")
    parser.add_argument("--access-url")
    parser.add_argument("--events-url")
    parser.add_argument("--events-key")
    parser.add_argument("--events-owner")
    parser.add_argument("--instagram-url")
    try:
        build(parser.parse_args())
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
