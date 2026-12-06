# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Browser-only EXIF batch editor for scanned film images. Users add JPEGs, choose EXIF values (film, camera/lens presets, date taken, manual tags), and download copies with the EXIF written. No server — everything runs client-side. Original files are never modified: EXIF is written from the original `File` on every download.

## Development

No build step, bundler, or package manager. Serve with any static server:

```bash
python3 -m http.server 8000
```

CDN dependencies (loaded as classic `defer` scripts, exposed as globals): **piexifjs** (`piexif`) and **JSZip** (`JSZip`). The Pretendard font is loaded from jsDelivr.

`node build-single.mjs` bundles everything into `build/exif-editor.html` (released by `.github/workflows/release.yml` on `v*` tags). It reads each module's `import { … } from "./x.js"` and `export` lines automatically; only `MODULE_ORDER` (dependency order) must list a new module.

No test framework or linter is configured. Verify UI changes in a real browser (e.g. Playwright) and check written EXIF with an independent reader.

## Architecture

All app JS is ES modules under `scripts/`. Hosted on GitHub Pages at `/web-exif-for-film/`, so every path must be relative (`./sw.js`, `./index.html`).

### UI Structure

- **Tab: 편집** — Step 1 (add photos) → Step 2 (film, camera/lens presets, date taken, other tags; sticky summary panel, bottom bar on mobile) → Step 3 (summary, file-name prefix, ZIP/single download, before/after preview dialog)
- **Tab: 프리셋** — film list (name tag selectable), groups/values CRUD, export, import (selective merge dialog or replace all), "더 보기" menu for defaults/reset/delete

### Modules

- **`state.js`** — Single mutable state + event bus (`on`/`emit`). Fields: `images`, `entries`, `shotDate`, `presets`, `filmPresets`, `activeTab`, `currentStep`.
- **`exifEditor.js`** — `EXIF_TAGS` (ifd, key, label, **type**), `parseTagValue()` converts input per EXIF type (Rational → `[num, den]`, Short → int, datetime validation, UTF-8 for text), entries (`setEntry` replaces per tag), `shotDate`, `buildPlan(index)`, `readExif(file)`, `writeExif(file, index)` → Blob.
- **`fileHandler.js`** — `addFiles` (JPEG filter, dedupe by name+size, natural sort = frame order), downscaled thumbnails via `createImageBitmap`, `removeImage`, `clearImages`.
- **`presets.js` / `filmPresets.js`** — localStorage-backed preset groups and films; recently used films (`markFilmUsed` on download).
- **`ui.js`** — All rendering (DOM built with `textContent`, never `innerHTML` with user data), toast, progress, dialogs (`<dialog>`), merge selection.
- **`main.js`** — Wires DOM events and `action:*` events to the modules above; download flow.
- **`i18n.js`** — `t(key, params)`; `data-i18n`, `data-i18n-placeholder`, `data-i18n-aria` attributes.

### Event Bus

```
module mutates state → emit("images" | "entries" | "presets" | "films" | "thumb") → ui.js re-renders
ui.js user action → emit("action:*") → main.js handles
```

### Rules

- 사용자에게 표시되는 문자열을 추가/변경할 때, `scripts/i18n.js`의 3개 로케일(ko, en, ja)에 반드시 번역 키를 추가할 것. HTML에는 `data-i18n` / `data-i18n-placeholder` / `data-i18n-aria` 속성을, JS에서는 `t("key")` 호출을 사용. 오류 메시지도 포함.
- 새 EXIF 태그는 `EXIF_TAGS`에 올바른 `type`과 함께 추가한다. 타입을 틀리면 값이 깨져서 기록된다(예전 FNumber `2/0` 버그).
- 파일을 추가하거나 이름을 바꾸면 `sw.js`의 `PRECACHE_URLS`와 `CACHE_NAME`도 갱신한다.

### Key Conventions

- EXIF tags are identified by numeric key + IFD string (`"0th"` or `"Exif"`).
- CSS custom properties in `:root` (light default; dark via `[data-theme="dark"]` or `system` + `prefers-color-scheme`). BEM-like class naming. One accent color, no gradients.
- Font stack: Pretendard Variable, system-ui.
- Preset merge duplicate detection: groups matched by `target.ifd + target.key`, values and films by case-insensitive string comparison.

## [실험] 도구 호출 묶기 (Code Mode 방식 흉내)

> **실험 중인 지침.** Claude Code의 실험 기능 `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE`가 하는 일(도구 호출을 코드 한 번으로 묶고, 중간 결과는 코드 안에서 걸러 요약만 남김)을 일반 도구로 흉내 낸다. 이 파일의 다른 지침과 부딪히면 **다른 지침을 따른다.**

- **서로 기다릴 필요 없는 호출은 한 응답에 병렬로** 보낸다 (파일 여러 개 읽기, 독립 검색, 상태 확인 여러 개).
- **같은 일을 여러 건 반복할 땐** 도구를 N번 부르지 말고 `node`/`python3`/셸 스크립트 하나로 돌린다. 스크립트는 세션 scratchpad에 두고, 출력은 건수·실패 항목·요약만 찍는다 (원본 전체를 컨텍스트에 붓지 않는다).
- **큰 출력은 파일로** 받고 `grep`/`jq`/`head`로 필요한 부분만 본다.
- **묶지 않는 것**: 코드 수정, 배포·마이그레이션·삭제처럼 되돌리기 어려운 작업, 앞 결과를 보고 판단해야 하는 단계. 이런 건 한 단계씩 확인하며 진행한다.
- 진짜 Code Mode는 터미널에서 `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 claude`로 띄울 때만 켜진다 (VSCode 확장·`-p`·백그라운드 세션에서는 안 켜지고, 켜면 Chrome/computer use·Remote Control이 꺼진다). 이 레포의 설정 파일에는 넣지 않는다.
<!-- EXPERIMENTAL:code-mode-style END -->
