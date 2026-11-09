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
