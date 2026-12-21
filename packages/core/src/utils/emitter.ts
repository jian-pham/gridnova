/** A handler as stored: `on` takes one typed for its event, called only with that payload. */
type Handler = { fn(payload: unknown): void }['fn'];

/** What `ask` adds to a payload. */
interface Cancelable {
  cancelled?: boolean;
  cancel?: () => void;
}

/**
 * Typed events. `Events` are the payloads handlers receive; `Raw` the payloads `emit` takes,
 * which `decorate` completes (the grid adds `type`, `origin` and `api`).
 */
export class Emitter<Events extends object, Raw extends { [K in keyof Events]: unknown } = Events> {
  private handlers = new Map<keyof Events, Set<Handler>>();

  constructor(
    private readonly decorate?: (name: keyof Events, payload: Record<string, unknown>) => void,
  ) {}

  on<K extends keyof Events>(name: K, handler: (payload: Events[K]) => void): () => void {
    let set = this.handlers.get(name);
    if (!set) this.handlers.set(name, (set = new Set()));
    set.add(handler as Handler);
    return () => this.off(name, handler);
  }

  off<K extends keyof Events>(name: K, handler: (payload: Events[K]) => void): void {
    this.handlers.get(name)?.delete(handler as Handler);
  }

  /** True when something listens to `name` (to skip building costly payloads). */
  has(name: keyof Events): boolean {
    return !!this.handlers.get(name)?.size;
  }

  emit<K extends keyof Events>(name: K, payload: Raw[K]): void {
    const set = this.handlers.get(name);
    if (!set?.size) return;
    this.decorate?.(name, payload as Record<string, unknown>);
    for (const h of [...set]) {
      try {
        h(payload);
      } catch (err) {
        console.error(`[gridnova] error in "${String(name)}" handler`, err);
      }
    }
  }

  /**
   * Emits a cancelable event: handlers may call `payload.cancel()`, and may change the
   * payload's fields the event documents as editable. Returns false when cancelled.
   */
  ask<K extends keyof Events>(name: K, payload: Raw[K]): boolean {
    if (!this.has(name)) return true;
    const p = payload as Cancelable;
    p.cancelled = false;
    p.cancel = () => {
      p.cancelled = true;
    };
    this.emit(name, payload);
    return !p.cancelled;
  }

  clear(): void {
    this.handlers.clear();
  }
}
