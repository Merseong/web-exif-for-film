# web-exif-for-film

Browser-only EXIF batch editor for scanned film images.

Upload JPEGs, configure EXIF tags (manually or via presets), apply them in bulk, and download as ZIP. No server — everything runs client-side.

## Features

- **3-step flow** — Add photos → Choose EXIF → Download. Originals are never modified; EXIF is written fresh on every download.
- **Film presets** — Film name + ISO in one tap, recently used films first, search by name or ISO
- **Camera / lens presets** — Groups of values per EXIF tag (Make, FocalLength, LensModel …), tap again to deselect
- **Date taken** — Writes DateTimeOriginal, optionally +1 minute per frame in file-name order so photo apps keep the roll in order
- **Type-aware values** — Rational tags accept `2.8`, `f/2.8`, `1/125`; integers and dates are validated; non-ASCII text is written as UTF-8
- **Before / after preview** — Open any photo to compare its current EXIF with what will be written
- **ZIP download** — Whole roll as one ZIP with progress, or single files; optional file-name prefix
- **Preset backup** — Export to JSON, import with per-item selection or replace everything
- **i18n** — Korean, English, Japanese
- **Light / Dark theme** — System preference or manual toggle

## Getting Started

No build step. Serve with any static server:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000` in a browser.

## Single-File Build

Bundle the entire app into one self-contained HTML file (all JS modules, CSS, and CDN dependencies — piexifjs & JSZip — inlined). Requires Node.js, no dependencies to install:

```bash
node build-single.mjs
```

Output: `build/exif-editor.html`. Open it directly in any browser with no server, or distribute it as a single offline file.

## Progress

- [x] EXIF editing on browser (piexifjs)
- [x] Preset system with localStorage persistence
- [x] Export / Import / Merge presets (JSON)
- [x] ZIP batch download (JSZip)
- [x] i18n (ko / en / ja)
- [x] Light / Dark / System theme
- [x] EXIF viewer (before / after per photo)
- [x] PWA setting (manifest + service worker, icons TBD)
- [ ] CD setting

## License

[MIT](LICENSE)

## References

- [exiftool.org — EXIF Tag Names](https://exiftool.org/TagNames/EXIF.html)
- [piexifjs](https://github.com/nicklasaven/piexif.js)
