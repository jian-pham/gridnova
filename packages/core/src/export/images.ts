import { pictureType, type XlsxSheet } from './xlsx';

/**
 * Gets the bytes of a picture for an Excel export, from its address. Null (or a rejected
 * promise) leaves the cell with its text.
 */
export type ImageLoader = (
  src: string,
) => Promise<Uint8Array | ArrayBuffer | Blob | null | undefined>;

/** Fetches a picture with the page's credentials rules; null when the answer is not 2xx. */
export const fetchImage: ImageLoader = async (src) => {
  const res = await fetch(src);
  return res.ok ? res.arrayBuffer() : null;
};

async function bytesOf(data: Uint8Array | ArrayBuffer | Blob): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(await data.arrayBuffer());
}

/**
 * The sheet with the pictures of its `images` loaded: each address once, in parallel. A
 * picture that loads (PNG, JPEG or GIF) replaces its cell's text; one that does not, or is of
 * another type, is left out and the cell keeps its text. The sheet given is not changed.
 */
export async function loadImages(
  sheet: XlsxSheet,
  load: ImageLoader = fetchImage,
): Promise<XlsxSheet> {
  const wanted = (sheet.images ?? []).filter((img) => !img.data && img.src);
  if (!wanted.length) return sheet;
  const cache = new Map<string, Promise<Uint8Array | null>>();
  const get = (src: string) => {
    let p = cache.get(src);
    if (!p) {
      p = Promise.resolve()
        .then(() => load(src))
        .then((d) => (d ? bytesOf(d) : null))
        .then((b) => (b && pictureType(b) ? b : null))
        .catch(() => null);
      cache.set(src, p);
    }
    return p;
  };
  const rows = sheet.rows.map((r) => [...r]);
  const images = await Promise.all(
    (sheet.images ?? []).map(async (img) => {
      if (img.data || !img.src) return img;
      const data = await get(img.src);
      if (!data) return null;
      if (rows[img.row]) rows[img.row][img.col] = null;
      return { ...img, data };
    }),
  );
  return { ...sheet, rows, images: images.filter((i) => i !== null) };
}
