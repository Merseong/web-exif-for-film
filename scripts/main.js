import { state, on, emit } from "./state.js";
import { initI18n, setLang, getLang, t } from "./i18n.js";
import { initVersionCheck } from "./version.js";
import { addFiles, clearImages, removeImage } from "./fileHandler.js";
import {
  getEntry,
  parseTagValue,
  removeEntry,
  setEntry,
  setShotDate,
  writeExif,
} from "./exifEditor.js";
import {
  addPresetGroup,
  addPresetValue,
  exportPresetJson,
  getActivePresetGroup,
  getDefaultPresets,
  getPresetValue,
  hardClearPresets,
  importPresetJson,
  initPresetStore,
  mergePresets,
  normalizePresets,
  removePresetGroup,
  removePresetValue,
  renameGroup,
  renameValue,
  reorderGroup,
  reorderValue,
  resetPresetsToDefault,
  setActivePresetGroup,
} from "./presets.js";
import {
  addFilm,
  exportFilmJson,
  getDefaultFilms,
  hardClearFilms,
  importFilmJson,
  initFilmStore,
  markFilmUsed,
  mergeFilms,
  removeFilm,
  renamFilm,
  reorderFilm,
  resetFilmsToDefault,
  setFilmTargetTag,
} from "./filmPresets.js";
import {
  closeMergeDialog,
  getMergeState,
  initUI,
  openImageDetail,
  openMergeDialog,
  outputName,
  renderApply,
  renderFilmCards,
  renderPresetCards,
  rerenderAll,
  selectedFilm,
  setApplyStatus,
  setFieldError,
  setFilmListFilter,
  setProgress,
  toast,
  updateManualHint,
} from "./ui.js";

const $ = (id) => document.getElementById(id);
const ISO_TAG = { ifd: "Exif", key: 0x8827, label: "ISOSpeedRatings" };
const PREFIX_KEY = "exifFilePrefix";
const THEME_KEY = "exifEditorTheme";

// ---------- init ----------

initI18n();
initPresetStore();
initFilmStore();
initUI();
initVersionCheck();

const themeSelect = $("themeSelect");
themeSelect.value = localStorage.getItem(THEME_KEY) || "system";
themeSelect.addEventListener("change", () => {
  document.documentElement.dataset.theme = themeSelect.value;
  localStorage.setItem(THEME_KEY, themeSelect.value);
});

const langSelect = $("langSelect");
langSelect.value = getLang();
langSelect.addEventListener("change", () => {
  setLang(langSelect.value);
  rerenderAll();
});

// ---------- tabs & steps ----------

const tabs = [...document.querySelectorAll(".tab")];
function selectTab(name, focus = false) {
  state.activeTab = name;
  emit("tab");
  if (focus) tabs.find((tab) => tab.dataset.tab === name)?.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectTab(tab.dataset.tab));
  tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(next.dataset.tab, true);
  });
});

function goToStep(step) {
  if (step === state.currentStep) return;
  state.currentStep = step;
  emit("step");
  $("stepper").scrollIntoView({ block: "start", behavior: "smooth" });
}
on("action:goToStep", goToStep);
$("step1Next").addEventListener("click", () => goToStep(2));
$("step2Prev").addEventListener("click", () => goToStep(1));
$("step2Next").addEventListener("click", () => goToStep(3));
$("step3Prev").addEventListener("click", () => goToStep(2));

// ---------- step 1: files ----------

const fileInput = $("fileInput");

function loadFiles(fileList) {
  const result = addFiles(fileList);
  const parts = [];
  if (result.added) parts.push(t("status.added", { count: result.added }));
  if (result.duplicate) parts.push(t("status.duplicate", { count: result.duplicate }));
  if (result.notJpeg) parts.push(t("status.notJpeg", { count: result.notJpeg }));
  const tone = result.added ? (result.notJpeg ? "warning" : "success") : "error";
  toast(parts.join(" "), tone);
}

$("dropZone").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  loadFiles(fileInput.files);
  fileInput.value = "";
});

