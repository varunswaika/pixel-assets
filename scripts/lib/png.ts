/**
 * PNG in and out, with no dependencies: node's zlib does the compression.
 * Images are RGBA, one 32-bit word per pixel, 0xAABBGGRR (little-endian
 * RGBA bytes, as ImageData and the website's Pix buffer hold them).
 * Writing gives 8-bit RGBA. Reading takes 8-bit greyscale, RGB, indexed,
 * grey-alpha or RGBA, not interlaced.
 */
import { crc32, deflateSync, inflateSync } from "node:zlib"

export interface Image {
  w: number
  h: number
  data: Uint32Array
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function chunk(type: string, body: Buffer) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(body.length)
  const all = Buffer.concat([Buffer.from(type, "ascii"), body])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(all) >>> 0)
  return Buffer.concat([len, all, crc])
}

export function encodePng({ w, h, data }: Image): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) raw.writeUInt32LE(data[y * w + x] >>> 0, y * (w * 4 + 1) + 1 + x * 4)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

export function decodePng(buf: Buffer): Image {
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG")
  let w = 0
  let h = 0
  let type = 0
  let plte: Buffer | undefined
  let trns: Buffer | undefined
  const idat: Buffer[] = []
  for (let at = 8; at < buf.length; ) {
    const len = buf.readUInt32BE(at)
    const t = buf.toString("ascii", at + 4, at + 8)
    const body = buf.subarray(at + 8, at + 8 + len)
    if (t === "IHDR") {
      w = body.readUInt32BE(0)
      h = body.readUInt32BE(4)
      if (body[8] !== 8) throw new Error(`bit depth ${body[8]}, want 8`)
      type = body[9]
      if (body[12] !== 0) throw new Error("interlaced")
    } else if (t === "PLTE") plte = body
    else if (t === "tRNS") trns = body
    else if (t === "IDAT") idat.push(body)
    at += 12 + len
  }
  const bpp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]
  if (!bpp) throw new Error(`colour type ${type}`)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * bpp
  const px = Buffer.alloc(stride * h)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[y * stride + i - bpp] : 0
      const b = y > 0 ? px[(y - 1) * stride + i] : 0
      const c = i >= bpp && y > 0 ? px[(y - 1) * stride + i - bpp] : 0
      let v = raw[src + i]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      px[y * stride + i] = v & 255
    }
  }
  const data = new Uint32Array(w * h)
  const word = (r: number, g: number, b: number, al: number) => ((al << 24) | (b << 16) | (g << 8) | r) >>> 0
  for (let i = 0; i < w * h; i++) {
    const o = i * bpp
    if (type === 6) data[i] = word(px[o], px[o + 1], px[o + 2], px[o + 3])
    else if (type === 2) data[i] = word(px[o], px[o + 1], px[o + 2], 255)
    else if (type === 0) data[i] = word(px[o], px[o], px[o], 255)
    else if (type === 4) data[i] = word(px[o], px[o], px[o], px[o + 1])
    else {
      const k = px[o]
      if (!plte || k * 3 + 2 >= plte.length) throw new Error("index outside the palette")
      data[i] = word(plte[k * 3], plte[k * 3 + 1], plte[k * 3 + 2], trns && k < trns.length ? trns[k] : 255)
    }
  }
  return { w, h, data }
}

/** "#rrggbb" to an opaque pixel word. */
export function word(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16)) >>> 0
}

/** A pixel word to "#rrggbb" (alpha dropped). */
export function hex(w: number) {
  const r = w & 255
  const g = (w >>> 8) & 255
  const b = (w >>> 16) & 255
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`
}

export const alpha = (w: number) => w >>> 24
