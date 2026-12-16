/** Collects DOM listeners so they can all be removed on destroy. */
export class Listeners {
  private offs: Array<() => void> = [];

  on<E extends Event = Event>(
    target: EventTarget,
    type: string,
    handler: (event: E) => void,
    options?: AddEventListenerOptions,
  ): void {
    const fn = handler as EventListener;
    target.addEventListener(type, fn, options);
    this.offs.push(() => target.removeEventListener(type, fn, options));
  }

  add(off: () => void): void {
    this.offs.push(off);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.offs = [];
  }
}
