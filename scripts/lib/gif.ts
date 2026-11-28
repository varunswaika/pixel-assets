/**
 * An animated GIF from indexed frames, with no dependencies: one global
 * colour table, LZW per frame, looping forever.
 */

/** Frames are colour indices into `colours` ("#rrggbb"), all w by h. */
export function encodeGif(w: number, h: number, colours: string[], frames: Uint8Array[], delayCs: number[]): Buffer {
  let bits = 1
  while (1 << bits < colours.length) bits++
  const size = 1 << bits
  const out: number[] = []
  const u16 = (n: number) => out.push(n & 255, (n >> 8) & 255)
  out.push(...Buffer.from("GIF89a", "ascii"))
  u16(w)
  u16(h)
  out.push(0x80 | ((bits - 1) << 4) | (bits - 1), 0, 0)
  for (let i = 0; i < size; i++) {
    const n = i < colours.length ? parseInt(colours[i].slice(1), 16) : 0
    out.push((n >> 16) & 255, (n >> 8) & 255, n & 255)
  }
  // Loop forever.
  out.push(0x21, 0xff, 11, ...Buffer.from("NETSCAPE2.0", "ascii"), 3, 1, 0, 0, 0)
  frames.forEach((f, i) => {
    out.push(0x21, 0xf9, 4, 0)
    u16(delayCs[i] ?? delayCs[0])
    out.push(0, 0)
    out.push(0x2c)
    u16(0)
    u16(0)
    u16(w)
    u16(h)
    out.push(0)
    const min = Math.max(2, bits)
    out.push(min)
    const data = lzw(f, min)
    for (let at = 0; at < data.length; at += 255) {
      const n = Math.min(255, data.length - at)
      out.push(n, ...data.subarray(at, at + n))
    }
    out.push(0)
  })
  out.push(0x3b)
  return Buffer.from(out)
}

function lzw(px: Uint8Array, min: number): Uint8Array {
  const clear = 1 << min
  const end = clear + 1
  const bytes: number[] = []
  let acc = 0
  let nacc = 0
  let width = min + 1
  const emit = (code: number) => {
    acc |= code << nacc
    nacc += width
    while (nacc >= 8) {
      bytes.push(acc & 255)
      acc >>>= 8
      nacc -= 8
    }
  }
  let dict = new Map<number, number>()
  let next = end + 1
  const reset = () => {
    dict = new Map()
    next = end + 1
    width = min + 1
  }
  emit(clear)
  let code = px[0]
  for (let i = 1; i < px.length; i++) {
    const k = px[i]
    // A string so far is known by its code; one more index makes the key.
    const key = (code << 8) | k
    const hit = dict.get(key)
    if (hit !== undefined) {
      code = hit
      continue
    }
    emit(code)
    if (next < 4096) {
      dict.set(key, next++)
      if (next > 1 << width && width < 12) width++
    } else {
      emit(clear)
      reset()
    }
    code = k
  }
  emit(code)
  emit(end)
  if (nacc > 0) bytes.push(acc & 255)
  return Uint8Array.from(bytes)
}
