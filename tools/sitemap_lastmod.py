#!/usr/bin/env python3
"""Aggiorna i <lastmod> di sitemap.xml in base al contenuto delle pagine.

Per ogni <loc> della sitemap calcola un'impronta della pagina:
title + meta description + testo del contenuto principale (<main>, o <body>
senza header/nav/footer). Restano fuori script, stili, form, bottoni
(classi btn*), box di invito (seo-cta*) e liste di pagine correlate (seo-rel*):
cambiare un bottone, il menu o il footer NON sposta il lastmod.

Il lastmod e' la data del commit piu' recente in cui l'impronta della pagina
e' cambiata, letta dalla storia git (niente file di stato da tenere a mano).
Se il file nel working tree ha un'impronta diversa dall'ultimo commit
(modifica non ancora committata) il lastmod e' oggi.

Uso:  python3 tools/sitemap_lastmod.py [--check]
  --check  non scrive, esce con 1 se qualche lastmod andrebbe cambiato.
Serve la storia completa (in CI: actions/checkout con fetch-depth: 0).
"""
import datetime
import hashlib
import html
import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITEMAP = ROOT / "sitemap.xml"
BASE = "https://home-staged.ai"

SKIP_TAGS = {"script", "style", "noscript", "form", "button", "template",
             "header", "nav", "footer"}
SKIP_CLASS = re.compile(r"(^|\s)(btn|seo-cta|seo-rel)[\w-]*", re.I)
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link",
        "meta", "param", "source", "track", "wbr"}


class Fingerprint(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = []
        self.desc = ""
        self.in_title = False
        self.has_main = False
        self.main_depth = 0   # >0 dentro <main>
        self.body = False
        self.skip_stack = []  # tag che aprono una zona esclusa
        self.stack = []
        self.main_text = []
        self.body_text = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "title":
            self.in_title = True
        if tag == "meta" and (a.get("name") or "").lower() == "description":
            self.desc = a.get("content") or ""
        if tag in VOID:
            if tag == "img" and not self.skip_stack:
                alt = a.get("alt") or ""
                if alt:
                    self._text(alt)
            return
        if tag == "body":
            self.body = True
        self.stack.append(tag)
        if tag == "main":
            self.has_main = True
            self.main_depth += 1
        cls = a.get("class") or ""
        if self.skip_stack or tag in SKIP_TAGS or SKIP_CLASS.search(cls):
            self.skip_stack.append(len(self.stack))

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
        if tag in VOID:
            return
        # chiude fino al tag corrispondente (HTML tollerante)
        if tag not in self.stack:
            return
        while self.stack:
            depth = len(self.stack)
            t = self.stack.pop()
            if self.skip_stack and self.skip_stack[-1] == depth:
                self.skip_stack.pop()
            if t == "main":
                self.main_depth -= 1
            if t == tag:
                break

    def _text(self, data):
        if self.main_depth > 0:
            self.main_text.append(data)
        elif self.body:
            self.body_text.append(data)

    def handle_data(self, data):
        if self.in_title:
            self.title.append(data)
            return
        if self.skip_stack:
            return
        self._text(data)

    def digest(self):
        content = self.main_text if self.has_main else self.body_text
        norm = lambda s: re.sub(r"\s+", " ", html.unescape(s)).strip()
        parts = [norm("".join(self.title)), norm(self.desc),
                 norm(" ".join(content))]
        return hashlib.sha1("\n".join(parts).encode("utf-8")).hexdigest()


def fingerprint(text):
    p = Fingerprint()
    p.feed(text)
    p.close()
    return p.digest()


def loc_to_file(loc):
    path = loc[len(BASE):] if loc.startswith(BASE) else loc
    path = path.lstrip("/")
    if path == "" or path.endswith("/"):
        path += "index.html"
    return path


def git(*args):
    return subprocess.run(["git", "-C", str(ROOT), *args], check=True,
                          capture_output=True, text=True).stdout


def content_date(rel):
    """Data (AAAA-MM-GG) dell'ultimo cambio di impronta della pagina."""
    f = ROOT / rel
    current = fingerprint(f.read_text(encoding="utf-8", errors="replace"))
    log = git("log", "--follow", "--format=%H %cs", "--", rel).split("\n")
    commits = [l.split() for l in log if l.strip()]
    if not commits:
        return datetime.date.today().isoformat()  # file nuovo, non committato
    last_date = None
    newer = current
    for sha, date in commits:  # dal piu' recente al piu' vecchio
        try:
            blob = git("show", f"{sha}:{rel}")
        except subprocess.CalledProcessError:
            # rinominato: --follow lo trova con un altro nome, prendo la data
            return last_date or date
        fp = fingerprint(blob)
        if fp != newer:
            # il commit successivo (piu' recente) ha cambiato il contenuto
            break
        last_date = date
        newer = fp
    if last_date is None:
        # il working tree e' diverso dall'ultimo commit
        return datetime.date.today().isoformat()
    return last_date


def main():
    check = "--check" in sys.argv
    shallow = git("rev-parse", "--is-shallow-repository").strip()
    if shallow == "true":
        sys.exit("Storia git incompleta: serve fetch-depth: 0")
    xml = SITEMAP.read_text(encoding="utf-8")
    changed = []

    def repl(m):
        block = m.group(0)
        loc = re.search(r"<loc>([^<]+)</loc>", block).group(1).strip()
        rel = loc_to_file(loc)
        if not (ROOT / rel).is_file():
            print(f"ATTENZIONE: file mancante per {loc}", file=sys.stderr)
            return block
        new = content_date(rel)
        old = re.search(r"<lastmod>([^<]*)</lastmod>", block)
        if old and old.group(1).strip() == new:
            return block
        changed.append((loc, old.group(1) if old else "-", new))
        if old:
            return block.replace(old.group(0), f"<lastmod>{new}</lastmod>")
        return block.replace("</loc>", f"</loc>\n    <lastmod>{new}</lastmod>", 1)

    out = re.sub(r"<url>.*?</url>", repl, xml, flags=re.S)
    for loc, o, n in changed:
        print(f"{loc}: {o} -> {n}")
    print(f"{len(changed)} lastmod da aggiornare")
    if check:
        sys.exit(1 if changed else 0)
    if changed:
        SITEMAP.write_text(out, encoding="utf-8")


if __name__ == "__main__":
    main()
