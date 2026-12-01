/**
 * Säker åtkomst till localStorage med automatisk fallback till minneslagring
 * (t.ex. vid privat surfning, SSR eller i testmiljöer). Probar endast en gång.
 */

export interface KeyValueStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

const memoryFallback = new Map<string, string>();

const memoryStorage: KeyValueStorage = {
  getItem: (key) => memoryFallback.get(key) ?? null,
  setItem: (key, value) => {
    memoryFallback.set(key, value);
  },
  removeItem: (key) => {
    memoryFallback.delete(key);
  },
};

let resolvedStorage: KeyValueStorage | null = null;

function probeStorage(): KeyValueStorage {
  try {
    const candidate =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : typeof globalThis !== 'undefined' && 'localStorage' in globalThis
        ? (globalThis as { localStorage?: Storage }).localStorage
        : undefined;

    if (candidate) {
      const testKey = '__livslinjen_storage_probe__';
      candidate.setItem(testKey, '1');
      candidate.removeItem(testKey);
      return candidate;
    }
  } catch {
    // localStorage blockerad eller otillgänglig -> använd minneslagring
  }
  return memoryStorage;
}

export function getSafeStorage(): KeyValueStorage {
  if (!resolvedStorage) {
    resolvedStorage = probeStorage();
  }
  return resolvedStorage;
}

export function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = getSafeStorage().getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStorageJson(key: string, value: unknown): void {
  try {
    getSafeStorage().setItem(key, JSON.stringify(value));
  } catch {
    // Ignorera kvotfel eller restriktiva lägen – spelet fungerar vidare utan persistens.
  }
}

export function removeStorageKey(key: string): void {
  try {
    getSafeStorage().removeItem(key);
  } catch {}
}
