import { state, emit } from "./state.js";
import { t } from "./i18n.js";

// EXIF tags offered in the UI. `type` follows the EXIF spec and decides how a
// typed value is converted before it is written.
export const EXIF_TAGS = [
  { ifd: "0th", key: 0x010e, label: "ImageDescription", type: "Ascii" },
  { ifd: "0th", key: 0x010f, label: "Make", type: "Ascii" },
  { ifd: "0th", key: 0x0110, label: "Model", type: "Ascii" },
  { ifd: "0th", key: 0x0112, label: "Orientation", type: "Short" },
  { ifd: "0th", key: 0x011a, label: "XResolution", type: "Rational" },
  { ifd: "0th", key: 0x011b, label: "YResolution", type: "Rational" },
  { ifd: "0th", key: 0x0128, label: "ResolutionUnit", type: "Short" },
  { ifd: "0th", key: 0x0131, label: "Software", type: "Ascii" },
  { ifd: "0th", key: 0x0132, label: "DateTime", type: "Ascii", format: "datetime" },
  { ifd: "0th", key: 0x013b, label: "Artist", type: "Ascii" },
  { ifd: "0th", key: 0x8298, label: "Copyright", type: "Ascii" },
  { ifd: "Exif", key: 0x829a, label: "ExposureTime", type: "Rational", example: "1/125" },
  { ifd: "Exif", key: 0x829d, label: "FNumber", type: "Rational", example: "2.8" },
  { ifd: "Exif", key: 0x8822, label: "ExposureProgram", type: "Short" },
  { ifd: "Exif", key: 0x8827, label: "ISOSpeedRatings", type: "Short", example: "400" },
  { ifd: "Exif", key: 0x9003, label: "DateTimeOriginal", type: "Ascii", format: "datetime" },
  { ifd: "Exif", key: 0x9004, label: "DateTimeDigitized", type: "Ascii", format: "datetime" },
  { ifd: "Exif", key: 0x9201, label: "ShutterSpeedValue", type: "SRational" },
  { ifd: "Exif", key: 0x9204, label: "ExposureBiasValue", type: "SRational", example: "-1/3" },
  { ifd: "Exif", key: 0x9207, label: "MeteringMode", type: "Short" },
  { ifd: "Exif", key: 0x9209, label: "Flash", type: "Short" },
  { ifd: "Exif", key: 0x920a, label: "FocalLength", type: "Rational", example: "50" },
  { ifd: "Exif", key: 0x920d, label: "SubjectDistance", type: "Rational" },
  { ifd: "Exif", key: 0xa402, label: "ExposureMode", type: "Short" },
  { ifd: "Exif", key: 0xa403, label: "WhiteBalance", type: "Short" },
  { ifd: "Exif", key: 0xa405, label: "FocalLengthIn35mmFilm", type: "Short", example: "50" },
  { ifd: "Exif", key: 0xa406, label: "SceneCaptureType", type: "Short" },
  { ifd: "Exif", key: 0xa408, label: "Contrast", type: "Short" },
  { ifd: "Exif", key: 0xa409, label: "Saturation", type: "Short" },
  { ifd: "Exif", key: 0xa40a, label: "Sharpness", type: "Short" },
  { ifd: "Exif", key: 0xa433, label: "LensMake", type: "Ascii" },
  { ifd: "Exif", key: 0xa434, label: "LensModel", type: "Ascii" },
];

export const DATE_ORIGINAL_TAG = { ifd: "Exif", key: 0x9003, label: "DateTimeOriginal" };

const TAG_INDEX = new Map(EXIF_TAGS.map((tag) => [`${tag.ifd}-${tag.key}`, tag]));

export function getTagInfo(ifd, key) {
  const known = TAG_INDEX.get(`${ifd}-${Number(key)}`);
  if (known) return known;
  const lib = typeof piexif !== "undefined" ? piexif.TAGS?.[ifd]?.[key] : null;
  return {
    ifd,
    key: Number(key),
    label: lib?.name || `0x${Number(key).toString(16).padStart(4, "0")}`,
    type: lib?.type || "Ascii",
  };
}

