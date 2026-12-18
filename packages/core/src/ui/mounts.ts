/**
 * Content that a renderer mounted itself (framework components, widgets), keyed by the
 * cell or header cell that holds it. Its cleanup runs when that element is thrown away,
 * e.g. when the row scrolls out of view.
 */
export class Mounts {
  private cleanups = new Map<HTMLElement, Array<() => void>>();

  add(owner: HTMLElement, cleanup: () => void): void {
    const list = this.cleanups.get(owner);
    if (list) list.push(cleanup);
    else this.cleanups.set(owner, [cleanup]);
  }

  /** True when content was mounted into this element. */
  has(owner: HTMLElement): boolean {
    return this.cleanups.has(owner);
  }

  /** Runs the cleanups of one element. */
  dispose(owner: HTMLElement): void {
    const list = this.cleanups.get(owner);
    if (!list) return;
    this.cleanups.delete(owner);
    for (const fn of list) fn();
  }

  /** Runs the cleanups of every element inside `root`. */
  disposeWithin(root: HTMLElement): void {
    if (!this.cleanups.size) return;
    for (const owner of [...this.cleanups.keys()]) if (root.contains(owner)) this.dispose(owner);
  }

  disposeAll(): void {
    for (const owner of [...this.cleanups.keys()]) this.dispose(owner);
  }

  get size(): number {
    return this.cleanups.size;
  }
}