const dropOverlay = $("dropOverlay");
let dragDepth = 0;
const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes("Files");
document.addEventListener("dragenter", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth += 1;
  dropOverlay.hidden = false;
});
document.addEventListener("dragover", (event) => {
  if (hasFiles(event)) event.preventDefault();
});
document.addEventListener("dragleave", (event) => {
  if (!hasFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
document.addEventListener("drop", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  if (state.activeTab !== "apply") selectTab("apply");
  loadFiles(event.dataTransfer.files);
});

on("action:removeImage", removeImage);
$("clearImages").addEventListener("click", () => {
  const count = state.images.length;
  clearImages();
  toast(t("status.imageCleared", { count }), "info");
});

// ---------- step 2: film ----------

function filmTarget() {
  return state.filmPresets.targetTag || { ifd: "0th", key: 0x0110, label: "Model" };
}

function clearFilm() {
  const target = filmTarget();
  const name = getEntry(target.ifd, target.key);
  const iso = getEntry(ISO_TAG.ifd, ISO_TAG.key);
  state.entries = state.entries.filter((e) => e !== name && e !== iso);
  emit("entries");
}

on("action:toggleFilm", (film) => {
  if (selectedFilm()?.name === film.name) {
    clearFilm();
    return;
  }
  const target = filmTarget();
  try {
    setEntry(target.ifd, target.key, film.name, target.label);
    setEntry(ISO_TAG.ifd, ISO_TAG.key, film.iso, ISO_TAG.label);
  } catch (error) {
    toast(error.message, "error");
    return;
  }
  // Fold the long film list once a film is picked from it; the selection stays visible above it.
  if (film.source === "all") {
    const all = $("filmAll");
    all.open = false;
    all.dataset.touched = "1";
    $("filmSelected").scrollIntoView({ block: "nearest", behavior: "smooth" });
    $("filmClear").focus({ preventScroll: true });
  }
});

$("filmClear").addEventListener("click", clearFilm);
$("filmIsoInput").addEventListener("change", (event) => {
  try {
    setEntry(ISO_TAG.ifd, ISO_TAG.key, event.target.value, ISO_TAG.label);
  } catch (error) {
    toast(error.message, "error");
    renderFilmCards();
  }
});
$("filmSearch").addEventListener("input", renderFilmCards);
$("filmSearch").addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  const chips = [...$("filmResults").querySelectorAll(".chip")];
  if (chips.length === 1) chips[0].click();
});

// ---------- step 2: presets ----------

on("action:togglePreset", ({ groupId, valueId }) => {
  const payload = getPresetValue(groupId, valueId);
  if (!payload) return;
  const { group, value } = payload;
  const current = getEntry(group.target.ifd, group.target.key);
  if (current && current.original === value.value) {
    removeEntry(current.id);
    return;
  }
  try {
    setEntry(group.target.ifd, group.target.key, value.value, group.target.label);
  } catch (error) {
    toast(error.message, "error");
  }
});
$("presetSearch").addEventListener("input", renderPresetCards);

// ---------- step 2: date ----------

$("shotDate").addEventListener("change", (event) => setShotDate({ date: event.target.value }));
$("shotTime").addEventListener("change", (event) => setShotDate({ time: event.target.value || "12:00" }));
$("shotIncrement").addEventListener("change", (event) => setShotDate({ increment: event.target.checked }));
$("shotClear").addEventListener("click", () => setShotDate({ date: "" }));
on("action:clearShotDate", () => setShotDate({ date: "" }));

// ---------- step 2: manual entry ----------

$("tagSelect").addEventListener("change", () => {
  updateManualHint();
  setFieldError("tagValue", "tagError", "");
});
$("tagValue").addEventListener("input", () => setFieldError("tagValue", "tagError", ""));
$("entryForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const option = $("tagSelect").selectedOptions[0];
  try {
    const entry = setEntry(option.dataset.ifd, Number(option.dataset.key), $("tagValue").value, option.dataset.label);
    $("tagValue").value = "";
    setFieldError("tagValue", "tagError", "");
    toast(t("status.entryAdded", { tag: entry.label }), "success");
  } catch (error) {
    setFieldError("tagValue", "tagError", error.message);
    $("tagValue").focus();
  }
});

on("action:removeEntry", removeEntry);

// ---------- step 3: download ----------

