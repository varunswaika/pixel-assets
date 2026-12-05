/**
 * Renders the art from its sources to sprites/<set>/<name>.png at 1x, and
 * writes sprites.json and the palette files. The art is not kept as code
 * here: each source stays where it is drawn, and this script reads one
 * pinned commit of it with `git archive`, never a working tree.
 *
 *   website   TypeScript pixel buffers and letter grids, and the banner
 *             script (sunflowers, trees, clouds, scenes)
 *   chess     web/pieces/*.svg (drawn by scripts/pixel-art.mjs)
 *   dotfiles  immich/custom.css (the loading sunflower)
 *   varun-ui  decks/theme/park.js (the parking cart)
 *
 * Usage: node scripts/export.ts   (make export)
 * Each source is a git checkout and a ref, from the environment:
 *   CHESS=../chess       CHESS_REF=HEAD
 *   DOTFILES=../dotfiles DOTFILES_REF=HEAD
 *   VARUN_UI=../varun-ui VARUN_UI_REF=HEAD
 *
 * The website is private, so where its art lives is not written here. It
 * comes from export.local.json (gitignored), shaped like this:
 *   { "website": { "repo": <checkout>, "ref": <ref>, "archive": [<dir>, ...],
 *     "alias": <dir that "@/" means>, "banners": <banners.py>,
 *     "modules": { <key used below>: <file.ts>, ... } } }
 * WEBSITE and WEBSITE_REF override its repo and ref.
 *
 * Then run `make build` for the sheets, previews and GIFs.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { encodePng, hex, word, type Image } from "./lib/png.ts"
import { noPurple } from "./lib/palette.ts"

const ROOT = new URL("..", import.meta.url).pathname
const HOME = homedir()

// ---------- sources, pinned ----------

interface Source {
  repo: string
  name: string
  commit: string
  dir: string
}

const work = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "pixel-export-"))
process.on("exit", () => rmSync(work, { recursive: true, force: true }))

function source(name: string, env: string, path: string, ref: string, paths: string[]): Source {
  const repo = process.env[env] || resolve(ROOT, path.replace(/^~/, HOME))
  const commit = execFileSync("git", ["-C", repo, "rev-parse", `${process.env[`${env}_REF`] || ref}^{commit}`], {
    encoding: "utf8",
  }).trim()
  const dir = join(work, `${name}-${commit.slice(0, 7)}`)
  mkdirSync(dir)
  const tar = execFileSync("git", ["-C", repo, "archive", commit, ...paths], { maxBuffer: 1 << 28 })
  execFileSync("tar", ["-x", "-C", dir], { input: tar })
  const remote = execFileSync("git", ["-C", repo, "remote", "get-url", "origin"], { encoding: "utf8" }).trim()
  return { repo: remote.replace(/^git@github\.com:/, "github.com/").replace(/^https:\/\//, "").replace(/\.git$/, ""), name, commit, dir }
}

const W: { repo: string; ref: string; maths_ref?: string; archive: string[]; alias: string; banners: string; modules: Record<string, string> } =
  JSON.parse(readFileSync(join(ROOT, "export.local.json"), "utf8")).website
const site = source("website", "WEBSITE", W.repo, W.ref, W.archive)
// The mathematicians were drawn later than the pin above: their own pin.
const msite = source("website", "WEBSITE_MATHS", W.repo, W.maths_ref ?? W.ref, W.archive)
const chess = source("chess", "CHESS", "../chess", "HEAD", ["web/pieces"])
const dots = source("dotfiles", "DOTFILES", "../dotfiles", "HEAD", ["immich/custom.css"])
const vui = source("varun-ui", "VARUN_UI", "../varun-ui", "HEAD", ["decks/theme/park.js", "shell/pixel.js"])
/** A website module's file, by its key in export.local.json. */
const M = (key: string) => {
  if (!W.modules[key]) throw new Error(`export.local.json: no module "${key}"`)
  return W.modules[key]
}

