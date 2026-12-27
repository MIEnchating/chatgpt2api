const STORAGE_KEY = "chatgpt2api:ui";

function readPreferences(storage: Storage): Record<string, unknown> {
  const data = JSON.parse(storage.getItem(STORAGE_KEY) || "{}");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid UI preferences");
  return data;
}

export function readBrowserPreference(key: string): unknown {
  try {
    const data = readPreferences(window.localStorage);
    if (Object.hasOwn(data, key)) return data[key];
  } catch {
    // Browser storage is optional.
  }
}

export function writeBrowserPreference(key: string, value: unknown) {
  try {
    const storage = window.localStorage;
    const data = readPreferences(storage);
    if (value == null) {
      if (!Object.hasOwn(data, key)) return true;
      delete data[key];
    } else {
      data[key] = value;
    }
    if (Object.keys(data).length) storage.setItem(STORAGE_KEY, JSON.stringify(data));
    else storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function migrateBrowserPreferences() {
  try {
    const storage = window.localStorage;
    const data = readPreferences(storage);
    const migrated: string[] = [];
    const fixed = new Map([
      ["yunmian-canvas-side-panel", "canvasPanel"],
      ["yunmian-canvas-image-toolbar", "canvasToolbar"],
    ]);
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key) continue;
      if (key === "chatgpt2api:color-theme") {
        const theme = storage.getItem(key);
        if (theme === "light" || theme === "dark") data.colorTheme ??= theme;
        migrated.push(key);
        continue;
      }
      const scoped = /^chatgpt2api:(studio-sidebar|navigation-pins):(.+)$/.exec(key);
      const target = scoped ? key.slice("chatgpt2api:".length) : fixed.get(key);
      if (!target) continue;
      let value;
      try { value = JSON.parse(storage.getItem(key) || "null"); } catch { continue; }
      const empty = scoped?.[1] === "studio-sidebar" ? !value?.pinnedIds?.length && !value?.unreadIds?.length
        : scoped?.[1] === "navigation-pins" && !value?.length;
      if (!empty && value && !Object.hasOwn(data, target)) data[target] = value;
      migrated.push(key);
    }
    if (!migrated.length) return;
    if (Object.keys(data).length) storage.setItem(STORAGE_KEY, JSON.stringify(data));
    for (const key of migrated) storage.removeItem(key);
  } catch {
    // Leave the original keys intact if the merged write fails.
  }
}