$("filePrefix").addEventListener("input", (event) => {
  localStorage.setItem(PREFIX_KEY, event.target.value.replace(/[\\/:*?"<>|]/g, ""));
  renderApply();
});

function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));
let busy = false;

async function download(images) {
  if (busy || !images.length) return;
  if (typeof piexif === "undefined") {
    setApplyStatus(t("status.libMissing"), "error");
    return;
  }
  const zipped = images.length > 1;
  if (zipped && typeof JSZip === "undefined") {
    setApplyStatus(t("status.zipLoading"), "error");
    return;
  }

  busy = true;
  $("downloadAll").disabled = true;
  setApplyStatus("");
  const total = images.length;
  const failed = [];

  try {
    if (!zipped) {
      const image = images[0];
      setProgress(0.3, t("progress.writing", { done: 0, total: 1 }));
      const blob = await writeExif(image.file, state.images.indexOf(image));
      setProgress(1, t("progress.writing", { done: 1, total: 1 }));
      saveBlob(blob, outputName(image));
    } else {
      const zip = new JSZip();
      const used = new Set();
      for (let i = 0; i < total; i += 1) {
        const image = images[i];
        setProgress(i / total * 0.85, t("progress.writing", { done: i, total }));
        await nextTick();
        try {
          const blob = await writeExif(image.file, state.images.indexOf(image));
          let name = outputName(image);
          for (let n = 2; used.has(name.toLowerCase()); n += 1) name = outputName(image).replace(/(\.[^.]+)?$/, ` (${n})$1`);
          used.add(name.toLowerCase());
          zip.file(name, blob, { binary: true });
        } catch (error) {
          failed.push(image.name);
        }
      }
      if (failed.length === total) throw new Error(t("err.allFailed"));
      setProgress(0.85, t("progress.zipping"));
      const out = await zip.generateAsync({ type: "blob", compression: "STORE", streamFiles: true }, (meta) =>
        setProgress(0.85 + (meta.percent / 100) * 0.15, t("progress.zipping"))
      );
      const film = selectedFilm();
      saveBlob(out, `${film ? film.name : "exif"}_${localDate()}.zip`);
    }

    const film = selectedFilm();
    if (film?.name) {
      markFilmUsed(film.name);
      renderFilmCards();
    }
    const done = total - failed.length;
    if (failed.length) {
      setApplyStatus(t("status.partial", { done, failed: failed.join(", ") }), "warning");
    } else {
      setApplyStatus(t("status.downloaded", { count: done }), "success");
      toast(t("status.downloaded", { count: done }), "success");
    }
  } catch (error) {
    setApplyStatus(error.message, "error");
  } finally {
    busy = false;
    $("downloadAll").disabled = false;
    setTimeout(() => setProgress(null), 600);
  }
}

$("downloadAll").addEventListener("click", () => download(state.images));
on("action:downloadOne", (imageId) => download(state.images.filter((img) => img.id === imageId)));
on("action:openDetail", openImageDetail);

// ---------- presets tab: films ----------

$("filmTargetTag").addEventListener("change", (event) => {
  const option = event.target.selectedOptions[0];
  // Move an already chosen film name from the old tag to the new one; the ISO entry stays as is.
  const previous = filmTarget();
  const film = selectedFilm();
  setFilmTargetTag(option.dataset.ifd, option.dataset.key, option.dataset.label);
  if (film) {
    state.entries = state.entries.filter((e) => !(e.ifd === previous.ifd && e.key === previous.key));
    const target = filmTarget();
    setEntry(target.ifd, target.key, film.name, target.label);
  }
  toast(t("film.targetChanged", { tag: option.dataset.label }), "success");
});

$("filmAddForm").addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    const film = addFilm($("filmAddName").value, $("filmAddIso").value);
    event.target.reset();
    toast(t("film.added", { name: film.name }), "success");
  } catch (error) {
    toast(error.message, "error");
  }
});
$("filmMgmtSearch").addEventListener("input", (event) => setFilmListFilter(event.target.value));

on("action:removeFilm", (filmId) => {
  const film = state.filmPresets.films.find((f) => f.id === filmId);
  removeFilm(filmId);
  if (film) toast(t("film.removed", { name: film.name }), "info");
});
on("action:renameFilm", ({ filmId, newName, newIso }) => renamFilm(filmId, newName, newIso));
on("action:reorderFilm", ({ filmId, direction }) => reorderFilm(filmId, direction));

// ---------- presets tab: groups & values ----------

$("presetGroupForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const option = $("presetGroupTag").selectedOptions[0];
  try {
    const group = addPresetGroup({
      name: $("presetGroupName").value,
      ifd: option.dataset.ifd,
      key: option.dataset.key,
      label: option.dataset.label,
    });
    $("presetGroupName").value = "";
    toast(t("status.groupAdded", { name: group.name }), "success");
  } catch (error) {
    toast(error.message, "error");
  }
});

$("activePresetGroup").addEventListener("change", (event) => setActivePresetGroup(event.target.value));
on("action:setActiveGroup", setActivePresetGroup);

