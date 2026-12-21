// Every test runs with the feature modules registered, as an app that imports `gridnova` does
// (tests that import a source file directly, such as the formula engine, need the functions).
// test/lite.test.ts loads `src/lite` in a fresh module graph to check the grid without them.
import '../src';

// Node 25+ has its own global `localStorage` / `sessionStorage`. Without `--localstorage-file`
// it is undefined, and it shadows jsdom's, so the state tests would fail on those versions.
// Where the storage is not usable, put an in-memory one in its place.
class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  clear(): void {
    this.items.clear();
  }
  getItem(key: string): string | null {
    return this.items.get(String(key)) ?? null;
  }
  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.items.delete(String(key));
  }
  setItem(key: string, value: string): void {
    this.items.set(String(key), String(value));
  }
}

function usable(name: 'localStorage' | 'sessionStorage'): boolean {
  try {
    const storage = (globalThis as Record<string, unknown>)[name] as Storage | undefined;
    return typeof storage?.getItem === 'function';
  } catch {
    return false;
  }
}

// test/ssr.test.ts runs without a DOM: leave that one as Node has it.
for (const name of typeof window === 'undefined'
  ? []
  : (['localStorage', 'sessionStorage'] as const)) {
  if (usable(name)) continue;
  const storage = new MemoryStorage();
  for (const target of new Set<object>([globalThis, window])) {
    Object.defineProperty(target, name, { value: storage, configurable: true, writable: true });
  }
}
