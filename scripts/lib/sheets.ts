/**
 * Everything made from the 1x sprites: each set's sheet, the 4x previews,
 * the GIFs and the hero image. build() returns the files as bytes, so
 * `make sheets` writes them and `make check` can see they are up to date.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { encodeGif } from "./gif.ts"
import { decodePng, encodePng, hex, word, type Image } from "./png.ts"

export const ROOT = new URL("../..", import.meta.url).pathname
/** The page colour behind previews, as on the website. */
export const CREAM = "#fffbf0"

export interface Entry {
  set: string
  name: string
  file: string
  size: [number, number]
  frames: number
  fps?: number
  palette: number[]
  source: string
  note?: string
}

export const readIndex = (): { sources: Record<string, unknown>; sprites: Entry[] } =>
  JSON.parse(readFileSync(join(ROOT, "sprites.json"), "utf8"))
export const readPalette = (): { hex: string; name: string }[] =>
  JSON.parse(readFileSync(join(ROOT, "palette/palette.json"), "utf8"))

const blank = (w: number, h: number, fill = 0): Image => ({ w, h, data: new Uint32Array(w * h).fill(fill) })

/** Frame i of a strip. */
export function frame(strip: Image, e: Entry, i: number): Image {
  const [w, h] = e.size
  const f = blank(w, h)
  for (let y = 0; y < h; y++) f.data.set(strip.data.subarray(y * strip.w + i * w, y * strip.w + i * w + w), y * w)
  return f
}

/** Draws `src` onto `dst` at (x, y); see-through pixels leave `dst` as it is. */
function put(dst: Image, src: Image, x0: number, y0: number) {
  for (let y = 0; y < src.h; y++)
    for (let x = 0; x < src.w; x++) {
      const c = src.data[y * src.w + x]
      if (c >>> 24) dst.data[(y0 + y) * dst.w + x0 + x] = c
    }
}

/** Nearest-neighbour scale up, over a solid colour. */
function scale(src: Image, k: number, under: number): Image {
  const out = blank(src.w * k, src.h * k, under)
  for (let y = 0; y < out.h; y++)
    for (let x = 0; x < out.w; x++) {
      const c = src.data[((y / k) | 0) * src.w + ((x / k) | 0)]
      if (c >>> 24) out.data[y * out.w + x] = c
    }
  return out
}

/** Rows of images, left to right, wrapping at `width`, each row sitting on one baseline. */
function shelf(items: Image[], width: number, gap: number) {
  const at: { x: number; y: number }[] = []
  let x = gap
  let y = gap
  let row: number[] = []
  let w = 0
  const close = () => {
    const h = Math.max(...row.map((i) => items[i].h))
    for (const i of row) at[i].y = y + h - items[i].h
    y += h + gap
    row = []
  }
  items.forEach((img, i) => {
    if (row.length && x + img.w + gap > width) {
      close()
      x = gap
    }
    at[i] = { x, y: 0 }
    row.push(i)
    x += img.w + gap
    w = Math.max(w, x)
  })
  if (row.length) close()
  const sheet = blank(w, y)
  items.forEach((img, i) => put(sheet, img, at[i].x, at[i].y))
  return { sheet, at }
}

/** About as wide as tall, never narrower than the widest sprite. */
function sheetWidth(items: Image[], gap: number) {
  const area = items.reduce((a, i) => a + (i.w + gap) * (i.h + gap), 0)
  return Math.max(...items.map((i) => i.w + 2 * gap), Math.ceil(Math.sqrt(area * 1.6)))
}

/** Big scenes preview at 2x so their GIFs stay small; the rest at 4x. */
export const gifScale = (e: Entry) => (e.size[0] > 64 ? 2 : 4)

export function build(): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  const { sprites } = readIndex()
  const palette = readPalette()
  const cream = word(CREAM)
  const img = new Map(sprites.map((e) => [e, decodePng(readFileSync(join(ROOT, e.file)))]))
  const first = (e: Entry) => frame(img.get(e)!, e, 0)

  for (const set of [...new Set(sprites.map((e) => e.set))]) {
    const es = sprites.filter((e) => e.set === set)
    const items = es.map(first)
    const gap = 2
    const { sheet, at } = shelf(items, sheetWidth(items, gap), gap)
    files.set(`sprites/${set}/sheet.png`, encodePng(sheet))
    const map = Object.fromEntries(es.map((e, i) => [e.name, [at[i].x, at[i].y, e.size[0], e.size[1]]]))
    files.set(`sprites/${set}/sheet.json`, Buffer.from(`${JSON.stringify({ frame: "x, y, w, h of frame 0", sprites: map }, null, 1)}\n`))
    files.set(`previews/${set}.png`, encodePng(scale(sheet, 4, cream)))
  }

  // Animations as GIFs on cream. Index 0 is the cream, then the palette.
  const colours = [CREAM, ...palette.map((p) => p.hex)]
  const index = new Map(palette.map((p, i) => [word(p.hex), i + 1]))
  for (const e of sprites.filter((s) => s.frames > 1)) {
    const k = gifScale(e)
    const frames = Array.from({ length: e.frames }, (_, i) => {
      const f = scale(frame(img.get(e)!, e, i), k, 0)
      return Uint8Array.from(f.data, (c) => (c >>> 24 ? index.get(c)! : 0))
    })
    const delay = Math.round(100 / e.fps!)
    files.set(`previews/${e.set}/${e.name}.gif`, encodeGif(e.size[0] * k, e.size[1] * k, colours, frames, [delay]))
  }

  // The hero for the README: a few of each kind, on one strip of grass.
  const pick = (names: string[]) =>
    names.map((n) => {
      const [set, name] = n.split("/")
      const e = sprites.find((s) => s.set === set && s.name === name)
      if (!e) throw new Error(`hero: no sprite ${n}`)
      return first(e)
    })
  const rows = [
    pick([
      "valley/cottage-1",
      "sunflowers/large",
      "nature/tree",
      "sunflowers/medium",
      "desk/cat-idle",
      "desk/dev-idle",
      "desk/robot-idle",
      "sunflowers/small",
      "valley/mill-1",
      "sunflowers/large",
    ]),
    pick([
      "cast/mint-idle",
      "cast/peach-idle",
      "cast/sky-idle",
      "chess/light-king",
      "chess/light-queen",
      "chess/light-knight",
      "chess/dark-knight",
      "chess/dark-queen",
      "chess/dark-king",
      "nature/bee",
      "nature/butterfly-pink",
      "nature/butterfly-blue",
      "ui/sunflower",
      "ui/book",
      "ui/code",
      "ui/star",
      "ui/cart",
    ]),
  ]
  const gap = 6
  const strips = rows.map((r) => shelf(r, Infinity, gap).sheet)
  const w = Math.max(...strips.map((s) => s.w))
  const hero = blank(w, strips.reduce((a, s) => a + s.h, 0))
  let y = 0
  for (const s of strips) {
    put(hero, s, ((w - s.w) / 2) | 0, y)
    y += s.h
  }
  files.set("previews/hero.png", encodePng(scale(hero, 4, cream)))
  return files
}

export { hex }
