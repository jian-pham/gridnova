import type { MountedContent } from '../types';

/** One piece of mounted content: where it lives, what it is, and how to take it down. */
export interface Mounted {
  host?: HTMLElement;
  content?: MountedContent;
  cleanup?: () => void;
}

/** `{ mount }` content met while a cell is drawn to update another: not mounted yet. */
export interface PendingMount {
  host: HTMLElement;
  content: MountedContent;
}

/**
 * Content that a renderer mounted itself (framework components, widgets), keyed by the
 * cell or header cell that holds it. Its cleanup runs when that element is thrown away,
 * e.g. when the row scrolls out of view.
 */
export class Mounts {
  private entries = new Map<HTMLElement, Mounted[]>();
  /**
   * While set, `{ mount }` content is collected here instead of mounted: a cell drawn to
   * update one on the page hands its content to the content already there (`update`).
   */
  pending: PendingMount[] | null = null;

  add(owner: HTMLElement, cleanup: () => void): void {
    this.track(owner, { cleanup });
  }

  /** Records mounted content of an element (with or without a cleanup). */
  track(owner: HTMLElement, entry: Mounted): void {
    const list = this.entries.get(owner);
    if (list) list.push(entry);
    else this.entries.set(owner, [entry]);
  }

  /** True when content was mounted into this element. */
  has(owner: HTMLElement): boolean {
    return this.entries.has(owner);
  }

  /** What is mounted into this element, in mount order. */
  of(owner: HTMLElement): Mounted[] {
    return this.entries.get(owner) ?? [];
  }

  /** Replaces the record of what is mounted into this element (no cleanups run). */
  set(owner: HTMLElement, list: Mounted[]): void {
    if (list.length) this.entries.set(owner, list);
    else this.entries.delete(owner);
  }

  /** Runs the cleanups of one element. */
  dispose(owner: HTMLElement): void {
    const list = this.entries.get(owner);
    if (!list) return;
    this.entries.delete(owner);
    for (const m of list) m.cleanup?.();
  }

  /** Runs the cleanups of every element inside `root`. */
  disposeWithin(root: HTMLElement): void {
    if (!this.entries.size) return;
    for (const owner of [...this.entries.keys()]) if (root.contains(owner)) this.dispose(owner);
  }

  disposeAll(): void {
    for (const owner of [...this.entries.keys()]) this.dispose(owner);
  }

  get size(): number {
    return this.entries.size;
  }
}
