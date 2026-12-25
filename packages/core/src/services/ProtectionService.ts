import type { CellRange, ProtectionHash, RowNode, SheetProtection } from '../types';
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import { sha512, sha512Spin } from '../utils/sha512';

/** The `allow…` flags of `SheetProtection`. */
export type ProtectionFlag = Exclude<keyof SheetProtection, 'password' | 'hash'>;

/** What a refused user action was, for `protectionBlocked`. */
export type ProtectedAction = 'edit' | 'paste' | 'fill' | 'cut' | 'clear' | 'replace';

const FLAGS: ProtectionFlag[] = [
  'allowFormatCells',
  'allowFormatColumns',
  'allowFormatRows',
  'allowInsertColumns',
  'allowInsertRows',
  'allowDeleteColumns',
  'allowDeleteRows',
  'allowSort',
  'allowFilter',
  'allowNotes',
];

/** Rounds of SHA-512 over a new password, as Excel writes them. */
const SPIN_COUNT = 100_000;

/**
 * Sheet protection (`protection`, `protectSheet`): while on, cells whose format is not
 * `locked: false` refuse the user's edits, and what else the user may do follows the
 * `allow…` flags. Code is never stopped. A password is kept only as its hash.
 */
export class ProtectionService<T> {
  /** True while the sheet is protected. */
  active = false;
  private flags: Partial<Record<ProtectionFlag, boolean>> = {};
  private hash: ProtectionHash | undefined;

  constructor(private readonly g: GridCore<T>) {
    this.read(g.opts.protection, false);
  }

  /** Takes the `protection` option (also from `setOptions`). */
  read(option: boolean | SheetProtection | undefined, emit = true): void {
    if (option === undefined || option === false) this.set(false, {}, undefined, emit);
    else this.set(true, option === true ? {} : option, hashOf(option === true ? {} : option), emit);
  }

  /**
   * `protectSheet`: protects the sheet with these flags (and password). `fresh`: start a
   * new undo list (not for an import, whose rows stay undoable).
   */
  protect(p: SheetProtection = {}, fresh = true): void {
    this.set(true, p, hashOf(p), true, fresh);
  }

  /**
   * `unprotectSheet`: false when a password is set and `password` is not it. An Excel hash
   * of an algorithm other than SHA-512 or the legacy one cannot be checked: it refuses.
   */
  unprotect(password?: string): boolean {
    if (!this.active) return true;
    if (this.hash && !matches(this.hash, password ?? '')) return false;
    this.set(false, {}, undefined, true);
    return true;
  }

  private set(
    on: boolean,
    p: SheetProtection,
    hash: ProtectionHash | undefined,
    emit: boolean,
    fresh = true,
  ): void {
    const { g } = this;
    const was = this.active;
    this.active = on;
    this.flags = {};
    if (on) for (const f of FLAGS) if (p[f]) this.flags[f] = true;
    this.hash = on ? hash : undefined;
    // keep the option in step, without the password text
    g.opts.protection = on ? this.get()! : g.opts.protection === undefined ? undefined : false;
    if (!g.started) return;
    if (on && !was && fresh) {
      // an open editor writes first; undo would then write locked cells back, so the undo
      // list starts again, as Excel's does
      g.editing.commitQuietly();
      g.history.clear();
      g.edits.emitHistory();
    }
    g.renderer.refresh();
    if (emit && on !== was) g.events.emit('protectionChanged', { protected: on });
  }

  /** The protection as `getSheetProtection` gives it: flags and hash, never a password. */
  get(): SheetProtection | null {
    if (!this.active) return null;
    const out: SheetProtection = { ...this.flags };
    if (this.hash) out.hash = { ...this.hash };
    return out;
  }

  /** True when the user may do what the flag stands for (always when not protected). */
  allows(flag: ProtectionFlag): boolean {
    return !this.active || !!this.flags[flag];
  }

  /** True when the cell is locked (its format is not `locked: false`). */
  isLocked(node: RowNode<T>, colId: string): boolean {
    return this.g.formats.store.get(node.id, colId)?.locked !== false;
  }

  /** True when protection, and nothing else, keeps the user from changing the cell. */
  blocks(node: RowNode<T>, col: Column<T>, rowIndex: number): boolean {
    return (
      this.active && this.isLocked(node, col.colId) && this.g.isEditable(node, col, rowIndex, true)
    );
  }