export function tagLabel(ifd, key) {
  return getTagInfo(ifd, key).label;
}

export function tagHint(ifd, key) {
  const info = getTagInfo(ifd, key);
  if (info.format === "datetime") return t("hint.datetime");
  if (info.type === "Rational" || info.type === "SRational") {
    return t("hint.rational", { example: info.example || "2.8" });
  }
  if (info.type === "Short" || info.type === "Long") {
    return t("hint.integer", { example: info.example || "1" });
  }
  return "";
}

// ---------- value conversion ----------

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

function toRational(raw, label, signed) {
  const fail = () => new Error(t("err.rational", { tag: label }));
  const s = String(raw)
    .trim()
    .replace(/^f\s*\/\s*/i, "")
    .replace(/\s*(mm|sec|s|ev)$/i, "")
    .trim();

  const fraction = s.match(/^(-?\d+)\s*\/\s*(\d+)$/);
  if (fraction) {
    const num = Number.parseInt(fraction[1], 10);
    const den = Number.parseInt(fraction[2], 10);
    if (den === 0 || (!signed && num < 0)) throw fail();
    return [num, den];
  }

  if (!/^-?\d+(\.\d+)?$/.test(s)) throw fail();
  const negative = s.startsWith("-");
  if (negative && !signed) throw fail();
  const decimals = Math.min((s.split(".")[1] || "").length, 6);
  const den = 10 ** decimals;
  const num = Math.round(Math.abs(Number(s)) * den);
  const g = gcd(num, den) || 1;
  return [(negative ? -1 : 1) * (num / g), den / g];
}