on("action:removePresetGroup", (groupId) => {
  const group = state.presets.groups.find((g) => g.id === groupId);
  if (!group) return;
  if (group.values.length && !confirm(t("confirm.removeGroup", { name: group.name, count: group.values.length }))) return;
  removePresetGroup(groupId);
  toast(t("status.groupRemoved", { name: group.name }), "info");
});
on("action:renameGroup", ({ groupId, newName }) => renameGroup(groupId, newName));
on("action:reorderGroup", ({ groupId, direction }) => reorderGroup(groupId, direction));

function validateForGroup(group, value) {
  parseTagValue(group.target.ifd, group.target.key, value);
}

$("presetValueForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const group = getActivePresetGroup();
  if (!group) {
    toast(t("status.createGroupFirst"), "warning");
    return;
  }
  try {
    validateForGroup(group, $("presetValueInput").value);
    addPresetValue(group.id, $("presetValueInput").value);
    $("presetValueInput").value = "";
    toast(t("status.valueAdded", { group: group.name }), "success");
  } catch (error) {
    toast(error.message, "error");
  }
});

on("action:removePresetValue", ({ groupId, valueId }) => removePresetValue(groupId, valueId));
on("action:renameValue", ({ groupId, valueId, newLabel }) => {
  const group = state.presets.groups.find((g) => g.id === groupId);
  try {
    if (group) validateForGroup(group, newLabel);
    renameValue(groupId, valueId, newLabel);
  } catch (error) {
    toast(error.message, "error");
    emit("presets");
  }
});
on("action:reorderValue", ({ groupId, valueId, direction }) => reorderValue(groupId, valueId, direction));

// ---------- presets tab: backup & reset ----------

function closeMenus() {
  document.querySelectorAll("details.menu[open]").forEach((menu) => menu.removeAttribute("open"));
}
document.addEventListener("click", (event) => {
  if (!event.target.closest("details.menu")) closeMenus();
});

$("exportPresets").addEventListener("click", () => {
  const combined = { presets: JSON.parse(exportPresetJson()), filmPresets: JSON.parse(exportFilmJson()) };
  const blob = new Blob([JSON.stringify(combined, null, 2)], { type: "application/json" });
  saveBlob(blob, `exif-presets-${localDate()}.json`);
  toast(t("status.exported"), "success");
});

const importInput = $("importPresetsInput");
$("importPresets").addEventListener("click", () => importInput.click());
importInput.addEventListener("change", async () => {
  const [file] = importInput.files;
  importInput.value = "";
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    // Accept the combined backup format and the older presets-only format.
    const rawPresets = parsed.presets ?? (Array.isArray(parsed.groups) ? parsed : { groups: [] });
    const rawFilms = parsed.filmPresets ?? null;
    openMergeDialog({
      title: t("merge.titleFile", { file: file.name }),
      presets: normalizePresets(rawPresets),
      films: Array.isArray(rawFilms?.films) ? rawFilms.films.filter((f) => f && f.name) : [],
      onReplace: () => {
        importPresetJson(JSON.stringify(rawPresets));
        if (rawFilms) importFilmJson(JSON.stringify(rawFilms));
      },
    });
  } catch (error) {
    toast(t("status.importFailed", { error: error.message }), "error");
  }
});

$("mergeConfirm").addEventListener("click", () => {
  const merge = getMergeState();
  if (!merge) return;
  if (merge.selections.length) mergePresets(merge.incoming, merge.selections);
  if (merge.films.length) mergeFilms({ films: merge.films });
  closeMergeDialog();
  toast(t("status.merged"), "success");
});

$("mergeReplace").addEventListener("click", () => {
  const merge = getMergeState();
  if (!merge?.onReplace || !confirm(t("confirm.replace"))) return;
  try {
    merge.onReplace();
    closeMergeDialog();
    toast(t("status.replaced"), "success");
  } catch (error) {
    toast(t("status.importFailed", { error: error.message }), "error");
  }
});

$("mergeDefaultPresets").addEventListener("click", () => {
  closeMenus();
  openMergeDialog({ title: t("merge.titleDefaults"), presets: getDefaultPresets(), films: getDefaultFilms().films });
});

$("resetPresets").addEventListener("click", () => {
  closeMenus();
  if (!confirm(t("confirm.resetDefault"))) return;
  resetPresetsToDefault();
  resetFilmsToDefault();
  toast(t("status.resetDone"), "success");
});

$("hardClearPresets").addEventListener("click", () => {
  closeMenus();
  if (!confirm(t("confirm.hardClear"))) return;
  hardClearPresets();
  hardClearFilms();
  toast(t("status.hardCleared"), "info");
});
