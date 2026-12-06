import { state, on, emit } from "./state.js";
import { t } from "./i18n.js";
import {
  EXIF_TAGS,
  DATE_ORIGINAL_TAG,
  buildPlan,
  formatExifValue,
  getEntry,
  hasPlannedChanges,
  readExif,
  shotDateFor,
  tagHint,
  tagLabel,
} from "./exifEditor.js";
import { getRecentFilmNames } from "./filmPresets.js";
import { toReadableSize } from "./fileHandler.js";

const $ = (id) => document.getElementById(id);

// ---------- small DOM helpers ----------

const ICONS = {
  upload: '<path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  download: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5"/><path d="M4 20h16"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
};

export function icon(name, size = 18) {
  const span = document.createElement("span");
  span.className = "icon";
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return span;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function iconButton(name, label, onClick, extraClass = "", focusKey = "") {
  const button = el("button", `icon-btn ${extraClass}`.trim());
  if (focusKey) button.dataset.focusKey = focusKey;
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.title = label;
  button.append(icon(name));
  button.addEventListener("click", onClick);
  return button;
}

function chip(label, meta, selected, onClick, focusKey = "") {
  const button = el("button", "chip");
  if (focusKey) button.dataset.focusKey = focusKey;
  button.type = "button";
  button.setAttribute("aria-pressed", String(selected));
  button.append(el("span", "chip__label", label));
  if (meta) button.append(el("span", "chip__meta", meta));
  if (selected) button.prepend(icon("check", 14));
  button.addEventListener("click", onClick);
  return button;
}

function emptyNote(text, tag = "p") {
  return el(tag, "empty", text);
}

// ---------- toast / status / progress ----------

let toastTimer = null;

export function toast(message, tone = "info") {
  const node = $("toast");
  if (!node || !message) return;
  node.textContent = message;
  node.dataset.tone = tone;
  node.classList.add("toast--visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("toast--visible"), tone === "error" ? 6000 : 3200);
}

export function setApplyStatus(message, tone = "") {
  const node = $("applyStatus");
  node.textContent = message || "";
  node.dataset.tone = tone;
}

export function setProgress(fraction, text = "") {
  const wrap = $("progress");
  if (fraction === null) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  $("progressBar").style.transform = `scaleX(${Math.max(0, Math.min(1, fraction))})`;
  $("progressText").textContent = text;
}

export function setFieldError(inputId, errorId, message) {
  const input = $(inputId);
  const error = $(errorId);
  if (error) error.textContent = message || "";
  if (input) {
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
}

// ---------- tabs & steps ----------

export function renderTabs() {
  document.querySelectorAll(".tab").forEach((button) => {
    const active = button.dataset.tab === state.activeTab;
    button.classList.toggle("tab--active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  $("tabApply").hidden = state.activeTab !== "apply";
  $("tabPresets").hidden = state.activeTab !== "presets";
}

export function canReachStep(step) {
  if (step === 1) return true;
  if (step === 2) return state.images.length > 0;
  return state.images.length > 0 && hasPlannedChanges();
}

function renderStepper() {
  const stepper = $("stepper");
  stepper.innerHTML = "";
  const labels = [t("step.upload"), t("step.exif"), t("step.apply")];

  labels.forEach((label, i) => {
    const step = i + 1;
    const li = el("li", "stepper__item");
    const button = el("button", "stepper__btn");
    button.type = "button";
    const current = step === state.currentStep;
    const done = step < state.currentStep;
    if (current) button.setAttribute("aria-current", "step");
    button.classList.toggle("stepper__btn--done", done);
    button.disabled = !current && !canReachStep(step);

    const mark = el("span", "stepper__mark");
    if (done) mark.append(icon("check", 14));
    else mark.textContent = String(step);
    button.append(mark, el("span", "stepper__label", label));
    button.addEventListener("click", () => emit("action:goToStep", step));
    li.append(button);
    stepper.append(li);
  });
}

export function renderStep() {
  // Fall back if the current step became unreachable (e.g. all images removed).
  while (state.currentStep > 1 && !canReachStep(state.currentStep)) state.currentStep -= 1;

  [1, 2, 3].forEach((step) => {
    $(`step${step}`).hidden = step !== state.currentStep;
  });
  $("step1Next").disabled = state.images.length === 0;
  $("step2Next").disabled = !hasPlannedChanges();
  renderStepper();
}

// ---------- step 1: images ----------

function totalSize() {
  return toReadableSize(state.images.reduce((sum, img) => sum + img.bytes, 0));
}

function thumbImg(image, className) {
  const img = el("img", className);
  img.alt = "";
  img.decoding = "async";
  img.dataset.thumb = image.id;
  if (image.thumbUrl) img.src = image.thumbUrl;
  return img;
}

export function renderThumbnails() {
  const grid = $("thumbnailGrid");
  grid.innerHTML = "";
  const count = state.images.length;
  $("imageListHead").hidden = count === 0;
  $("imageCount").textContent = t("step1.count", { count, size: totalSize() });
  $("dropZone").classList.toggle("dropzone--compact", count > 0);

  state.images.forEach((image) => {
    const li = el("li", "thumb");
    li.append(
      thumbImg(image, "thumb__img"),
      el("span", "thumb__name", image.name),
      iconButton("x", t("action.removeNamed", { name: image.name }), () => emit("action:removeImage", image.id), "thumb__remove")
    );
    grid.append(li);
  });
}

function updateThumb(image) {
  document.querySelectorAll(`img[data-thumb="${image.id}"]`).forEach((img) => {
    img.src = image.thumbUrl;
  });
}

// ---------- step 2: film ----------

function filmTarget() {
  return state.filmPresets.targetTag || { ifd: "0th", key: 0x0110, label: "Model" };
}

export function selectedFilm() {
  const target = filmTarget();
  const entry = getEntry(target.ifd, target.key);
  if (!entry) return null;
  return state.filmPresets.films.find((f) => f.name === entry.original) || { id: null, name: entry.original };
}

function filmChip(film, selected, source) {
  return chip(
    film.name,
    `ISO ${film.iso}`,
    selected?.name === film.name,
    () => emit("action:toggleFilm", { ...film, source }),
    `film:${source}:${film.name}`
  );
}

function brandOf(name) {
  return name.split(/[_\s-]/)[0].toLowerCase();
}

export function renderFilmCards() {
  const target = filmTarget();
  $("filmHint").textContent = t("film.hint", { tag: target.label || "Model" });

  const selected = selectedFilm();
  $("filmSelected").hidden = !selected;
  if (selected) {
    $("filmSelectedName").textContent = selected.name;
    const isoInput = $("filmIsoInput");
    if (document.activeElement !== isoInput) {
      isoInput.value = getEntry("Exif", 0x8827)?.original ?? "";
    }
  }

  const films = state.filmPresets.films;
  const query = $("filmSearch").value.trim().toLowerCase();
  const results = $("filmResults");
  const recentWrap = $("filmRecentWrap");
  const all = $("filmAll");
  results.innerHTML = "";

  if (!films.length) {
    results.hidden = false;
    results.append(emptyNote(t("film.empty")));
    recentWrap.hidden = true;
    all.hidden = true;
    return;
  }

  if (query) {
    const matches = films.filter((f) => f.name.toLowerCase().includes(query) || String(f.iso) === query);
    results.hidden = false;
    recentWrap.hidden = true;
    all.hidden = true;
    if (!matches.length) results.append(emptyNote(t("empty.noMatch")));
    matches.forEach((film) => results.append(filmChip(film, selected, "search")));
    return;
  }

  results.hidden = true;
  all.hidden = false;

  const recents = getRecentFilmNames()
    .map((name) => films.find((f) => f.name === name))
    .filter(Boolean);
  recentWrap.hidden = recents.length === 0;
  const recentRow = $("filmRecent");
  recentRow.innerHTML = "";
  recents.forEach((film) => recentRow.append(filmChip(film, selected, "recent")));
  if (!recents.length && !all.dataset.touched) all.open = true;

  $("filmAllSummary").textContent = t("film.showAll", { count: films.length });
  const container = $("filmCards");
  container.innerHTML = "";
  const brands = new Map();
  films.forEach((film) => {
    const brand = brandOf(film.name);
    if (!brands.has(brand)) brands.set(brand, []);
    brands.get(brand).push(film);
  });
  brands.forEach((list, brand) => {
    const block = el("div", "film-brand");
    block.append(el("p", "film-brand__label", brand));
    const row = el("div", "chips");
    list.forEach((film) => row.append(filmChip(film, selected, "all")));
    block.append(row);
    container.append(block);
  });
}

// ---------- step 2: preset groups ----------

export function renderPresetCards() {
  const container = $("presetCardGroups");
  container.innerHTML = "";
  const groups = state.presets.groups;
  const totalValues = groups.reduce((sum, g) => sum + g.values.length, 0);
  const search = $("presetSearch");
  search.hidden = totalValues <= 15;
  const query = search.hidden ? "" : search.value.trim().toLowerCase();

  if (!groups.length) {
    container.append(emptyNote(t("empty.noGroupsStep2")));
    return;
  }

  let shown = 0;
  groups.forEach((group) => {
    const values = query ? group.values.filter((v) => v.label.toLowerCase().includes(query)) : group.values;
    if (!values.length && query) return;
    shown += 1;

    const block = el("div", "preset-group");
    const head = el("div", "preset-group__head");
    head.append(el("span", "preset-group__name", group.name), el("span", "tag-pill", group.target.label || tagLabel(group.target.ifd, group.target.key)));
    block.append(head);

    const row = el("div", "chips");
    const current = getEntry(group.target.ifd, group.target.key);
    if (!values.length) row.append(emptyNote(t("empty.noValuesStep2"), "span"));
    values.forEach((value) => {
      row.append(
        chip(
          value.label,
          null,
          current?.original === value.value,
          () => emit("action:togglePreset", { groupId: group.id, valueId: value.id }),
          `preset:${group.id}:${value.id}`
        )
      );
    });
    block.append(row);
    container.append(block);
  });

  if (!shown) container.append(emptyNote(t("empty.noMatch")));
}

// ---------- step 2: date & manual entry ----------

function renderShotDate() {
  const { date, time, increment } = state.shotDate;
  if (document.activeElement !== $("shotDate")) $("shotDate").value = date;
  if (document.activeElement !== $("shotTime")) $("shotTime").value = time;
  $("shotIncrement").checked = increment;
  $("shotClear").hidden = !date;
}

export function populateTagSelects() {
  const groupsFor = (select, { exclude = [], valueFormat }) => {
    const previous = select.value;
    select.innerHTML = "";
    [
      ["0th", t("tags.basic")],
      ["Exif", t("tags.shooting")],
    ].forEach(([ifd, label]) => {
      const optgroup = document.createElement("optgroup");
      optgroup.label = label;
      EXIF_TAGS.filter((tag) => tag.ifd === ifd && !exclude.includes(tag.key)).forEach((tag) => {
        const option = el("option", null, tag.label);
        option.value = valueFormat(tag);
        option.dataset.ifd = tag.ifd;
        option.dataset.key = String(tag.key);
        option.dataset.label = tag.label;
        optgroup.append(option);
      });
      select.append(optgroup);
    });
    if (previous && [...select.options].some((o) => o.value === previous)) select.value = previous;
  };

  groupsFor($("tagSelect"), { exclude: [DATE_ORIGINAL_TAG.key], valueFormat: (tag) => `${tag.ifd}|${tag.key}` });
  groupsFor($("presetGroupTag"), { valueFormat: (tag) => `${tag.ifd}|${tag.key}` });
  groupsFor($("filmTargetTag"), {
    exclude: EXIF_TAGS.filter((tag) => tag.type !== "Ascii" || tag.format).map((tag) => tag.key),
    valueFormat: (tag) => `${tag.ifd}|${tag.key}`,
  });
  const target = filmTarget();
  $("filmTargetTag").value = `${target.ifd}|${target.key}`;
  updateManualHint();
}

export function updateManualHint() {
  const option = $("tagSelect").selectedOptions[0];
  if (!option) return;
  const { ifd, key } = option.dataset;
  $("tagHint").textContent = tagHint(ifd, Number(key));
  const info = EXIF_TAGS.find((tag) => tag.ifd === ifd && tag.key === Number(key));
  $("tagValue").placeholder = info?.example || "";
}

// ---------- step 2: summary ----------

function dateRangeText() {
  const first = shotDateFor(0);
  const n = state.images.length;
  if (state.shotDate.increment && n > 1) return `${first} → ${shotDateFor(n - 1)}`;
  return first;
}

function plannedRows() {
  const rows = state.entries.map((entry) => ({
    id: entry.id,
    label: entry.label || tagLabel(entry.ifd, entry.key),
    value: entry.original,
    remove: () => emit("action:removeEntry", entry.id),
  }));
  if (state.shotDate.date) {
    rows.push({
      id: "shot-date",
      label: DATE_ORIGINAL_TAG.label,
      value: dateRangeText(),
      remove: () => emit("action:clearShotDate"),
    });
  }
  return rows;
}

export function renderSummary() {
  const list = $("entryChips");
  list.innerHTML = "";
  const rows = plannedRows();
  $("summaryCount").textContent = String(rows.length);
  $("summaryCount").hidden = rows.length === 0;

  if (!rows.length) {
    list.append(emptyNote(t("summary.empty"), "li"));
  }
  rows.forEach((row) => {
    const li = el("li", "summary__item");
    const text = el("div", "summary__text");
    text.append(el("span", "summary__tag", row.label), el("span", "summary__value", row.value));
    li.append(text, iconButton("x", t("action.removeNamed", { name: row.label }), row.remove, "icon-btn--sm", "summary-remove"));
    list.append(li);
  });
  $("step2Next").disabled = !hasPlannedChanges();
}

// ---------- step 3 ----------

export function outputName(image) {
  return `${localStorage.getItem("exifFilePrefix") || ""}${image.name}`;
}

export function renderApply() {
  const n = state.images.length;
  const rows = plannedRows();
  $("applyHeadline").textContent = t("step3.headline", { images: n, tags: rows.length });

  const list = $("applyEntryList");
  list.innerHTML = "";
  rows.forEach((row) => {
    const li = el("li", "kv-list__row");
    li.append(el("span", "kv-list__key", row.label), el("span", "kv-list__value", row.value));
    list.append(li);
  });

  const prefixInput = $("filePrefix");
  if (document.activeElement !== prefixInput) prefixInput.value = localStorage.getItem("exifFilePrefix") || "";
  $("fileNameExample").textContent = n ? t("step3.example", { name: outputName(state.images[0]) }) : "";

  const downloadButton = $("downloadAll");
  downloadButton.innerHTML = "";
  downloadButton.append(icon("download"), el("span", null, n > 1 ? t("step3.downloadZip", { count: n }) : t("step3.downloadOne")));

  const grid = $("imageList");
  grid.innerHTML = "";
  state.images.forEach((image) => {
    const li = el("li", "image-card");
    const open = el("button", "image-card__open");
    open.type = "button";
    open.setAttribute("aria-label", t("action.openDetail", { name: image.name }));
    const meta = el("span", "image-card__meta");
    meta.append(el("span", "image-card__name", image.name), el("span", "image-card__size", image.size));
    open.append(thumbImg(image, "image-card__img"), meta);
    open.addEventListener("click", () => emit("action:openDetail", image.id));
    li.append(
      open,
      iconButton("download", t("action.downloadNamed", { name: image.name }), () => emit("action:downloadOne", image.id), "image-card__download")
    );
    grid.append(li);
  });
}

// ---------- image detail dialog ----------

let detailUrl = null;
const HIDDEN_DETAIL_TAGS = new Set([0x8769, 0x8825, 0xa005, 0x927c]); // IFD pointers, MakerNote

export async function openImageDetail(imageId) {
  const image = state.images.find((img) => img.id === imageId);
  if (!image) return;
  const index = state.images.indexOf(image);
  const dialog = $("imageDetail");

  if (detailUrl) URL.revokeObjectURL(detailUrl);
  detailUrl = URL.createObjectURL(image.file);
  $("imageDetailImg").src = detailUrl;
  $("imageDetailImg").alt = image.name;
  $("imageDetailTitle").textContent = image.name;
  $("imageDetailMeta").textContent = t("detail.meta", { size: image.size, frame: index + 1, total: state.images.length });

  const body = $("imageDetailList");
  body.innerHTML = "";
  const loading = el("tr");
  const cell = el("td", "empty", t("detail.loading"));
  cell.colSpan = 3;
  loading.append(cell);
  body.append(loading);
  if (!dialog.open) dialog.showModal();

  const exif = await readExif(image.file);
  if ($("imageDetailTitle").textContent !== image.name) return; // another image opened meanwhile
  body.innerHTML = "";

  const plan = buildPlan(index);
  const planned = new Set(plan.map((p) => `${p.ifd}-${p.key}`));
  const rows = plan.map((p) => {
    const before = exif[p.ifd]?.[p.key];
    return {
      label: p.label || tagLabel(p.ifd, p.key),
      before: before === undefined ? "—" : formatExifValue(p.ifd, p.key, before),
      after: formatExifValue(p.ifd, p.key, p.value),
      changed: true,
    };
  });
  ["0th", "Exif"].forEach((ifd) => {
    Object.keys(exif[ifd] || {}).forEach((keyStr) => {
      const key = Number(keyStr);
      if (HIDDEN_DETAIL_TAGS.has(key) || planned.has(`${ifd}-${key}`)) return;
      const value = formatExifValue(ifd, key, exif[ifd][keyStr]);
      rows.push({ label: tagLabel(ifd, key), before: value, after: value, changed: false });
    });
  });

  if (!rows.length) {
    const tr = el("tr");
    const td = el("td", "empty", t("empty.noExif"));
    td.colSpan = 3;
    tr.append(td);
    body.append(tr);
    return;
  }

  rows.forEach((row) => {
    const tr = el("tr", row.changed && row.before !== row.after ? "is-changed" : "");
    const th = el("th", null, row.label);
    th.scope = "row";
    tr.append(th, el("td", "detail-table__before", row.before), el("td", "detail-table__after", row.after));
    body.append(tr);
  });
}

function setupDialogs() {
  const detail = $("imageDetail");
  $("imageDetailClose").addEventListener("click", () => detail.close());
  detail.addEventListener("close", () => {
    if (detailUrl) URL.revokeObjectURL(detailUrl);
    detailUrl = null;
    $("imageDetailImg").removeAttribute("src");
  });
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });
}

// ---------- presets tab ----------

const FILMS_PER_PAGE = 12;
let filmListPage = 1;

function startInlineEdit(row, fields, commit) {
  const inputs = fields.map(({ value, type = "text", className = "" }) => {
    const input = el("input", `input input--sm ${className}`.trim());
    input.type = type;
    input.value = value;
    return input;
  });
  const editor = el("div", "row__editor");
  editor.append(...inputs);
  const main = row.querySelector(".row__main");
  main.replaceWith(editor);
  inputs[0].focus();
  inputs[0].select?.();

  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    if (save) commit(inputs.map((i) => i.value));
    else editor.replaceWith(main);
  };
  inputs.forEach((input) => {
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => {
      setTimeout(() => {
        if (!editor.contains(document.activeElement)) finish(true);
      }, 0);
    });
  });
}

function buildRow({ id, name, meta, active = false, onSelect, onUp, onDown, onEdit, onRemove, isFirst, isLast }) {
  const li = el("li", `row${active ? " row--active" : ""}`);
  const main = el(onSelect ? "button" : "div", "row__main");
  if (onSelect) {
    main.type = "button";
    main.setAttribute("aria-pressed", String(active));
    main.addEventListener("click", onSelect);
  }
  main.append(el("span", "row__name", name));
  if (meta) main.append(el("span", "row__meta", meta));
  const actions = el("div", "row__actions");
  if (onSelect) main.dataset.focusKey = `row:${id}:select`;
  const up = iconButton("up", t("action.moveUp"), onUp, "icon-btn--sm", `row:${id}:up`);
  const down = iconButton("down", t("action.moveDown"), onDown, "icon-btn--sm", `row:${id}:down`);
  up.disabled = isFirst;
  down.disabled = isLast;
  actions.append(
    up,
    down,
    iconButton("edit", t("action.edit"), () => onEdit(li), "icon-btn--sm"),
    iconButton("trash", t("action.remove"), onRemove, "icon-btn--sm icon-btn--danger")
  );
  li.append(main, actions);
  return li;
}

let filmListFilter = "";

export function setFilmListFilter(value) {
  filmListFilter = value;
  filmListPage = 1;
  renderFilmList();
}

export function renderFilmList() {
  const list = $("filmList");
  list.innerHTML = "";
  const films = state.filmPresets.films;
  const query = filmListFilter.trim().toLowerCase();
  const filtered = query ? films.filter((f) => f.name.toLowerCase().includes(query) || String(f.iso) === query) : films;

  const totalPages = Math.max(1, Math.ceil(filtered.length / FILMS_PER_PAGE));
  filmListPage = Math.min(filmListPage, totalPages);
  const start = (filmListPage - 1) * FILMS_PER_PAGE;

  if (!filtered.length) list.append(emptyNote(films.length ? t("empty.noMatch") : t("film.emptyMgmt"), "li"));

  filtered.slice(start, start + FILMS_PER_PAGE).forEach((film) => {
    const index = films.indexOf(film);
    list.append(
      buildRow({
        id: film.id,
        name: film.name,
        meta: `ISO ${film.iso}`,
        isFirst: index === 0,
        isLast: index === films.length - 1,
        onUp: () => emit("action:reorderFilm", { filmId: film.id, direction: -1 }),
        onDown: () => emit("action:reorderFilm", { filmId: film.id, direction: 1 }),
        onRemove: () => emit("action:removeFilm", film.id),
        onEdit: (row) =>
          startInlineEdit(
            row,
            [{ value: film.name }, { value: film.iso, type: "number", className: "input--iso" }],
            ([newName, newIso]) => emit("action:renameFilm", { filmId: film.id, newName, newIso })
          ),
      })
    );
  });

  const pagination = $("filmPagination");
  pagination.innerHTML = "";
  if (totalPages <= 1) return;
  const prev = iconButton("left", t("action.prevPage"), () => {
    filmListPage -= 1;
    renderFilmList();
  }, "icon-btn--sm");
  prev.disabled = filmListPage <= 1;
  const next = iconButton("right", t("action.nextPage"), () => {
    filmListPage += 1;
    renderFilmList();
  }, "icon-btn--sm");
  next.disabled = filmListPage >= totalPages;
  pagination.append(prev, el("span", "pagination__info", t("film.pageInfo", { current: filmListPage, total: totalPages })), next);
}

export function renderPresetGroups() {
  const list = $("presetGroupList");
  const select = $("activePresetGroup");
  list.innerHTML = "";
  select.innerHTML = "";
  const groups = state.presets.groups;
  select.disabled = groups.length === 0;

  if (!groups.length) {
    list.append(emptyNote(t("empty.noGroups"), "li"));
    select.append(el("option", null, t("empty.noGroupsOption")));
    return;
  }

  groups.forEach((group, index) => {
    const option = el("option", null, group.name);
    option.value = group.id;
    option.selected = group.id === state.presets.activeGroupId;
    select.append(option);

    list.append(
      buildRow({
        id: group.id,
        name: group.name,
        meta: group.target.label || tagLabel(group.target.ifd, group.target.key),
        active: group.id === state.presets.activeGroupId,
        isFirst: index === 0,
        isLast: index === groups.length - 1,
        onSelect: () => emit("action:setActiveGroup", group.id),
        onUp: () => emit("action:reorderGroup", { groupId: group.id, direction: -1 }),
        onDown: () => emit("action:reorderGroup", { groupId: group.id, direction: 1 }),
        onRemove: () => emit("action:removePresetGroup", group.id),
        onEdit: (row) =>
          startInlineEdit(row, [{ value: group.name }], ([newName]) => emit("action:renameGroup", { groupId: group.id, newName })),
      })
    );
  });
}

export function renderPresetValues() {
  const list = $("presetValueList");
  list.innerHTML = "";
  const group = state.presets.groups.find((g) => g.id === state.presets.activeGroupId);
  $("presetValueHint").textContent = group ? tagHint(group.target.ifd, group.target.key) : "";
  $("presetValueInput").disabled = !group;

  if (!group) {
    list.append(emptyNote(t("empty.selectGroup"), "li"));
    return;
  }
  if (!group.values.length) {
    list.append(emptyNote(t("empty.noValues"), "li"));
    return;
  }
  group.values.forEach((value, index) => {
    list.append(
      buildRow({
        id: value.id,
        name: value.label,
        isFirst: index === 0,
        isLast: index === group.values.length - 1,
        onUp: () => emit("action:reorderValue", { groupId: group.id, valueId: value.id, direction: -1 }),
        onDown: () => emit("action:reorderValue", { groupId: group.id, valueId: value.id, direction: 1 }),
        onRemove: () => emit("action:removePresetValue", { groupId: group.id, valueId: value.id }),
        onEdit: (row) =>
          startInlineEdit(row, [{ value: value.label }], ([newLabel]) =>
            emit("action:renameValue", { groupId: group.id, valueId: value.id, newLabel })
          ),
      })
    );
  });
}

// ---------- import / merge dialog ----------

let mergeState = null; // { incoming, films, selections: Map<groupId, Set<valueId>>, filmNames: Set<string>, onReplace }

function sameTarget(a, b) {
  return a.target.ifd === b.target.ifd && a.target.key === b.target.key;
}

function renderMergeContent() {
  const body = $("mergeContent");
  body.innerHTML = "";
  let total = 0;

  const section = (title, meta, items) => {
    const fieldset = el("fieldset", "merge-group");
    const legend = el("legend", "merge-group__head");
    const all = el("input");
    all.type = "checkbox";
    const checkedCount = items.filter((i) => i.checked()).length;
    all.checked = checkedCount > 0 && checkedCount === items.length;
    all.indeterminate = checkedCount > 0 && checkedCount < items.length;
    all.addEventListener("change", () => {
      items.forEach((i) => i.set(all.checked));
      renderMergeContent();
    });
    const label = el("label", "merge-group__title");
    label.append(all, el("span", null, title));
    legend.append(label);
    if (meta) legend.append(el("span", "tag-pill", meta));
    fieldset.append(legend);

    const grid = el("div", "merge-group__values");
    items.forEach((item) => {
      const row = el("label", `check${item.exists ? " check--muted" : ""}`);
      const box = el("input");
      box.type = "checkbox";
      box.checked = item.checked();
      box.addEventListener("change", () => {
        item.set(box.checked);
        renderMergeContent();
      });
      row.append(box, el("span", null, item.label));
      if (item.exists) row.append(el("span", "badge badge--muted", t("merge.exists")));
      grid.append(row);
      if (item.checked()) total += 1;
    });
    fieldset.append(grid);
    body.append(fieldset);
  };

  if (mergeState.films.length) {
    const existing = new Set(state.filmPresets.films.map((f) => f.name.toLowerCase()));
    section(
      t("film.label"),
      null,
      mergeState.films.map((film) => ({
        label: `${film.name} · ISO ${film.iso}`,
        exists: existing.has(film.name.toLowerCase()),
        checked: () => mergeState.filmNames.has(film.name),
        set: (on) => (on ? mergeState.filmNames.add(film.name) : mergeState.filmNames.delete(film.name)),
      }))
    );
  }

  mergeState.incoming.groups.forEach((group) => {
    const existingGroup = state.presets.groups.find((g) => sameTarget(g, group));
    const selected = mergeState.selections.get(group.id) || new Set();
    mergeState.selections.set(group.id, selected);
    section(
      group.name,
      group.target.label || tagLabel(group.target.ifd, group.target.key),
      group.values.map((value) => ({
        label: value.label,
        exists: Boolean(existingGroup?.values.some((v) => v.value.toLowerCase() === value.value.toLowerCase())),
        checked: () => selected.has(value.id),
        set: (on) => (on ? selected.add(value.id) : selected.delete(value.id)),
      }))
    );
  });

  if (!body.children.length) body.append(emptyNote(t("merge.nothing")));
  $("mergeSummary").textContent = t("merge.selected", { count: total });
  $("mergeConfirm").disabled = total === 0;
}

export function openMergeDialog({ presets, films = [], onReplace = null, title }) {
  const existingFilms = new Set(state.filmPresets.films.map((f) => f.name.toLowerCase()));
  mergeState = {
    incoming: presets,
    films,
    selections: new Map(),
    filmNames: new Set(films.filter((f) => !existingFilms.has(f.name.toLowerCase())).map((f) => f.name)),
    onReplace,
  };
  presets.groups.forEach((group) => {
    const existingGroup = state.presets.groups.find((g) => sameTarget(g, group));
    const fresh = group.values.filter(
      (v) => !existingGroup?.values.some((e) => e.value.toLowerCase() === v.value.toLowerCase())
    );
    mergeState.selections.set(group.id, new Set(fresh.map((v) => v.id)));
  });
  $("mergeTitle").textContent = title || t("merge.title");
  $("mergeReplace").hidden = !onReplace;
  renderMergeContent();
  $("mergeDialog").showModal();
}

export function getMergeState() {
  if (!mergeState) return null;
  return {
    incoming: mergeState.incoming,
    selections: [...mergeState.selections]
      .filter(([, set]) => set.size > 0)
      .map(([groupId, set]) => ({ groupId, valueIds: [...set] })),
    films: mergeState.films.filter((f) => mergeState.filmNames.has(f.name)),
    onReplace: mergeState.onReplace,
  };
}

export function closeMergeDialog() {
  $("mergeDialog").close();
  mergeState = null;
}

// ---------- wiring ----------

// Re-rendering replaces DOM nodes; keep keyboard focus on the equivalent control.
function keepFocus(render) {
  return (...args) => {
    const active = document.activeElement;
    const key = active?.dataset?.focusKey;
    render(...args);
    if (!key || document.contains(active)) return;
    const next =
      document.querySelector(`[data-focus-key="${CSS.escape(key)}"]`) ||
      (key === "summary-remove" ? document.querySelector('[data-focus-key="summary-remove"]') || $("step2Next") : null);
    next?.focus();
  };
}

function renderApplyTab() {
  renderStep();
  renderThumbnails();
  renderFilmCards();
  renderPresetCards();
  renderShotDate();
  renderSummary();
  renderApply();
}

export function rerenderAll() {
  renderTabs();
  populateTagSelects();
  renderApplyTab();
  renderFilmList();
  renderPresetGroups();
  renderPresetValues();
}

export function initUI() {
  // Touch devices cannot drag files in, so the drop zone just asks for a tap.
  if (window.matchMedia("(pointer: coarse)").matches) {
    document.querySelector(".dropzone__title").dataset.i18n = "step1.tapTitle";
    document.querySelector(".dropzone__hint").dataset.i18n = "step1.tapHint";
    document.querySelector(".dropzone__title").textContent = t("step1.tapTitle");
    document.querySelector(".dropzone__hint").textContent = t("step1.tapHint");
  }
  document.querySelectorAll("[data-icon]").forEach((node) => node.append(icon(node.dataset.icon, node.classList.contains("dropzone__icon") ? 28 : 18)));
  $("updateDismiss").append(icon("x"));
  $("filmAll").addEventListener("toggle", (event) => {
    event.currentTarget.dataset.touched = "1";
  });
  setupDialogs();

  on("images", keepFocus(() => {
    renderStep();
    renderThumbnails();
    renderSummary();
    renderApply();
  }));
  on("thumb", updateThumb);
  on("entries", keepFocus(() => {
    renderStep();
    renderFilmCards();
    renderPresetCards();
    renderShotDate();
    renderSummary();
    renderApply();
  }));
  on("presets", keepFocus(() => {
    renderPresetGroups();
    renderPresetValues();
    renderPresetCards();
  }));
  on("films", keepFocus(() => {
    renderFilmCards();
    renderFilmList();
  }));
  on("tab", renderTabs);
  on("step", () => {
    renderStep();
    renderApply();
  });

  rerenderAll();
}