// The website's modules import each other without ".ts" and with "@/", as
// Vite allows. A few drawings sit in consts the modules do not export; the
// loader adds an export for those, and changes nothing else.
const EXPOSE: Record<string, string> = { scenes: "SCENES", mapWorld: "DECOR", mapIcons: "MORE" }
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith("@/")) spec = pathToFileURL(`${site.dir}/${W.alias}/${spec.slice(2)}`).href
    try {
      return next(spec, ctx)
    } catch (e) {
      if (spec.startsWith(".") || spec.startsWith("file:")) return next(`${spec}.ts`, ctx)
      throw e
    }
  },
  load(url, ctx, next) {
    const r = next(url, ctx)
    for (const [key, name] of Object.entries(EXPOSE))
      if (url.endsWith(`/${M(key)}`)) r.source = `${r.source}\nexport { ${name} as __${name} }\n`
    return r
  },
})

const px = (key: string) => import(pathToFileURL(join(site.dir, M(key))).href)
const { Pix } = await px("buffer")
const colors = await px("colors")
const { art } = await px("palette")
const { ICONS, TILES } = await px("icons")
const sprites = await px("sprites")
const houses = await px("houses")
const critters = await px("critters")
const cast = await px("cast")
const projects = await px("projects")
const atlas = await px("scenes")
const mapIcons = await px("mapIcons")
const mapWorld = await px("mapWorld")
const { SECURITY_ICONS } = await px("security")
const mpx = (key: string) => import(pathToFileURL(join(msite.dir, M(key))).href)
const people = await mpx("mathPeople")
const maths = await mpx("mathScenes")
// The shell's colour names. pixel.js needs a browser, so read the table as text.
const SHELL = Object.fromEntries(
  [...readFileSync(join(vui.dir, "shell/pixel.js"), "utf8").match(/export const PALETTE = \{([^}]*)\}/)![1].matchAll(/(\w+): "(#[0-9a-f]{6})"/g)].map(
    (m) => [m[1], m[2]]
  )
)

// ---------- what goes in ----------

interface Sprite {
  set: string
  name: string
  frames: Image[]
  fps?: number
  /** Pixels that change at the wrap, for an animation cut short (see frames()). */
  seam?: number
  loop?: false
  source: Source
  file: string
  note?: string
}

const out: Sprite[] = []
const add = (s: Sprite) => {
  if (out.some((o) => o.set === s.set && o.name === s.name)) throw new Error(`two sprites named ${s.set}/${s.name}`)
  out.push(s)
}
const letters = (rows: readonly string[]): Image => {
  const w = Math.max(...rows.map((r) => r.length))
  const img = { w, h: rows.length, data: new Uint32Array(w * rows.length) }
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === "." || ch === " ") return
      const c = colors.HEX[ch]
      if (!c) throw new Error(`no colour for "${ch}"`)
      img.data[y * w + x] = word(c)
    })
  )
  return img
}
const copy = (p: Image): Image => ({ w: p.w, h: p.h, data: Uint32Array.from(p.data) })
const same = (a: Image, b: Image) => a.w === b.w && a.h === b.h && a.data.every((v, i) => v === b.data[i])

/**
 * Frames of an animation. If the drawing repeats within `cap` frames, one
 * whole period. Many never repeat (a blink here, a gust there), so then the
 * strip is cut where a later frame best matches frame 0, from cap/2 to
 * 3 cap frames long. If even the best cut changes more than SEAM pixels,
 * the strip is `cap` frames and the sprite is marked loop: false.
 */
const SEAM = 50
function frames(draw: (f: number) => Image, cap: number): { frames: Image[]; seam?: number; loop?: false } {
  const all = Array.from({ length: cap * 3 + 1 }, (_, f) => copy(draw(f)))
  for (let p = 1; p <= cap; p++)
    if (all.every((a, i) => i + p >= all.length || same(a, all[i + p]))) return { frames: all.slice(0, p) }
  const diff = (a: Image, b: Image) => a.data.reduce((n, v, i) => n + (v === b.data[i] ? 0 : 1), 0)
  const cuts = all.map((f, n) => ({ n, d: diff(all[0], f) })).filter((c) => c.n >= Math.ceil(cap / 2))
  const best = cuts.sort((x, y) => x.d - y.d || Math.abs(x.n - cap) - Math.abs(y.n - cap))[0]
  if (best.d <= SEAM) return { frames: all.slice(0, best.n), seam: best.d }
  return { frames: all.slice(0, cap), loop: false }
}

// Sunflowers, trees, clouds and scenes from the banner script.
const parts: Record<string, string[]> = JSON.parse(
  execFileSync("python3", ["-I", join(ROOT, "scripts/banner_parts.py"), join(site.dir, W.banners)], {
    encoding: "utf8",
    maxBuffer: 1 << 26,
  })
)
const BANNERS = W.banners
for (const n of ["sunflower-small", "sunflower-medium", "sunflower-large", "sunflower-head"])
  add({ set: "sunflowers", name: n.replace("sunflower-", ""), frames: [letters(parts[n])], source: site, file: BANNERS })
