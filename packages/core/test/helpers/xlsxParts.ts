/** The parts of a stored (uncompressed) zip, as text, by name. */
export function zipParts(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const out = new Map<string, string>();
  let p = 0;
  while (view.getUint32(p, true) === 0x04034b50) {
    const size = view.getUint32(p + 18, true);
    const nameLen = view.getUint16(p + 26, true);
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nameLen));
    const start = p + 30 + nameLen;
    out.set(name, dec.decode(bytes.subarray(start, start + size)));
    p = start + size;
  }
  return out;
}

const unescape = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** The formula of each cell of a sheet part that has one, by address. */
export function cellFormulas(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f[^>]*>([^<]*)<\/f>/g))
    out[m[1]] = unescape(m[2]);
  return out;
}

/** The defined names of a workbook part: `name` or `name@sheetIndex` → formula. */
export function definedNames(workbookXml: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of workbookXml.matchAll(
    /<definedName name="([^"]+)"(?: localSheetId="(\d+)")?>([^<]*)<\/definedName>/g,
  ))
    out[m[2] === undefined ? m[1] : `${m[1]}@${m[2]}`] = unescape(m[3]);
  return out;
}

/**
 * Checks that every relationship of a package points to a part that is there, and that every
 * part other than relationships has a content type (by override or extension).
 */
export function packageProblems(parts: Map<string, string>): string[] {
  const problems: string[] = [];
  const types = parts.get('[Content_Types].xml') ?? '';
  const overrides = new Set([...types.matchAll(/PartName="\/([^"]+)"/g)].map((m) => m[1]));
  const defaults = new Set([...types.matchAll(/Default Extension="([^"]+)"/g)].map((m) => m[1]));
  for (const name of parts.keys()) {
    if (name === '[Content_Types].xml') continue;
    const ext = name.slice(name.lastIndexOf('.') + 1);
    if (!overrides.has(name) && !defaults.has(ext)) problems.push(`no content type: ${name}`);
  }
  for (const o of overrides) if (!parts.has(o)) problems.push(`override of a missing part: ${o}`);
  // every XML part well-formed, with its namespace prefixes declared
  for (const [name, xml] of parts) {
    if (!/\.(xml|rels)$/.test(name)) continue;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) problems.push(`not well-formed: ${name}`);
  }
  for (const [name, xml] of parts) {
    if (!name.endsWith('.rels')) continue;
    // _rels/x.xml.rels is about x.xml; targets are relative to x's folder
    const owner = name === '_rels/.rels' ? '' : name.replace(/_rels\/([^/]+)\.rels$/, '$1');
    const base = owner.includes('/') ? owner.slice(0, owner.lastIndexOf('/') + 1) : '';
    for (const m of xml.matchAll(/Target="([^"]+)"/g)) {
      const parts2 = (base + m[1]).split('/');
      const path: string[] = [];
      for (const p of parts2) {
        if (p === '..') path.pop();
        else if (p && p !== '.') path.push(p);
      }
      const target = path.join('/');
      if (!parts.has(target)) problems.push(`${name}: missing target ${target}`);
    }
  }
  return problems;
}