  /**
   * The first cell of a range of display positions that protection keeps from the user, or
   * null.
   */
  firstBlocked(range: CellRange): { node: RowNode<T>; col: Column<T> } | null {
    const { g } = this;
    if (!this.active) return null;
    const r1 = Math.min(range.endRow, g.display.rows.length - 1);
    for (let r = Math.max(0, range.startRow); r <= r1; r++) {
      const node = g.display.rows[r];
      for (let c = range.startCol; c <= range.endCol; c++) {
        const col = g.columns.displayed[c];
        if (node && col && this.blocks(node, col, r)) return { node, col };
      }
    }
    return null;
  }

  /** Refuses `action` when protection keeps the user from the cell. True when refused. */
  check(rowIndex: number, colIndex: number, action: ProtectedAction): boolean {
    const node = this.g.display.rows[rowIndex];
    const col = this.g.columns.displayed[colIndex];
    if (!node || !col || !this.active || !this.blocks(node, col, rowIndex)) return false;
    this.refuse(action, node, col);
    return true;
  }

  /**
   * Tells the user (the live region, and a shake) and the app (`protectionBlocked`) that a
   * change to a locked cell was refused.
   */
  refuse(action: ProtectedAction, node: RowNode<T>, col: Column<T>): void {
    const { g } = this;
    g.announcer.announce(g.text('protectedCell'));
    g.frame.refused();
    g.events.emit('protectionBlocked', { action, rowId: node.id, colId: col.colId });
  }
}

/** The hash a protection carries: of its password, else the one it was given. */
function hashOf(p: SheetProtection): ProtectionHash | undefined {
  if (typeof p.password === 'string' && p.password) return hashPassword(p.password);
  return p.hash ? { ...p.hash } : undefined;
}

/** A new SHA-512 hash of a password, salted and spun as Excel does. */
export function hashPassword(password: string, salt = randomSalt()): ProtectionHash {
  return {
    algorithm: 'SHA-512',
    value: toBase64(officeHash(password, salt, SPIN_COUNT)),
    salt: toBase64(salt),
    spinCount: SPIN_COUNT,
  };
}

/** True when `password` gives `hash`. */
export function matches(hash: ProtectionHash, password: string): boolean {
  const algorithm = hash.algorithm.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (algorithm === 'LEGACY')
    return legacyHash(password) === hash.value.toUpperCase().padStart(4, '0');
  if (algorithm !== 'SHA512') return false;
  const salt = fromBase64(hash.salt ?? '');
  return toBase64(officeHash(password, salt, hash.spinCount ?? 0)) === hash.value;
}

/** H(salt + password as UTF-16LE), then `spin` rounds of H(hash + round), as Office does. */
function officeHash(password: string, salt: Uint8Array, spin: number): Uint8Array {
  const bytes = new Uint8Array(salt.length + password.length * 2);
  bytes.set(salt);
  for (let i = 0; i < password.length; i++) {
    const c = password.charCodeAt(i);
    bytes[salt.length + i * 2] = c & 0xff;
    bytes[salt.length + i * 2 + 1] = c >> 8;
  }
  return sha512Spin(sha512(bytes), spin);
}

/** Excel's old 16-bit password hash (`password` in a file), as four hex digits. */
export function legacyHash(password: string): string {
  let hash = 0;
  for (let i = password.length - 1; i >= 0; i--) {
    hash = ((hash >> 14) & 1) | ((hash << 1) & 0x7fff);
    hash ^= password.charCodeAt(i);
  }
  hash = ((hash >> 14) & 1) | ((hash << 1) & 0x7fff);
  hash ^= password.length;
  hash ^= 0xce4b;
  return hash.toString(16).toUpperCase().padStart(4, '0');
}

function randomSalt(): Uint8Array {
  const salt = new Uint8Array(16);
  const crypto = (globalThis as { crypto?: { getRandomValues?(a: Uint8Array): Uint8Array } })
    .crypto;
  if (crypto?.getRandomValues) crypto.getRandomValues(salt);
  else for (let i = 0; i < salt.length; i++) salt[i] = Math.floor(Math.random() * 256);
  return salt;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  try {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return new Uint8Array(0);
  }
}
