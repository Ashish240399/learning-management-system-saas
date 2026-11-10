/**
 * Minimal storage abstraction. Swapping `BrowserLocalStorage` for
 * `InMemoryStore` (tests / server) or any other key-value backend
 * (IndexedDB, Redis…) requires no change to repositories or services.
 */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(): string[];
}

export class InMemoryStore implements KeyValueStore {
  private readonly data = new Map<string, string>();
  get(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  set(key: string, value: string) {
    this.data.set(key, value);
  }
  remove(key: string) {
    this.data.delete(key);
  }
  keys() {
    return [...this.data.keys()];
  }
}

export class BrowserLocalStorage implements KeyValueStore {
  private readonly fallback = new InMemoryStore();

  private get storage(): Storage | null {
    try {
      return typeof window !== "undefined" ? window.localStorage : null;
    } catch {
      return null; // private mode / blocked storage
    }
  }
  get(key: string) {
    const s = this.storage;
    return s ? s.getItem(key) : this.fallback.get(key);
  }
  set(key: string, value: string) {
    const s = this.storage;
    if (!s) return this.fallback.set(key, value);
    try {
      s.setItem(key, value);
    } catch (err) {
      console.error("[storage] quota exceeded, falling back to memory", err);
      this.fallback.set(key, value);
    }
  }
  remove(key: string) {
    const s = this.storage;
    if (s) s.removeItem(key);
    else this.fallback.remove(key);
  }
  keys() {
    const s = this.storage;
    if (!s) return this.fallback.keys();
    return Array.from({ length: s.length }, (_, i) => s.key(i)!).filter(Boolean);
  }
}

/** Isolate one logical store inside a shared key-value backend. */
export class NamespacedKeyValueStore implements KeyValueStore {
  constructor(private readonly store: KeyValueStore, private readonly namespace: string) {}

  get(key: string) {
    return this.store.get(`${this.namespace}${key}`);
  }

  set(key: string, value: string) {
    this.store.set(`${this.namespace}${key}`, value);
  }

  remove(key: string) {
    this.store.remove(`${this.namespace}${key}`);
  }

  keys() {
    return this.store.keys()
      .filter((key) => key.startsWith(this.namespace))
      .map((key) => key.slice(this.namespace.length));
  }
}

/** Legacy tab storage, used only to migrate quick demo data from older app versions. */
export class BrowserSessionStorage implements KeyValueStore {
  private readonly fallback = new InMemoryStore();

  private get storage(): Storage | null {
    try {
      return typeof window !== "undefined" ? window.sessionStorage : null;
    } catch {
      return null;
    }
  }

  get(key: string) {
    const storage = this.storage;
    return storage ? storage.getItem(key) : this.fallback.get(key);
  }

  set(key: string, value: string) {
    const storage = this.storage;
    if (storage) {
      try {
        storage.setItem(key, value);
      } catch (error) {
        console.error("[storage] session storage is unavailable, falling back to memory", error);
        this.fallback.set(key, value);
      }
    } else this.fallback.set(key, value);
  }

  remove(key: string) {
    const storage = this.storage;
    if (storage) storage.removeItem(key);
    else this.fallback.remove(key);
  }

  keys() {
    const storage = this.storage;
    if (!storage) return this.fallback.keys();
    return Array.from({ length: storage.length }, (_, index) => storage.key(index)!).filter(Boolean);
  }
}
