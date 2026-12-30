import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * WCAG 2.1 AA contrast (4.5:1 for text) for every theme, light and dark, over the token
 * pairs the components draw as text: body/muted/accent/status text on the page and card
 * backgrounds, and on-accent text on an accent fill (primary buttons, the selected day,
 * the selected segment). Tokens are `light-dark(oklch(…), oklch(…))` or a plain colour.
 */
const libThemes = join(import.meta.dirname, 'themes')

type Rgb = [number, number, number]

/** oklch(L% C H) | white | black → linear sRGB (clamped). */
function parse(color: string): Rgb {
  const c = color.trim()
  if (c === 'white') return [1, 1, 1]
  if (c === 'black') return [0, 0, 0]
  const m = /^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(c)
  if (!m) throw new Error(`unsupported colour: ${c}`)
  const L = Number(m[1]) / 100, C = Number(m[2]), h = (Number(m[3]) * Math.PI) / 180
  const a = C * Math.cos(h), b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  return [
    clamp(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s),
  ]
}

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const contrast = (x: Rgb, y: Rgb) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** token → [light, dark] colour strings (color-mix'd tokens are skipped). */
function tokens(css: string): Map<string, [string, string]> {
  const out = new Map<string, [string, string]>()
  for (const [, name, value] of css.matchAll(/(--color-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const v = value!.trim()
    const ld = /^light-dark\((oklch\([^)]*\)|white|black)\s*,\s*(oklch\([^)]*\)|white|black)\)$/.exec(v)
    if (ld) out.set(name!, [ld[1]!, ld[2]!])
    else if (/^(oklch\([^)]*\)|white|black)$/.test(v)) out.set(name!, [v, v])
  }
  return out
}

const TEXT_ON = [
  ['--color-text', '--color-bg'], ['--color-text', '--color-surface'],
  ['--color-muted', '--color-bg'], ['--color-muted', '--color-surface'],
  ['--color-accent', '--color-bg'], ['--color-accent', '--color-surface'],
  ['--color-warn', '--color-bg'], ['--color-warn', '--color-surface'],
  ['--color-danger', '--color-bg'], ['--color-danger', '--color-surface'],
  ['--color-on-accent', '--color-accent'],
] as const

describe('theme contrast (WCAG AA, 4.5:1)', () => {
  for (const file of readdirSync(libThemes).filter((f) => f.endsWith('.css')).sort()) {
    it(file, () => {
      const t = tokens(readFileSync(join(libThemes, file), 'utf8'))
      const failures: string[] = []
      for (const [mode, i] of [['light', 0], ['dark', 1]] as const) {
        for (const [fg, bg] of TEXT_ON) {
          const ratio = contrast(parse(t.get(fg)![i]), parse(t.get(bg)![i]))
          if (ratio < 4.5) failures.push(`${mode} ${fg} on ${bg}: ${ratio.toFixed(2)}`)
        }
      }
      expect(failures).toEqual([])
    })
  }
})
