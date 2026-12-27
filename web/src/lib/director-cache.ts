// Share the director's IndexedDB store with its captures and local model files.
const database = "storyai-3d-director";
const storeName = "local_media";
const scenes = database + ":";
const captures = "v1:camera-captures:";
const models = "v1:local-model:";

function projectScope(projectId: string) {
  return `canvas/${encodeURIComponent(projectId)}/`;
}

function prefixRange(prefix: string) {
  return IDBKeyRange.bound(prefix, prefix + "\uffff");
}

function updateCache(write: (store: IDBObjectStore) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(database);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const transaction = db.transaction(storeName, "readwrite");
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
        write(transaction.objectStore(storeName));
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

function putIfMissing(store: IDBObjectStore, key: string, value: unknown) {
  const request = store.getKey(key);
  request.onsuccess = () => {
    if (request.result === undefined) store.put(value, key);
  };
}

export async function migrateDirectorScenes() {
  try {
    const snapshots = new Map<string, string>();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key !== database && !key?.startsWith(scenes)) continue;
      const raw = localStorage.getItem(key);
      if (raw) snapshots.set(key, raw);
    }
    if (!snapshots.size) return;
    await updateCache(store => {
      for (const [key, raw] of snapshots) {
        try {
          const snapshot = JSON.parse(raw);
          if (snapshot?.project || snapshot?.version) putIfMissing(store, key, snapshot);
          else snapshots.delete(key);
        } catch {
          snapshots.delete(key);
        }
      }
    });
    for (const [key, raw] of snapshots) {
      if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
    }
  } catch {
    // Keep original snapshots if the transaction could not commit.
  }
}

export async function prepareDirectorCache(projectId: string, nodeId: string) {
  const scope = projectScope(projectId) + encodeURIComponent(nodeId);
  try {
    await updateCache(store => {
      // Copies can share a legacy node ID. Keep that source until its last project is deleted.
      const existing = store.getKey(scenes + scope);
      existing.onsuccess = () => {
        if (existing.result !== undefined) return;
        for (const prefix of [scenes, captures]) {
          const request = store.get(prefix + nodeId);
          request.onsuccess = () => {
            if (request.result !== undefined) putIfMissing(store, prefix + scope, request.result);
          };
        }
        const prefix = models + nodeId + ":";
        const files = store.openCursor(prefixRange(prefix));
        files.onsuccess = () => {
          const cursor = files.result;
          if (!cursor) return;
          putIfMissing(store, models + scope + ":" + String(cursor.key).slice(prefix.length), cursor.value);
          cursor.continue();
        };
      };
    });
  } catch {
    // The server project can still be opened without a browser cache.
  }
  return scope;
}

export async function deleteDirectorCache(projectId: string, deletedNodeIds: string[] = []) {
  try {
    await updateCache(store => {
      for (const prefix of [scenes, captures, models]) {
        store.delete(prefixRange(prefix + projectScope(projectId)));
      }
      for (const id of deletedNodeIds) {
        store.delete(scenes + id);
        store.delete(captures + id);
        store.delete(prefixRange(models + id + ":"));
      }
    });
  } catch {
    // Project deletion has already succeeded on the server.
  }
  try {
    for (const id of deletedNodeIds) localStorage.removeItem(scenes + id);
  } catch {
    // Local storage can be blocked independently of IndexedDB.
  }
}
