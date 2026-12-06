import { nextId, state, emit } from "./state.js";

const THUMB_SIZE = 360;

export function toReadableSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isJpeg(file) {
  return file.type === "image/jpeg" || /\.jpe?g$/i.test(file.name);
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

// Downscaled thumbnails keep memory low when a whole roll of large scans is loaded.
async function makeThumbnail(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, THUMB_SIZE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    return URL.createObjectURL(blob || file);
  } catch {
    return URL.createObjectURL(file);
  }
}

async function fillThumbnails(images) {
  for (const image of images) {
    if (!state.images.includes(image)) continue;
    image.thumbUrl = await makeThumbnail(image.file);
    emit("thumb", image);
  }
}

/** Adds JPEG files, skipping duplicates. Images are kept in natural file-name order (frame order). */
export function addFiles(fileList) {
  const files = Array.from(fileList || []);
  const jpegs = files.filter(isJpeg);
  const existing = new Set(state.images.map((img) => `${img.name}|${img.bytes}`));

  const added = [];
  jpegs.forEach((file) => {
    const signature = `${file.name}|${file.size}`;
    if (existing.has(signature)) return;
    existing.add(signature);
    added.push({
      id: nextId(),
      name: file.name,
      file,
      bytes: file.size,
      size: toReadableSize(file.size),
      thumbUrl: null,
    });
  });

  state.images.push(...added);
  state.images.sort((a, b) => collator.compare(a.name, b.name));
  emit("images");
  fillThumbnails(added);

  return {
    added: added.length,
    notJpeg: files.length - jpegs.length,
    duplicate: jpegs.length - added.length,
  };
}

function release(image) {
  if (image.thumbUrl) URL.revokeObjectURL(image.thumbUrl);
}

export function removeImage(imageId) {
  const image = state.images.find((img) => img.id === imageId);
  if (image) release(image);
  state.images = state.images.filter((img) => img.id !== imageId);
  emit("images");
}

export function clearImages() {
  state.images.forEach(release);
  state.images = [];
  emit("images");
}
