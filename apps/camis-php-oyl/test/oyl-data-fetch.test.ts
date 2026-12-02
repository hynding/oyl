import { createHash } from "node:crypto"
import { execFileSync, spawnSync } from "node:child_process"
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { gzipSync } from "node:zlib"
import { afterEach, describe, expect, it } from "vitest"

const DIR = resolve(__dirname, "..", "..", "..", "scripts", "oyl-data")
const FETCH = join(DIR, "fetch.sh")
const PIN = join(DIR, "pin.sh")
const TAG = "v2026.11.18"
const REPO = "hynding/oyl-data"

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex")

const tmps: string[] = []
afterEach(() => { for (const t of tmps.splice(0)) rmSync(t, { recursive: true, force: true }) })

/** A tiny SQLite file shaped like an oyl-data release: just the `meta` key/value table. */
function sqliteFile(dir: string, meta: Record<string, string>): Buffer {
  const p = join(dir, `${Math.random().toString(36).slice(2)}.sqlite`)
  const rows = Object.entries(meta).map(([k, v]) => `INSERT INTO meta VALUES ('${k}', '${v}');`).join("\n")
  execFileSync("sqlite3", [p, `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);\n${rows}`])
  return readFileSync(p)
}

/**
 * A sandbox: a fake `curl` on PATH that serves files from `served/` by URL basename (logging every
 * URL), a release.env pinning those files' hashes, and an empty target dir.
 */
function sandbox(opts: { release?: string, schema?: string, badGzPin?: boolean, badSqlitePin?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "oyl-data-fetch-"))
  tmps.push(root)
  const bin = join(root, "bin"), served = join(root, "served"), target = join(root, "data")
  for (const d of [bin, served]) mkdirSync(d)
  const calls = join(root, "curl.log")
  writeFileSync(join(bin, "curl"), [
    "#!/usr/bin/env bash",
    "out=''; url=''",
    "while [ $# -gt 0 ]; do case \"$1\" in -o) out=\"$2\"; shift 2 ;; --retry) shift 2 ;; -*) shift ;; *) url=\"$1\"; shift ;; esac; done",
    `echo "$url" >> '${calls}'`,
    `src='${served}'/"$(basename "$url")"`,
    "[ -f \"$src\" ] || { echo \"fake curl: 404 $url\" >&2; exit 22; }",
    "if [ -n \"$out\" ]; then cp \"$src\" \"$out\"; else cat \"$src\"; fi",
  ].join("\n"))
  chmodSync(join(bin, "curl"), 0o755)

  const db = sqliteFile(root, { release: opts.release ?? TAG, schema_version: opts.schema ?? "1" })
  const gz = gzipSync(db)
  writeFileSync(join(served, "oyl-data.sqlite.gz"), gz)
  writeFileSync(join(served, "manifest.json"), JSON.stringify({ release: opts.release ?? TAG, schema_version: 1 }))
  const releaseEnv = join(root, "release.env")
  writeFileSync(releaseEnv, [
    `OYL_DATA_REPO=${REPO}`,
    `OYL_DATA_TAG=${TAG}`,
    "OYL_DATA_SCHEMA_VERSION=1",
    `OYL_DATA_GZ_SHA256=${opts.badGzPin ? "0".repeat(64) : sha(gz)}`,
    `OYL_DATA_SQLITE_SHA256=${opts.badSqlitePin ? "0".repeat(64) : sha(db)}`,
    "",
  ].join("\n"))

  const env = { PATH: `${bin}:${process.env.PATH ?? ""}`, HOME: root, OYL_DATA_RELEASE_ENV: releaseEnv }
  const run = (script: string, args: string[]) => spawnSync("bash", [script, ...args], { env, encoding: "utf8" })
  const curlCalls = () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").filter(Boolean) : [])
  return { root, served, target, releaseEnv, run, curlCalls, db }
}

const entries = (d: string) => (existsSync(d) ? readdirSync(d).sort() : [])

