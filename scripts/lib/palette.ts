/**
 * The no-purple rule, the same as the website's palette test:
 * no hue from 250 to 330 degrees above 15% saturation.
 */
export function noPurple(hexv: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hexv.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (d === 0) return true
  const l = (max + min) / 2
  const s = d / (1 - Math.abs(2 * l - 1))
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  return !(h >= 250 && h <= 330 && s > 0.15)
}