function toInteger(raw, label, max) {
  const s = String(raw).trim().replace(/^iso\s*/i, "");
  if (!/^\d+$/.test(s)) throw new Error(t("err.integer", { tag: label }));
  const value = Number.parseInt(s, 10);
  if (value > max) throw new Error(t("err.integer", { tag: label }));
  return value;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

export function formatExifDate(date) {
  return `${date.getFullYear()}:${pad(date.getMonth() + 1)}:${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function toExifDateTime(raw, label) {
  const m = String(raw)
    .trim()
    .match(/^(\d{4})[-:./](\d{1,2})[-:./](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) throw new Error(t("err.datetime", { tag: label }));
  const [, y, mo, d, h = "0", mi = "0", s = "0"] = m;
  const date = new Date(+y, +mo - 1, +d, +h, +mi, +s);
  if (date.getMonth() !== +mo - 1 || +h > 23 || +mi > 59 || +s > 59) {
    throw new Error(t("err.datetime", { tag: label }));
  }
  return formatExifDate(date);
}

// piexif writes each JS char as one byte, so non-ASCII text is UTF-8 encoded first.
function encodeUtf8(str) {
  return unescape(encodeURIComponent(str));
}

function decodeUtf8(str) {
  try {
    return decodeURIComponent(escape(str));
  } catch {
    return str;
  }
}

/** Converts user input to the value piexif expects for this tag. Throws on invalid input. */
export function parseTagValue(ifd, key, raw) {
  const info = getTagInfo(ifd, key);
  const text = String(raw ?? "").trim();
  if (!text) throw new Error(t("err.empty"));

  switch (info.type) {
    case "Rational":
      return toRational(text, info.label, false);
    case "SRational":
      return toRational(text, info.label, true);
    case "Short":
      return toInteger(text, info.label, 0xffff);
    case "Long":
      return toInteger(text, info.label, 0xffffffff);
    default:
      if (info.format === "datetime") return toExifDateTime(text, info.label);
      return encodeUtf8(text);
  }
}

/** Human-readable form of a value read from a file (or produced by parseTagValue). */
export function formatExifValue(ifd, key, value) {
  const info = getTagInfo(ifd, key);
  const rational = (pair) => {
    const [n, d] = pair;
    if (!d) return "—";
    if (info.label === "ExposureTime" && n > 0 && n < d) {
      return `1/${Math.round(d / n)}`;
    }
    const v = n / d;
    return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(4)));
  };

  if (Array.isArray(value)) {
    if (value.length === 2 && typeof value[0] === "number" && (info.type || "").includes("Rational")) {
      return rational(value);
    }
    if (value.every(Array.isArray)) return value.map(rational).join(", ");
    return value.join(", ");
  }
  if (typeof value === "string") {
    const clean = value.replace(/\0+$/, "");
    if (info.type === "Undefined" || /[\x00-\x08]/.test(clean)) {
      return t("detail.binary", { bytes: value.length });
    }
    return decodeUtf8(clean);
  }
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value);
}

// ---------- entries ----------

/** Sets (or replaces) the value for one tag. Throws with a translated message on bad input. */
export function setEntry(ifd, keyInput, valueInput, label = null) {
  const key = Number(keyInput);
  const value = parseTagValue(ifd, key, valueInput);
  const entry = {
    id: `${ifd}-${key}`,
    ifd,
    key,
    label: label || tagLabel(ifd, key),
    value,
    original: String(valueInput).trim(),
  };
  const index = state.entries.findIndex((item) => item.ifd === ifd && item.key === key);
  if (index >= 0) state.entries[index] = entry;
  else state.entries.push(entry);
  emit("entries");
  return entry;
}

export function getEntry(ifd, key) {
  return state.entries.find((item) => item.ifd === ifd && item.key === Number(key)) || null;
}

export function removeEntry(entryId) {
  state.entries = state.entries.filter((entry) => entry.id !== entryId);
  emit("entries");
}

export function clearEntries() {
  state.entries = [];
  emit("entries");
}

// ---------- shooting date ----------

export function setShotDate(patch) {
  state.shotDate = { ...state.shotDate, ...patch };
  emit("entries");
}

export function shotDateFor(index) {
  const { date, time, increment } = state.shotDate;
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = (time || "12:00").split(":").map(Number);
  const value = new Date(y, m - 1, d, hh || 0, mm || 0, 0);
  if (increment) value.setMinutes(value.getMinutes() + index);
  return formatExifDate(value);
}

export function hasPlannedChanges() {
  return state.entries.length > 0 || Boolean(state.shotDate.date);
}

/** Every tag write planned for the image at `index`. */
export function buildPlan(index) {
  const plan = state.entries.map(({ ifd, key, value, label }) => ({ ifd, key, value, label }));
  const date = shotDateFor(index);
  if (date) {
    const filtered = plan.filter((p) => !(p.ifd === DATE_ORIGINAL_TAG.ifd && p.key === DATE_ORIGINAL_TAG.key));
    filtered.push({ ...DATE_ORIGINAL_TAG, value: date });
    return filtered;
  }
  return plan;
}

// ---------- reading / writing files ----------

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function dataUrlToBlob(dataUrl) {
  const [header, base64] = dataUrl.split(",");
  const mime = header.match(/:(.*?);/)?.[1] || "image/jpeg";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function emptyExif() {
  return { "0th": {}, Exif: {}, GPS: {}, Interop: {}, "1st": {}, thumbnail: null };
}

export async function readExif(file) {
  const dataUrl = await readAsDataUrl(file);
  try {
    return piexif.load(dataUrl);
  } catch {
    return emptyExif();
  }
}

/** Returns a new JPEG Blob of `file` with the planned EXIF written. The original file is untouched. */
export async function writeExif(file, index) {
  const dataUrl = await readAsDataUrl(file);
  let exif;
  try {
    exif = piexif.load(dataUrl);
  } catch {
    exif = emptyExif();
  }

  buildPlan(index).forEach(({ ifd, key, value }) => {
    if (!exif[ifd]) exif[ifd] = {};
    exif[ifd][key] = value;
  });

  let bytes;
  try {
    bytes = piexif.dump(exif);
  } catch {
    // Some scanners write thumbnail/interop data piexif cannot re-encode. Drop those and retry.
    try {
      bytes = piexif.dump({ ...exif, Interop: {}, "1st": {}, thumbnail: null });
    } catch (error) {
      console.error("EXIF write error", file.name, error);
      throw new Error(t("err.write", { file: file.name }));
    }
  }
  return dataUrlToBlob(piexif.insert(bytes, dataUrl));
}