describe("scripts/oyl-data/fetch.sh", () => {
  it("parses", () => {
    expect(() => execFileSync("bash", ["-n", FETCH])).not.toThrow()
  })

  it("a fresh fetch verifies and installs <dir>/<tag>/oyl-data.sqlite behind a relative `current` symlink", () => {
    const s = sandbox()
    const res = s.run(FETCH, ["--dir", s.target])
    expect(res.status, res.stderr).toBe(0)
    expect(readFileSync(join(s.target, TAG, "oyl-data.sqlite"))).toEqual(s.db)
    expect(existsSync(join(s.target, TAG, "manifest.json"))).toBe(true)
    expect(lstatSync(join(s.target, "current")).isSymbolicLink()).toBe(true)
    expect(readlinkSync(join(s.target, "current"))).toBe(TAG) // relative: survives moving <dir>
    expect(s.curlCalls()).toEqual([
      `https://github.com/${REPO}/releases/download/${TAG}/oyl-data.sqlite.gz`,
      `https://github.com/${REPO}/releases/download/${TAG}/manifest.json`,
    ])
    // the gz is not kept (84 MB unpacked is enough), and no temp dirs linger
    expect(entries(join(s.target, TAG))).toEqual(["manifest.json", "oyl-data.sqlite"])
    expect(entries(s.target)).toEqual(["current", TAG])
  })

  it("a re-run with the pinned file in place downloads nothing", () => {
    const s = sandbox()
    expect(s.run(FETCH, ["--dir", s.target]).status).toBe(0)
    const before = s.curlCalls().length
    const res = s.run(FETCH, ["--dir", s.target])
    expect(res.status, res.stderr).toBe(0)
    expect(s.curlCalls().length).toBe(before)
    expect(readlinkSync(join(s.target, "current"))).toBe(TAG)
  })

  it("a re-run repoints `current` at the pinned tag (after a rollback of the pin)", () => {
    const s = sandbox()
    expect(s.run(FETCH, ["--dir", s.target]).status).toBe(0)
    mkdirSync(join(s.target, "v2026.12.01"))
    rmSync(join(s.target, "current"))
    execFileSync("ln", ["-s", "v2026.12.01", join(s.target, "current")])
    expect(s.run(FETCH, ["--dir", s.target]).status).toBe(0)
    expect(readlinkSync(join(s.target, "current"))).toBe(TAG)
  })

  it("replaces a pinned-tag dir whose file no longer matches the pin", () => {
    const s = sandbox()
    expect(s.run(FETCH, ["--dir", s.target]).status).toBe(0)
    writeFileSync(join(s.target, TAG, "oyl-data.sqlite"), "corrupt")
    const res = s.run(FETCH, ["--dir", s.target])
    expect(res.status, res.stderr).toBe(0)
    expect(readFileSync(join(s.target, TAG, "oyl-data.sqlite"))).toEqual(s.db)
  })

  const failures: Array<[string, Parameters<typeof sandbox>[0], RegExp]> = [
    ["a gz hash mismatch", { badGzPin: true }, /oyl-data\.sqlite\.gz.*SHA-256/],
    ["a sqlite hash mismatch", { badSqlitePin: true }, /oyl-data\.sqlite[^.].*SHA-256/],
    ["a meta.release that differs from the pinned tag", { release: "v2026.11.10" }, /meta\.release.*v2026\.11\.10/],
    ["a meta.schema_version that differs from the pin", { schema: "2" }, /schema_version.*2/],
  ]
  for (const [name, opts, message] of failures) {
    it(`${name} exits non-zero and leaves no <tag> dir and no changed \`current\``, () => {
      const s = sandbox(opts)
      mkdirSync(join(s.target, "v2026.11.10"), { recursive: true })
      execFileSync("ln", ["-s", "v2026.11.10", join(s.target, "current")])
      const res = s.run(FETCH, ["--dir", s.target])
      expect(res.status).not.toBe(0)
      expect(res.stderr).toMatch(message)
      expect(existsSync(join(s.target, TAG))).toBe(false)
      expect(readlinkSync(join(s.target, "current"))).toBe("v2026.11.10")
      expect(entries(s.target)).toEqual(["current", "v2026.11.10"]) // no temp dir left behind
    })
  }

  it("a failed download exits non-zero without touching <dir>", () => {
    const s = sandbox()
    rmSync(join(s.served, "manifest.json"))
    const res = s.run(FETCH, ["--dir", s.target])
    expect(res.status).not.toBe(0)
    expect(entries(s.target)).toEqual([])
  })

  it("--keep 2 prunes the oldest of three tag dirs (never the current one)", () => {
    const s = sandbox()
    for (const t of ["v2026.10.01", "v2026.11.10"]) {
      mkdirSync(join(s.target, t), { recursive: true })
      writeFileSync(join(s.target, t, "oyl-data.sqlite"), t)
    }
    const res = s.run(FETCH, ["--dir", s.target, "--keep", "2"])
    expect(res.status, res.stderr).toBe(0)
    expect(entries(s.target)).toEqual(["current", "v2026.11.10", TAG])
  })

  it("keeps 2 tag dirs by default", () => {
    const s = sandbox()
    for (const t of ["v2026.09.01", "v2026.10.01", "v2026.11.10"]) mkdirSync(join(s.target, t), { recursive: true })
    expect(s.run(FETCH, ["--dir", s.target]).status).toBe(0)
    expect(entries(s.target)).toEqual(["current", "v2026.11.10", TAG])
  })

  it("uses pre-set OYL_DATA_* (the remote invocation prepends release.env) instead of sourcing the file", () => {
    const s = sandbox()
    const pinned = readFileSync(s.releaseEnv, "utf8")
    writeFileSync(s.releaseEnv, "exit 99\n") // sourcing it now would fail the run
    const res = spawnSync("bash", ["-s", "--", "--dir", s.target], {
      input: `${pinned}\n${readFileSync(FETCH, "utf8")}`,
      env: { PATH: `${join(s.root, "bin")}:${process.env.PATH ?? ""}`, HOME: s.root, OYL_DATA_RELEASE_ENV: s.releaseEnv },
      encoding: "utf8",
    })
    expect(res.status, res.stderr).toBe(0)
    expect(readFileSync(join(s.target, TAG, "oyl-data.sqlite"))).toEqual(s.db)
  })

  it("--no-switch installs and verifies the tag but leaves `current` (and older tags) alone", () => {
    const s = sandbox()
    mkdirSync(join(s.target, "v2026.09.01"), { recursive: true })
    mkdirSync(join(s.target, "v2026.10.01"), { recursive: true })
    symlinkSync("v2026.10.01", join(s.target, "current"))
    const res = s.run(FETCH, ["--dir", s.target, "--no-switch", "--keep", "1"])
    expect(res.status, res.stderr).toBe(0)
    expect(readFileSync(join(s.target, TAG, "oyl-data.sqlite"))).toEqual(s.db)
    expect(readlinkSync(join(s.target, "current"))).toBe("v2026.10.01")
    expect(entries(s.target)).toEqual(["current", "v2026.09.01", "v2026.10.01", TAG])
  })

  it("--switch-only flips `current` to an installed, verified tag and prunes, downloading nothing", () => {
    const s = sandbox()
    expect(s.run(FETCH, ["--dir", s.target, "--no-switch"]).status).toBe(0)
    mkdirSync(join(s.target, "v2026.09.01"))
    const before = s.curlCalls().length
    const res = s.run(FETCH, ["--dir", s.target, "--switch-only", "--keep", "1"])
    expect(res.status, res.stderr).toBe(0)
    expect(readlinkSync(join(s.target, "current"))).toBe(TAG)
    expect(entries(s.target)).toEqual(["current", TAG])
    expect(s.curlCalls()).toHaveLength(before)
  })

  it("--switch-only refuses a missing or non-matching tag dir and leaves `current` alone", () => {
    const s = sandbox()
    mkdirSync(join(s.target, "v2026.10.01"), { recursive: true })
    symlinkSync("v2026.10.01", join(s.target, "current"))
    const missing = s.run(FETCH, ["--dir", s.target, "--switch-only"])
    expect(missing.status).not.toBe(0)
    expect(missing.stderr).toContain("not installed")
    mkdirSync(join(s.target, TAG))
    writeFileSync(join(s.target, TAG, "oyl-data.sqlite"), "corrupt")
    expect(s.run(FETCH, ["--dir", s.target, "--switch-only"]).status).not.toBe(0)
    expect(readlinkSync(join(s.target, "current"))).toBe("v2026.10.01")
    expect(s.curlCalls()).toEqual([])
  })

  it("--no-switch and --switch-only together are refused", () => {
    const s = sandbox()
    const res = s.run(FETCH, ["--dir", s.target, "--no-switch", "--switch-only"])
    expect(res.status).not.toBe(0)
    expect(res.stderr).toContain("--no-switch")
  })

  it("reads meta through php when the host has no sqlite3 CLI", () => {
    const s = sandbox()
    // A PATH holding the tools fetch.sh uses, minus sqlite3. `gzip` too: on Linux `gunzip` is a
    // shell wrapper that execs it (CI failed without it; macOS's gunzip is a binary).
    const only = join(s.root, "only")
    mkdirSync(only)
    const tools = ["bash", "cat", "cp", "cut", "dirname", "basename", "find", "sort", "gunzip", "gzip", "mktemp", "mv", "ln", "rm", "chmod", "mkdir", "readlink", "php", "sha256sum", "shasum", "perl"]
    for (const t of tools) {
      const found = spawnSync("bash", ["-c", `command -v ${t}`], { encoding: "utf8" }).stdout.trim()
      if (found) symlinkSync(found, join(only, t))
    }
    expect(existsSync(join(only, "php")), "php on this machine").toBe(true)
    const res = spawnSync(join(only, "bash"), [FETCH, "--dir", s.target], {
      env: { PATH: `${join(s.root, "bin")}:${only}`, HOME: s.root, OYL_DATA_RELEASE_ENV: s.releaseEnv },
      encoding: "utf8",
    })
    expect(res.status, res.stderr).toBe(0)
    expect(readlinkSync(join(s.target, "current"))).toBe(TAG)
  })

  it("rejects unknown arguments and a non-numeric --keep", () => {
    const s = sandbox()
    for (const args of [["--yolo"], ["--dir", s.target, "--keep", "x"], ["--dir", s.target, "--keep", "0"]]) {
      const res = s.run(FETCH, args)
      expect(res.status, args.join(" ")).not.toBe(0)
    }
  })
})

