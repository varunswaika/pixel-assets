/** Rebuilds the sheets, previews, GIFs and hero from the 1x sprites. Usage: make sheets */
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { build, ROOT } from "./lib/sheets.ts"

const files = build()
rmSync(join(ROOT, "previews"), { recursive: true, force: true })
for (const [path, bytes] of files) {
  mkdirSync(dirname(join(ROOT, path)), { recursive: true })
  writeFileSync(join(ROOT, path), bytes)
}
console.log(`${files.size} files`)
