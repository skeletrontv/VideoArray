/* store.js: what this browser keeps between visits, outside the project's own file.
 *
 * Defines: Saved, BrowserStore
 *
 * Saved: small settings (localStorage), as JSON under one key each. BrowserStore: files and records (IndexedDB), one
 * object per kind: FolderStore, RecentStore, ProxyStore, GeneratedStore, MomentStore, WallPhotos, WallSetups, TrackingFiles, each
 * defined beside the code that uses it.
 */
'use strict';

const Saved = {
  /* → what was written under `key`, or `fallback` (nothing there, unreadable, or storage is blocked) */
  read(key, fallback = null) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  /* → false when it couldn't be kept (storage full or blocked) */
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      console.warn(`Could not keep ${key}:`, error);
      return false;
    }
  },
};

/* One store of records { key, … } in the IndexedDB database `name`. `stores`: every store that database has. The
   database is opened at the first use, and again if the browser closed it. */
class BrowserStore {
  static asked = false; // for storage Chrome won't clear when the disk runs low (it may say no)

  constructor(name, store, { stores = [store], options = { keyPath: 'key' } } = {}) {
    Object.assign(this, { name, store, stores, options, opening: null });
  }

  open() {
    this.opening ||= new Promise((resolve, reject) => {
      const request = indexedDB.open(this.name, 1);
      request.onupgradeneeded = () => {
        for (const store of this.stores) request.result.createObjectStore(store, this.options);
      };
      request.onsuccess = () => {
        request.result.onclose = () => (this.opening = null);
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      this.opening = null;
      throw error;
    });
    if (!BrowserStore.asked && navigator.storage && navigator.storage.persist) {
      BrowserStore.asked = true;
      navigator.storage.persist().catch(() => {});
    }
    return this.opening;
  }

  /* `use(objects)` in a transaction of its own → the result of the request it returns, once all is written */
  async run(mode, use) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.store, mode);
      const request = use(transaction.objectStore(this.store));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      transaction.onerror = transaction.onabort = () => reject(transaction.error); // (abort: the disk is full)
    });
  }

  get(key) {
    return this.run('readonly', (objects) => objects.get(key));
  }
  all() {
    return this.run('readonly', (objects) => objects.getAll());
  }
  /* the records whose key starts with `start` */
  from(start) {
    return this.run('readonly', (objects) => objects.getAll(IDBKeyRange.bound(start, `${start}\uffff`)));
  }
  /* `key`: only where records don't hold their own */
  put(record, key) {
    return this.run('readwrite', (objects) => objects.put(record, key));
  }
  /* one key, or a list */
  remove(keys) {
    return this.run('readwrite', (objects) => {
      for (const key of [keys].flat()) objects.delete(key);
    });
  }
}
