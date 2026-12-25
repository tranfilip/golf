/**
 * Reads heights from a GeoTIFF with one band of 32 bit floats: plain or deflated, in strips or in tiles, with or without a
 * predictor. That is all that the elevation models need. Only the parts that are asked for get loaded.
 */
import { inflateSync } from "node:zlib";

/** Bytes of the file from a place on. */
export type Read = (from: number, bytes: number) => Promise<Uint8Array>;

export type Tiff = {
  w: number;
  h: number;
  /** Longitude and latitude of the outer corner in the north west and the size of a pixel. */
  west: number; north: number; dx: number; dy: number;
  nodata: number;
  at(px: number, py: number): Promise<number>;
};

/** How much of the file is loaded at once to find out what is in it. */
const HEAD = 1 << 16;
const SIZES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8 };

export async function openTiff(read: Read): Promise<Tiff> {
  const first = await read(0, HEAD);
  const head = new DataView(first.buffer, first.byteOffset, first.byteLength);
  if (head.getUint16(0, false) !== 0x4949 || head.getUint16(2, true) !== 42) throw new Error("not a little endian TIFF");
  const bytes = async (from: number, n: number): Promise<DataView> => {
    if (from + n <= first.byteLength) return new DataView(first.buffer, first.byteOffset + from, n);
    const more = await read(from, n);
    return new DataView(more.buffer, more.byteOffset, more.byteLength);
  };
  const dir = head.getUint32(4, true);
  const count = (await bytes(dir, 2)).getUint16(0, true);
  const entries = await bytes(dir + 2, count * 12);
  const tags = new Map<number, number[] | string>();
  for (let i = 0; i < count; i++) {
    const [tag, type, n] = [entries.getUint16(i * 12, true), entries.getUint16(i * 12 + 2, true), entries.getUint32(i * 12 + 4, true)];
    const size = SIZES[type];
    if (!size) continue;
    const data = size * n <= 4 ? new DataView(entries.buffer, entries.byteOffset + i * 12 + 8, size * n) : await bytes(entries.getUint32(i * 12 + 8, true), size * n);
    if (type === 2) tags.set(tag, new TextDecoder().decode(new Uint8Array(data.buffer, data.byteOffset, n)).replace(/\0.*$/s, ""));
    else
      tags.set(tag, Array.from({ length: n }, (_, k) => {
        const at = k * size;
        return type === 3 ? data.getUint16(at, true) : type === 4 ? data.getUint32(at, true) : type === 11 ? data.getFloat32(at, true) : type === 12 ? data.getFloat64(at, true) : type === 5 ? data.getUint32(at, true) / data.getUint32(at + 4, true) : data.getUint8(at);
      }));
  }
  const num = (tag: number, or?: number): number => {
    const v = tags.get(tag);
    if (Array.isArray(v)) return v[0];
    if (or === undefined) throw new Error(`TIFF without tag ${tag}`);
    return or;
  };
  const list = (tag: number) => tags.get(tag) as number[] | undefined;
  const [w, h, packed, predictor] = [num(256), num(257), num(259, 1), num(317, 1)];
  if (num(258) !== 32 || num(339, 1) !== 3 || num(277, 1) !== 1) throw new Error("not one band of 32 bit floats");
  if (![1, 8, 32946].includes(packed) || ![1, 2, 3].includes(predictor)) throw new Error(`compression ${packed} with predictor ${predictor} is not supported`);
  const tiled = tags.has(322);
  const [bw, bh] = tiled ? [num(322), num(323)] : [w, Math.min(h, num(278, h))];
  const [offsets, lengths] = tiled ? [list(324)!, list(325)!] : [list(273)!, list(279)!];
  const [across, scale, tie] = [Math.ceil(w / bw), list(33550)!, list(33922)!];

  const blocks = new Map<number, Promise<Float32Array>>();
  const load = async (i: number): Promise<Float32Array> => {
    const raw = await read(offsets[i], lengths[i]);
    const data = Uint8Array.from(packed === 1 ? raw : inflateSync(raw));
    const rows = data.length / (bw * 4);
    if (predictor === 3) {
      // The bytes of a row are sorted by their weight, each is the difference from the one before.
      const row = new Uint8Array(bw * 4);
      for (let y = 0; y < rows; y++) {
        const at = y * bw * 4;
        for (let k = 1; k < bw * 4; k++) data[at + k] = (data[at + k] + data[at + k - 1]) & 255;
        for (let x = 0; x < bw; x++) for (let b = 0; b < 4; b++) row[x * 4 + 3 - b] = data[at + b * bw + x];
        data.set(row, at);
      }
    } else if (predictor === 2) {
      const whole = new Uint32Array(data.buffer);
      for (let y = 0; y < rows; y++) for (let x = 1; x < bw; x++) whole[y * bw + x] += whole[y * bw + x - 1];
    }
    return new Float32Array(data.buffer);
  };
  return {
    w, h, dx: scale[0], dy: scale[1], west: tie[3] - tie[0] * scale[0], north: tie[4] + tie[1] * scale[1],
    nodata: Number.parseFloat((tags.get(42113) as string) ?? "NaN"),
    async at(px, py) {
      const i = Math.floor(py / bh) * across + Math.floor(px / bw);
      let block = blocks.get(i);
      if (!block) blocks.set(i, (block = load(i)));
      return (await block)[(py % bh) * bw + (px % bw)];
    },
  };
}