for (const n of ["tree", "cloud-small", "cloud", "cloud-large"])
  add({ set: "nature", name: n, frames: [letters(parts[n])], source: site, file: BANNERS })
for (const n of Object.keys(parts).filter((k) => k.startsWith("scene-")))
  add({ set: "scenes", name: `project-${n.slice(6)}`, frames: [letters(parts[n])], source: site, file: BANNERS })

// The loading sunflower in the Immich theme: a data-URL SVG of 1x1 rects.
{
  const css = readFileSync(join(dots.dir, "immich/custom.css"), "utf8")
  const at = css.indexOf("a pixel sunflower")
  const svg = decodeURIComponent(css.slice(at).match(/url\("data:image\/svg\+xml,([^"]+)"\)/)![1])
  add({ set: "sunflowers", name: "spinner", frames: [rects(svg)], source: dots, file: "immich/custom.css" })
}
add({ set: "sunflowers", name: "grass-edge", frames: [letters(TILES.grass)], source: site, file: M("icons") })
add({ set: "sunflowers", name: "tiny", frames: [letters(mapWorld.__DECOR.sunflower)], source: site, file: M("mapWorld") })

/** An SVG of rects on a whole-pixel grid, to an image. Translucent fills are skipped. */
function rects(svg: string): Image {
  const vb = svg.match(/viewBox=['"]0 0 (\d+) (\d+)['"]/)!
  const img = { w: +vb[1], h: +vb[2], data: new Uint32Array(+vb[1] * +vb[2]) }
  for (const m of svg.matchAll(/<rect ([^>]*)\/>/g)) {
    const a = Object.fromEntries([...m[1].matchAll(/(\w+)=['"]([^'"]*)['"]/g)].map((x) => [x[1], x[2]]))
    if (!/^#[0-9a-fA-F]{6}$/.test(a.fill)) continue
    for (let y = +a.y; y < +a.y + +(a.height ?? 1); y++)
      for (let x = +a.x; x < +a.x + +(a.width ?? 1); x++) img.data[y * img.w + x] = word(a.fill.toLowerCase())
  }
  return img
}

// Chess: the twelve pieces, without the see-through cast shadow.
for (const side of ["w", "b"])
  for (const [k, piece] of Object.entries({ k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" })) {
    const file = `web/pieces/${side}${k}.svg`
    add({
      set: "chess",
      name: `${side === "w" ? "light" : "dark"}-${piece}`,
      frames: [rects(readFileSync(join(chess.dir, file), "utf8"))],
      source: chess,
      file,
      note: "drawn by scripts/pixel-art.mjs; the see-through cast shadow is left out",
    })
  }
add({ set: "chess", name: "valley-knight", frames: [sprites.KNIGHT], source: site, file: M("sprites") })

// The valley: houses by day and night, the five places and their signposts.
{
  const file = M("houses")
  for (const kind of houses.HOUSE_KINDS)
    for (let v = 0; v < houses.HOUSE_VARIANTS; v++)
      for (const phase of ["day", "night"]) {
        const h = houses.house(kind, v)
        const map = colors.shiftMap(phase)
        const p = new Pix(h.pix.w, h.pix.h)
        p.copyFrom(h.pix)
        for (let i = 0; i < p.data.length; i++) {
          const c = p.data[i]
          if (c && c !== sprites.GLASS && c !== sprites.GLASS2) p.data[i] = map.get(c) ?? c
        }
        houses.fillGlass(p, phase)
        add({ set: "valley", name: `${kind}-${v + 1}${phase === "night" ? "-night" : ""}`, frames: [p], source: site, file })
      }
  for (const [name, make] of Object.entries({
    schoolhouse: sprites.schoolhouse,
    observatory: sprites.observatory,
    workshop: sprites.workshop,
    treehouse: sprites.treehouse,
    "notice-board": sprites.noticeBoard,
  })) {
    const p = (make as () => { pix: Image }) ().pix
    houses.fillGlass(p, "day")
    add({ set: "valley", name, frames: [p], source: site, file: M("sprites") })
  }
  for (const id of ["research", "teaching", "tools", "writing", "cv"])
    add({ set: "valley", name: `signpost-${id}`, frames: [sprites.signpost(id)], source: site, file: M("sprites") })
}

// Nature: bees, butterflies and the map's small growing things.
add({ set: "nature", name: "bee", frames: sprites.BEE, fps: 10, source: site, file: M("sprites") })
sprites.BUTTERFLY.forEach((fr: Image[], i: number) =>
  add({ set: "nature", name: `butterfly-${["pink", "blue"][i]}`, frames: fr, fps: 6, source: site, file: M("sprites") })
)
for (const [name, rows] of Object.entries(mapWorld.__DECOR as Record<string, string[]>))
  if (name !== "sunflower") add({ set: "nature", name: `tiny-${name}`, frames: [letters(rows)], source: site, file: M("mapWorld") })

// The desk: the footer's three friends, idling and cheering.
for (const kind of ["cat", "dev", "robot"]) {
  const file = M("critters")
  const fps = critters.CRITTER_FPS
  add({ set: "desk", name: `${kind}-idle`, ...frames((f) => critters.drawCritter(kind, f / fps, -1), 40), fps, source: site, file })
  const n = critters.CHEER_FRAMES[kind]
  add({
    set: "desk",
    name: `${kind}-cheer`,
    frames: Array.from({ length: n }, (_, f) => copy(critters.drawCritter(kind, f / fps, f / fps))),
    fps,
    source: site,
    file,
  })
}
add({ set: "desk", name: "packet", frames: [sprites.PACKET], source: site, file: M("sprites") })

// The teaching world's cast.
{
  const file = M("cast")
  const fps = cast.HOOK_FPS
  for (const look of ["mint", "peach", "sky"])
    for (const mood of ["idle", "proud", "oops", "puzzled", "cheer"])
      add({ set: "cast", name: `${look}-${mood}`, ...frames((f) => cast.hire(look, mood, f), 40), fps, source: site, file })
  for (const camp of ["sun", "blue"]) {
    add({ set: "cast", name: `commander-${camp}`, ...frames((f) => cast.commander(camp, f), 40), fps, source: site, file })
    add({ set: "cast", name: `runner-${camp}`, ...frames((f) => cast.runner(camp, f), 40), fps, source: site, file })
  }
  add({ set: "cast", name: "patrol", ...frames((f) => cast.patrol(f), 40), fps, source: site, file })
  add({ set: "cast", name: "patrol-alert", ...frames((f) => cast.patrol(f, true), 40), fps, source: site, file })
  add({ set: "cast", name: "torch", ...frames((f) => cast.torch(f), 40), fps, source: site, file })
}

// UI: the site's icons, the map's extra icons and the parking cart.
for (const [name, rows] of Object.entries(ICONS as Record<string, string[]>))
  add({ set: "ui", name, frames: [letters(rows)], source: site, file: M("icons") })
for (const [name, rows] of Object.entries(mapIcons.__MORE as Record<string, string[]>))
  add({ set: "ui", name, frames: [letters(rows)], source: site, file: M("mapIcons") })
{
  const js = readFileSync(join(vui.dir, "decks/theme/park.js"), "utf8")
  const rows = JSON.parse(js.match(/const CART = (\[[^\]]*\]);/)![1].replace(/'/g, '"').replace(/,\s*\]/, "]"))
  add({ set: "ui", name: "cart", frames: [letters(rows)], source: vui, file: "decks/theme/park.js" })
}
for (const [name, rows] of Object.entries(SECURITY_ICONS as Record<string, string[]>))
  add({ set: "security", name, frames: [letters(rows)], source: site, file: M("security") })

// Scenes: the atlas's landmarks and the project pages' artworks.
for (const id of Object.keys(atlas.__SCENES))
  add({
    set: "scenes",
    name: `atlas-${id}`,
    ...frames((f) => atlas.drawScene(id, f), 48),
    fps: atlas.SCENE_FPS,
    source: site,
    file: M("scenes"),
  })
for (const id of Object.keys(projects.projectArt))
  add({
    set: "scenes",
    name: `art-${id}`,
    ...frames((f) => projects.drawProject(id, f / 10), 40),
    fps: 10,
    source: site,
    file: M("projects"),
  })

// The mathematicians: six stylised figures in five poses, and the stories' scenes.
{
  const file = M("mathPeople")
  for (const who of ["BRAHMAGUPTA", "KHWARIZMI", "PASCAL", "FERMAT", "LOVELACE", "CANTOR"])
    for (const mood of ["idle", "write", "think", "joy", "point"])
      add({
        set: "mathematicians",
        name: `${who.toLowerCase()}-${mood}`,
        ...frames((f) => {
          const p = new Pix(48, 46)
          people.figure(p, 18, 46, people[who], mood, f)
          return p
        }, 40),
        fps: 10,
        source: msite,
        file,
      })
  for (const id of Object.keys(maths.SCENES)) {
    const p = new Pix(maths.W, maths.H)
    maths.SCENES[id](p, 1, 0)
    add({ set: "mathematicians", name: `scene-${id}`, frames: [p], source: msite, file: M("mathScenes") })
  }
}

// ---------- the palette ----------

/**
 * Named colours, first name wins: the valley's, the art's, the shell's, then
 * the few colours drawn inline. The art's and shell's short keys (d0, p1, pr,
 * wood1 ...) get plain colour names here; the key stays as `alias`.
 */
const named = new Map<string, { name: string; from: string; alias?: string }>()
const PLAIN: Record<string, string> = {
  "#c9e7ec": "pale aqua",
  "#eef3d4": "pale sage",
  "#fff3bf": "pale lemon",
  "#ffe596": "lemon",
  "#ffd36e": "marigold",
  "#fff0b0": "soft butter",
  "#fffbe6": "sunlight",
  "#7a4824": "dark wood",
  "#b97a3c": "caramel",
  "#fffaea": "ivory",
  "#f6dc9a": "straw",
  "#ecc878": "wheat",
  "#f7eed3": "linen",
  "#ddc89c": "sand",
  "#8a5530": "chestnut",
  "#5a341c": "dark chestnut",
  "#b6f2df": "seafoam",
  "#effff8": "mint white",
  "#86d6c4": "sea green",
  "#ec6f98": "raspberry",
  "#4a2c18": "espresso",
  "#24180c": "deep ink",
  "#fff6df": "paper",
  "#f7c234": "mid sunflower",
  "#f0cf9c": "biscuit",
  "#c98f55": "toffee",
}
const name = (hexv: string, n: string, from: string, key = false) => {
  const h = hexv.toLowerCase()
  if (named.has(h)) return
  named.set(h, key && PLAIN[h] ? { name: PLAIN[h], from, alias: n } : { name: n, from })
}
{
  const src = readFileSync(join(site.dir, M("colors")), "utf8")
  for (const m of src.matchAll(/^\s*\w: "(#[0-9a-f]{6})", \/\/ ([^,\n]+)/gm)) name(m[1], m[2], "website")
  for (const [k, v] of Object.entries(art as Record<string, string>)) name(v, k, "website", true)
  for (const [k, v] of Object.entries(SHELL as Record<string, string>)) name(v, k, "varun-ui", true)
  const CHESS: Record<string, string> = { "#140c05": "dark piece outline", "#9a6d44": "dark piece lit", "#4f3622": "dark piece face" }
  for (const [k, v] of Object.entries(CHESS)) name(k, v, "chess")
  name("#5b7fd0", "board blue", "website")
}

const used = new Set<string>()
for (const s of out)
  for (const f of s.frames)
    for (const c of f.data) {
      const a = c >>> 24
      if (a === 0) continue
      if (a !== 255) throw new Error(`${s.set}/${s.name}: a see-through pixel (alpha ${a})`)
      const h = hex(c)
      if (!named.has(h)) throw new Error(`${s.set}/${s.name}: ${h} is in no palette table`)
      used.add(h)
    }

const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()
const palette = [...named].filter(([h]) => used.has(h)).map(([h, v]) => ({ hex: h, name: kebab(v.name), from: v.from, ...(v.alias ? { alias: v.alias } : {}) }))
for (const p of palette) if (palette.filter((q) => q.name === p.name).length > 1) p.name = `${p.name}-${p.hex.slice(1)}`
const bad = palette.filter((p) => !noPurple(p.hex))
if (bad.length) throw new Error(`purple in the palette: ${bad.map((p) => p.hex).join(" ")}`)
const index = new Map(palette.map((p, i) => [p.hex, i]))

// ---------- write ----------

rmSync(join(ROOT, "sprites"), { recursive: true, force: true })
const entries = out.map((s) => {
  const { w, h } = s.frames[0]
  if (s.frames.some((f) => f.w !== w || f.h !== h)) throw new Error(`${s.set}/${s.name}: frames differ in size`)
  // Animations are one strip, frames left to right.
  const strip = { w: w * s.frames.length, h, data: new Uint32Array(w * s.frames.length * h) }
  s.frames.forEach((f, i) => {
    for (let y = 0; y < h; y++) strip.data.set(f.data.subarray(y * w, y * w + w), y * strip.w + i * w)
  })
  mkdirSync(join(ROOT, "sprites", s.set), { recursive: true })
  writeFileSync(join(ROOT, "sprites", s.set, `${s.name}.png`), encodePng(strip))
  const cols = new Set<number>()
  for (const c of strip.data) if (c >>> 24) cols.add(index.get(hex(c))!)
  return {
    set: s.set,
    name: s.name,
    file: `sprites/${s.set}/${s.name}.png`,
    size: [w, h],
    frames: s.frames.length,
    ...(s.frames.length > 1 ? { fps: s.fps } : {}),
    ...(s.seam !== undefined ? { seam: s.seam } : {}),
    ...(s.loop === false ? { loop: false } : {}),
    palette: [...cols].sort((a, b) => a - b),
    source: `${s.source.name}@${s.source.commit.slice(0, 7)}`,
    ...(s.note ? { note: s.note } : {}),
  }
})

writeFileSync(join(ROOT, "sprites.json"), `${JSON.stringify({ sprites: entries }, null, 1)}\n`)
// The full map, repository and file for every sprite, stays local (gitignored):
// some sources are private.
const sources = Object.fromEntries([site, msite, chess, dots, vui].map((s) => [s === msite ? "website-maths" : s.name, { repo: s.repo, commit: s.commit }]))
const files = Object.fromEntries(out.map((s) => [`${s.set}/${s.name}`, `${s.source.name}:${s.file}`]))
writeFileSync(join(ROOT, "sources.local.json"), `${JSON.stringify({ sources, sprites: files }, null, 1)}\n`)

mkdirSync(join(ROOT, "palette"), { recursive: true })
writeFileSync(join(ROOT, "palette/palette.json"), `${JSON.stringify(palette, null, 1)}\n`)
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
writeFileSync(join(ROOT, "palette/palette.hex"), palette.map((p) => p.hex.slice(1)).join("\n") + "\n")
writeFileSync(
  join(ROOT, "palette/palette.gpl"),
  `GIMP Palette\nName: Sunflower pixel\nColumns: 8\n#\n${palette
    .map((p) => `${rgb(p.hex).map((n) => String(n).padStart(3)).join(" ")}\t${p.name}`)
    .join("\n")}\n`
)
writeFileSync(
  join(ROOT, "palette/palette.css"),
  `/* The sunflower pixel palette. Generated by scripts/export.ts. */\n:root {\n${palette
    .map((p) => `  --pal-${p.name}: ${p.hex};`)
    .join("\n")}\n}\n`
)
writeFileSync(join(ROOT, "palette/palette.ase"), ase(palette))

/** Adobe Swatch Exchange: one RGB global colour per entry. */
function ase(pal: { hex: string; name: string }[]) {
  const blocks = pal.map((p) => {
    const nm = Buffer.from(`${p.name}\0`, "utf16le").swap16()
    const body = Buffer.alloc(2 + nm.length + 4 + 12 + 2)
    let o = body.writeUInt16BE(nm.length / 2, 0)
    nm.copy(body, o)
    o += nm.length
    o += body.write("RGB ", o, "ascii")
    for (const v of rgb(p.hex)) o = body.writeFloatBE(v / 255, o)
    body.writeUInt16BE(0, o)
    const head = Buffer.alloc(6)
    head.writeUInt16BE(1, 0)
    head.writeUInt32BE(body.length, 2)
    return Buffer.concat([head, body])
  })
  const head = Buffer.alloc(12)
  head.write("ASEF", 0, "ascii")
  head.writeUInt16BE(1, 4)
  head.writeUInt16BE(0, 6)
  head.writeUInt32BE(blocks.length, 8)
  return Buffer.concat([head, ...blocks])
}

const sets = [...new Set(entries.map((e) => e.set))]
console.log(
  `${entries.length} sprites in ${sets.length} sets (${sets.map((s) => `${s} ${entries.filter((e) => e.set === s).length}`).join(", ")}); ${palette.length} colours`
)