describe("scripts/oyl-data/pin.sh", () => {
  it("parses", () => {
    expect(() => execFileSync("bash", ["-n", PIN])).not.toThrow()
  })

  it("pins a tag: rewrites the tag and both hash lines from that release's SHA256SUMS", () => {
    const s = sandbox()
    const gzHash = "a".repeat(64), dbHash = "b".repeat(64)
    writeFileSync(join(s.served, "SHA256SUMS"), `${dbHash}  oyl-data.sqlite\n${gzHash}  oyl-data.sqlite.gz\n`)
    writeFileSync(join(s.served, "manifest.json"), JSON.stringify({ release: "v2026.12.24", schema_version: 1 }))
    const res = s.run(PIN, ["v2026.12.24"])
    expect(res.status, res.stderr).toBe(0)
    const env = readFileSync(s.releaseEnv, "utf8")
    expect(env).toContain("OYL_DATA_TAG=v2026.12.24\n")
    expect(env).toContain(`OYL_DATA_GZ_SHA256=${gzHash}\n`)
    expect(env).toContain(`OYL_DATA_SQLITE_SHA256=${dbHash}\n`)
    expect(env).toContain(`OYL_DATA_REPO=${REPO}\n`) // untouched
    expect(env).toContain("OYL_DATA_SCHEMA_VERSION=1\n")
    expect(s.curlCalls()).toContain(`https://github.com/${REPO}/releases/download/v2026.12.24/SHA256SUMS`)
    expect(res.stdout).toContain(gzHash)
    expect(res.stdout).toContain(dbHash)
  })

  it("refuses a release whose manifest names another tag or another schema version, leaving release.env alone", () => {
    for (const manifest of [{ release: "v2026.12.01", schema_version: 1 }, { release: "v2026.12.24", schema_version: 2 }]) {
      const s = sandbox()
      writeFileSync(join(s.served, "SHA256SUMS"), `${"b".repeat(64)}  oyl-data.sqlite\n${"a".repeat(64)}  oyl-data.sqlite.gz\n`)
      writeFileSync(join(s.served, "manifest.json"), JSON.stringify(manifest))
      const before = readFileSync(s.releaseEnv, "utf8")
      const res = s.run(PIN, ["v2026.12.24"])
      expect(res.status, JSON.stringify(manifest)).not.toBe(0)
      expect(readFileSync(s.releaseEnv, "utf8")).toBe(before)
    }
  })

  it("requires a tag argument", () => {
    const s = sandbox()
    expect(s.run(PIN, []).status).not.toBe(0)
  })
})

describe("scripts/oyl-data/release.env", () => {
  it("pins v2026.11.18 with the hashes Task 0 recorded from its SHA256SUMS", () => {
    const env = readFileSync(join(DIR, "release.env"), "utf8")
    expect(env).toContain("OYL_DATA_REPO=hynding/oyl-data\n")
    expect(env).toContain("OYL_DATA_TAG=v2026.11.18\n")
    expect(env).toContain("OYL_DATA_SCHEMA_VERSION=1\n")
    expect(env).toContain("OYL_DATA_GZ_SHA256=422dc3d52a79e9fd40bceff49a5822aace6c0fd674cdef37dd5675a76ba1f7b5\n")
    expect(env).toContain("OYL_DATA_SQLITE_SHA256=1ec83f9121bf8ee63b297c4258d9dd4d51daaaba0737de2dc71663b4bb81566c\n")
  })
})
