/**
 * Metrics of the standard Helvetica and Helvetica-Bold fonts (from Adobe's AFM files) for the
 * WinAnsiEncoding codes 32..255, in 1/1000 em. Every PDF viewer has these fonts, so a PDF
 * without embedded fonts needs only the widths to lay text out.
 */

/** Expands "556*3 278" into [556, 556, 556, 278]. */
function widths(spec: string): number[] {
  const out: number[] = [];
  for (const part of spec.trim().split(/\s+/)) {
    const [w, n] = part.split('*');
    for (let i = 0; i < Number(n ?? 1); i++) out.push(Number(w));
  }
  return out;
}

// codes 32..255; 0 marks the codes WinAnsi leaves undefined (never produced by toWinAnsi)
const REGULAR = widths(`
278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278
556*10 278 278 584 584 584 556
1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778
667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556
333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556
556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 0
556 0 222 556 333 1000 556 556 333 1000 667 333 1000 0 611 0
0 222 222 333 333 350 556 1000 333 1000 500 333 944 0 500 667
278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333
400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611
667*6 1000 722 667*4 278*4
722 722 778*5 584 778 722*4 667 667 611
556*6 889 500 556*4 278*4
556*7 584 611 556*4 500 556 500`);

const BOLD = widths(`
278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278
556*10 333 333 584 584 584 611
975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778
667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556
333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611
611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 0
556 0 278 556 500 1000 556 556 333 1000 667 333 1000 0 611 0
0 278 278 500 500 350 556 1000 333 1000 556 333 944 0 500 667
278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333
400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611
722*6 1000 722 667*4 278*4
722 722 778*5 584 778 722*4 667 667 611
556*6 889 556 556*4 278*4
611*7 584 611*5 556 611 556`);

/** Width of WinAnsi `code` (32..255) in 1/1000 em. */
export function helveticaWidth(code: number, bold: boolean): number {
  return (bold ? BOLD : REGULAR)[code - 32] ?? 0;
}

// WinAnsi 128..159 are not Latin-1: they hold these Unicode characters
const SPECIALS: Record<number, number> = {
  0x20ac: 128,
  0x201a: 130,
  0x0192: 131,
  0x201e: 132,
  0x2026: 133,
  0x2020: 134,
  0x2021: 135,
  0x02c6: 136,
  0x2030: 137,
  0x0160: 138,
  0x2039: 139,
  0x0152: 140,
  0x017d: 142,
  0x2018: 145,
  0x2019: 146,
  0x201c: 147,
  0x201d: 148,
  0x2022: 149,
  0x2013: 150,
  0x2014: 151,
  0x02dc: 152,
  0x2122: 153,
  0x0161: 154,
  0x203a: 155,
  0x0153: 156,
  0x017e: 158,
  0x0178: 159,
};

/** WinAnsi code of a Unicode code point, or undefined when the encoding has no such character. */
export function toWinAnsi(cp: number): number | undefined {
  if ((cp >= 32 && cp <= 126) || (cp >= 160 && cp <= 255)) return cp;
  return SPECIALS[cp];
}
