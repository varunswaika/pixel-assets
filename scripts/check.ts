/**
 * Checks the committed art without the sources. Usage: make check
 *   - every sprite PNG uses palette colours only, fully opaque or fully clear;
 *   - its size and frame count match sprites.json, and so do its colours;
 *   - the palette files agree with palette.json, and none is purple;
 *   - sheets and previews are what `make build` would make;
 *   - nothing else sits in sprites/ or previews/;
 *   - the gallery page (index.html) styles with shared tokens only and opens on a set.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { noPurple } from "./lib/palette.ts"
import { decodePng, hex } from "./lib/png.ts"
import { build, readIndex, readPalette, ROOT } from "./lib/sheets.ts"

const errors: string[] = []
const fail = (s: string) => errors.push(s)

const palette = readPalette()
const at = new Map(palette.map((p, i) => [p.hex, i]))
if (at.size !== palette.length) fail("palette.json: a colour is listed twice")
if (new Set(palette.map((p) => p.name)).size !== palette.length) fail("palette.json: a name is used twice")
for (const p of palette) {
  if (!/^#[0-9a-f]{6}$/.test(p.hex)) fail(`palette.json: bad colour ${p.hex}`)
  if (!noPurple(p.hex)) fail(`palette.json: ${p.hex} (${p.name}) is purple`)
}
const text = (f: string) => readFileSync(join(ROOT, "palette", f), "utf8")
if (text("palette.hex") !== palette.map((p) => p.hex.slice(1)).join("\n") + "\n") fail("palette.hex differs from palette.json")
for (const p of palette) {
  if (!text("palette.css").includes(`--pal-${p.name}: ${p.hex};`)) fail(`palette.css: no ${p.name}`)
  if (!text("palette.gpl").includes(`\t${p.name}\n`)) fail(`palette.gpl: no ${p.name}`)
}
if (readFileSync(join(ROOT, "palette/palette.ase")).readUInt32BE(8) !== palette.length) fail("palette.ase: wrong count")

const { sprites } = readIndex()
const expected = new Set<string>()
for (const e of sprites) {
  const where = `${e.set}/${e.name}`
  if (e.file !== `sprites/${e.set}/${e.name}.png`) fail(`${where}: file should be sprites/${e.set}/${e.name}.png`)
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.name) || !/^[a-z]+$/.test(e.set)) fail(`${where}: names are lower-case-with-dashes`)
  if (e.frames > 1 && !(e.fps! > 0)) fail(`${where}: an animation needs fps`)
  if (!/^[a-z-]+@[0-9a-f]{7}$/.test(e.source)) fail(`${where}: source should be project@commit, no paths`)
  expected.add(e.file)
  let img
  try {
    img = decodePng(readFileSync(join(ROOT, e.file)))
  } catch (err) {
    fail(`${where}: ${(err as Error).message}`)
    continue
  }
  if (img.w !== e.size[0] * e.frames || img.h !== e.size[1])
    fail(`${where}: ${img.w}x${img.h}, index says ${e.size[0]}x${e.size[1]} by ${e.frames} frames`)
  const used = new Set<number>()
  for (const c of img.data) {
    const a = c >>> 24
    if (a === 0) continue
    if (a !== 255) {
      fail(`${where}: a part-clear pixel`)
      break
    }
    const i = at.get(hex(c))
    if (i === undefined) {
      fail(`${where}: ${hex(c)} is not in the palette`)
      break
    }
    used.add(i)
  }
  const listed = [...e.palette].sort((a, b) => a - b).join()
  if ([...used].sort((a, b) => a - b).join() !== listed) fail(`${where}: palette indices in sprites.json are wrong`)
}

// Sheets and previews, rebuilt in memory and compared. PNGs are compared by
// their pixels, since zlib versions compress the same pixels differently.
const samePng = (a: Buffer, b: Buffer) => {
  const x = decodePng(a)
  const y = decodePng(b)
  return x.w === y.w && x.h === y.h && x.data.every((v, i) => v === y.data[i])
}
const built = build()
for (const [path, bytes] of built) {
  expected.add(path)
  let have: Buffer | undefined
  try {
    have = readFileSync(join(ROOT, path))
  } catch {}
  const ok = have && (path.endsWith(".png") ? samePng(have, bytes) : have.equals(bytes))
  if (!ok) fail(`${path} is out of date: run make build`)
}

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]))
for (const dir of ["sprites", "previews"])
  for (const f of walk(join(ROOT, dir))) if (!expected.has(relative(ROOT, f))) fail(`stray file: ${relative(ROOT, f)}`)

// The gallery page: its own styles use the shared tokens only, and it opens on a set of real sprites.
const page = readFileSync(join(ROOT, "index.html"), "utf8")
const style = page.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ""
for (const raw of style.match(/#[0-9a-f]{3,8}\b|\b\d*\.?\d+(px|rem|em)\b|font-family:\s*[^v\s]/gi) ?? [])
  fail(`index.html: "${raw}" in its styles; use a shared token`)
if (!page.includes('role="tablist"') || !/show\(byHash\(\) \?\? tabs\[0\]\)/.test(page))
  fail("index.html: should open with the first set's tab showing")

if (errors.length) {
  console.error(errors.join("\n"))
  process.exit(1)
}
console.log(`ok: ${sprites.length} sprites, ${palette.length} colours, ${built.size} built files`)
