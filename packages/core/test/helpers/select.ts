/** Drives the grid's own drop-down (`.gn-select`) the way a user does: open it, click a line. */
export function choose(control: Element, value: string): void {
  // open it, unless it is open already
  if (!document.getElementById(control.getAttribute('aria-controls') ?? ''))
    control.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  const list = document.getElementById(control.getAttribute('aria-controls') ?? '');
  const line = [...(list?.querySelectorAll<HTMLElement>('.gn-list-option') ?? [])].find(
    (o) => o.dataset.value === value,
  );
  if (!line) throw new Error(`no choice "${value}" in the drop-down`);
  line.click();
}

/** The key a drop-down holds. */
export const valueOf = (control: Element): string => (control as HTMLElement).dataset.value ?? '';

/** The label a drop-down shows. */
export const labelOf = (control: Element): string =>
  control.querySelector('.gn-select-text')?.textContent ?? '';

/** The labels of a drop-down's choices (opens its list). */
export function itemsOf(control: Element): string[] {
  const id = control.getAttribute('aria-controls') ?? '';
  if (!document.getElementById(id))
    control.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  const list = document.getElementById(id);
  return [...(list?.querySelectorAll('.gn-list-option') ?? [])].map((o) =>
    (o.textContent ?? '').replace(/\u00a0/g, ''),
  );
}

/** The keys of a drop-down's choices (opens its list). */
export function keysOf(control: Element): string[] {
  itemsOf(control);
  const list = document.getElementById(control.getAttribute('aria-controls') ?? '');
  return [...(list?.querySelectorAll<HTMLElement>('.gn-list-option') ?? [])].map(
    (o) => o.dataset.value ?? '',
  );
}
