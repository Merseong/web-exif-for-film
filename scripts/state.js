export const state = {
  images: [], // { id, name, file, bytes, size, thumbUrl }
  entries: [], // { id, ifd, key, label, value, original }
  shotDate: { date: "", time: "12:00", increment: true }, // DateTimeOriginal per frame
  presets: { groups: [], activeGroupId: null }, // { groups, activeGroupId }
  filmPresets: { films: [], targetTag: null }, // { films, targetTag }
  activeTab: "apply", // "apply" | "presets"
  currentStep: 1, // 1 | 2 | 3
};

const listeners = new Map();

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, []);
  listeners.get(event).push(fn);
}

export function emit(event, detail) {
  listeners.get(event)?.forEach((fn) => fn(detail));
}

let idCounter = 0;

export function nextId() {
  idCounter += 1;
  return idCounter.toString();
}
