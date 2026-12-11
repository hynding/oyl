import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = resolve(__dirname, "..", "..", "..")

/**
 * The production hosting provider is kept out of the public repository: no tracked path or file
 * contents may name it. The name itself is not written here, only the SHA-256 of its lowercase
 * spelling, so this guard does not reintroduce what it guards against. Provider specifics live in
 * the operator's private notes, never in this repo.
 */
const FORBIDDEN_WORD_SHA256 = new Set(["87cdd408dded5149e77d464417743d621f9f6f0cffec907ff7ce612b412edb04"])

const sha256 = (word: string) => createHash("sha256").update(word).digest("hex")

/** Every lowercase alphanumeric run in `text` whose hash is forbidden. */
export function forbiddenWords(text: string, forbidden: ReadonlySet<string>, seen = new Map<string, boolean>()): string[] {
  const hits = new Set<string>()
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let bad = seen.get(word)
    if (bad === undefined) {
      bad = forbidden.has(sha256(word))
      seen.set(word, bad)
    }
    if (bad) hits.add(word)
  }
  return [...hits]
}

describe("forbiddenWords", () => {
  const forbidden = new Set([sha256("acmehost")])

  it("finds a forbidden word in any case, inside paths, identifiers and prose", () => {
    expect(forbiddenWords("Deploy to AcmeHost", forbidden)).toEqual(["acmehost"])
    expect(forbiddenWords("scripts/acmehost/publish.sh", forbidden)).toEqual(["acmehost"])
    expect(forbiddenWords("pnpm deploy:ACMEHOST", forbidden)).toEqual(["acmehost"])
  })

  it("ignores words that only contain it as part of a longer alphanumeric run", () => {
    expect(forbiddenWords("acmehosting acmehost2 myacmehost", forbidden)).toEqual([])
  })
})

describe("the repository does not name the hosting provider", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean)
  const seen = new Map<string, boolean>()

  it("in any tracked path", () => {
    expect(files.filter((f) => forbiddenWords(f, FORBIDDEN_WORD_SHA256, seen).length > 0)).toEqual([])
  })

  it("in any tracked file's contents", () => {
    const offenders = files.filter((f) => {
      let buf: Buffer
      try {
        buf = readFileSync(resolve(ROOT, f))
      } catch {
        return false // tracked but deleted in the working tree
      }
      if (buf.includes(0)) return false // binary
      return forbiddenWords(buf.toString("utf8"), FORBIDDEN_WORD_SHA256, seen).length > 0
    })
    expect(offenders).toEqual([])
  })
})
