import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterEach, describe, expect, it } from "vitest"

const SCRIPT = resolve(__dirname, "..", "..", "..", "scripts", "dreamhost", "publish-api.sh")
const src = () => readFileSync(SCRIPT, "utf8")
const run = (args: string[], env: Record<string, string>) =>
  spawnSync("bash", [SCRIPT, ...args], { env: { PATH: process.env.PATH ?? "", HOME: "/nonexistent", ...env }, encoding: "utf8" })

describe("scripts/dreamhost/publish-api.sh", () => {
  it("parses", () => {
    expect(() => execFileSync("bash", ["-n", SCRIPT])).not.toThrow()
  })
  it("refuses to run without DH_SSH / DH_API_ROOT and names them", () => {
    const res = run(["--dry-run"], {})
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("DH_SSH")
    expect(res.stderr).toContain("DH_API_ROOT")
  })
  it("rejects unknown arguments", () => {
    const res = run(["--yolo"], { DH_SSH: "x@y", DH_API_ROOT: "r" })
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("unknown argument")
  })
  it("rsync excludes bootstrap/cache and storage/app (a local config:cache or upload must never ship)", () => {
    const line = src().split("\n").find((l) => l.trimStart().startsWith("RSYNC_FLAGS=("))
    expect(line).toBeDefined()
    expect(line).toContain("--exclude 'bootstrap/cache/'")
    expect(line).toContain("--exclude 'storage/app/'")
    expect(line).toContain("--exclude vendor/")
    expect(line).toContain("--exclude '.env'")
    // DreamHost's ACME challenge dir lives in the api docroot; --delete must never touch it.
    expect(line).toContain("--exclude 'public/.well-known/'")
  })
  it("verifies the Strapi-owned schema remotely instead of migrating or seeding", () => {
    expect(src()).toContain("php artisan camis:strapi-schema-check")
    expect(src()).not.toContain("php artisan migrate")
    expect(src()).not.toContain("RolePermissionSeeder")
  })
  it("fails fast unless the remote laravel/.env carries a JWT_SECRET of at least 32 bytes, and never echoes it", () => {
    const s = src()
    expect(s).toContain("^JWT_SECRET=")
    expect(s).toContain("-ge 32")
    const envCheck = s.indexOf("[ -f .env ]")
    const guard = s.indexOf("secret_len")
    expect(envCheck, ".env existence check").toBeGreaterThan(-1)
    expect(guard).toBeGreaterThan(envCheck)
    expect(guard).toBeLessThan(s.indexOf("composer install"))
    expect(s).toContain("apps/camis-php-oyl/README.md")
    expect(s).not.toMatch(/echo[^\n]*\$\{?secret/)
  })
  it("recreates the rsync-excluded runtime dirs before composer install (first deploy self-heals), after the .env/JWT checks", () => {
    const s = src()
    const mkdir = s.indexOf("mkdir -p bootstrap/cache")
    expect(mkdir).toBeGreaterThan(-1)
    expect(mkdir).toBeGreaterThan(s.indexOf("secret_len"))
    expect(mkdir).toBeLessThan(s.indexOf("composer install"))
    const line = s.split("\n").find((l) => l.includes("mkdir -p bootstrap/cache"))!
    for (const d of ["storage/logs", "storage/framework/cache", "storage/app", "storage/framework/sessions", "storage/framework/views"]) {
      expect(line, d).toContain(d)
    }
  })
  it("bounds the health check with --max-time", () => {
    const curl = src().split("\n").filter((l) => l.includes("curl "))
    expect(curl.length).toBeGreaterThan(0)
    for (const l of curl) expect(l, l).toContain("--max-time 20")
  })
  it("clears the config cache before the schema check (bootstrap/cache is rsync-excluded, so the check would read the previous deploy's cached config)", () => {
    const s = src()
    const clear = s.indexOf("php artisan config:clear")
    const check = s.indexOf("php artisan camis:strapi-schema-check")
    expect(clear).toBeGreaterThan(-1)
    expect(clear).toBeLessThan(check)
  })
  it("is non-interactive: every ssh and rsync -e carries BatchMode=yes; no StrictHostKeyChecking=no", () => {
    const s = src()
    const sshCalls = s.split("\n").filter((l) => /^\s*(ssh|rsync)\b/.test(l) || /\brsync\s+"\$\{RSYNC_FLAGS/.test(l))
    expect(sshCalls.length).toBeGreaterThan(0)
    for (const l of sshCalls) expect(l, l).toMatch(/BatchMode=yes|SSH_OPTS|RSYNC_FLAGS/)
    expect(s).toContain("-o BatchMode=yes")
    expect(s).not.toContain("StrictHostKeyChecking=no")
  })
  it("preflights php/composer in a login shell (DreamHost picks the CLI PHP via ~/.bash_profile), like the remote body", () => {
    expect(src()).toContain("bash -l -c")
    expect(src()).toContain("bash -l -s")
  })
})

// Behavioural preflight: a copy of the script in a throwaway tree (so laravel/artisan and git
// are fakes), with an ssh fake that runs the remote command against a PATH holding only the
// tools the test chooses. The remote `bash` is a shim that drops -l: a real login shell would
// source the host's /etc/profile (macOS path_helper) and find this machine's php/composer.
describe("scripts/dreamhost/publish-api.sh preflight (behavioural)", () => {
  let tmp: string
  afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }) })

  const writeExec = (path: string, body: string) => { writeFileSync(path, body); chmodSync(path, 0o755) }
  const setup = (remoteTools: string[]) => {
    tmp = mkdtempSync(join(tmpdir(), "publish-api-"))
    const script = join(tmp, "scripts", "dreamhost", "publish-api.sh")
    mkdirSync(join(tmp, "scripts", "dreamhost"), { recursive: true })
    copyFileSync(SCRIPT, script)
    mkdirSync(join(tmp, "apps", "camis-php-oyl", "laravel"), { recursive: true })
    writeFileSync(join(tmp, "apps", "camis-php-oyl", "laravel", "artisan"), "")
    const bin = join(tmp, "bin"); const remote = join(tmp, "remote")
    mkdirSync(bin); mkdirSync(remote)
    writeExec(join(bin, "git"), "#!/bin/bash\nprintf 'abc1234\\n'\n")
    writeExec(join(bin, "rsync"), "#!/bin/bash\nexit 0\n")
    writeExec(join(bin, "ssh"), `#!/bin/bash\nPATH="${remote}" exec /bin/bash -c "\${@: -1}"\n`)
    writeExec(join(remote, "bash"), "#!/bin/bash\nargs=()\nfor a in \"$@\"; do [[ $a == -l ]] || args+=(\"$a\"); done\nexec /bin/bash \"${args[@]}\"\n")
    for (const t of remoteTools) writeExec(join(remote, t), "#!/bin/bash\nexit 0\n")
    return spawnSync("bash", [script, "--dry-run"], {
      env: { PATH: `${bin}:${process.env.PATH ?? ""}`, HOME: "/nonexistent", DH_SSH: "x@y", DH_API_ROOT: "camis" },
      encoding: "utf8",
    })
  }

  it("fails when the login shell has php but no composer", () => {
    const res = setup(["php"])
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("php/composer missing")
  })
  it("fails when the login shell has composer but no php", () => {
    const res = setup(["composer"])
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("php/composer missing")
  })
  it("passes the preflight when both are present", () => {
    const res = setup(["php", "composer"])
    expect(res.stderr).not.toContain("php/composer missing")
    expect(res.status, res.stderr).toBe(0)
  })
})

// The food database step: fakes record the remote steps in order (ssh logs which script its stdin
// carried and its remote command; rsync and curl log themselves) without running any of them.
describe("scripts/dreamhost/publish-api.sh oyl-data (behavioural)", () => {
  let tmp: string
  afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }) })

  const writeExec = (path: string, body: string) => { writeFileSync(path, body); chmodSync(path, 0o755) }
  const publish = (args: string[], opts: { status?: string; apiUrl?: boolean } = {}) => {
    tmp = mkdtempSync(join(tmpdir(), "publish-api-data-"))
    const script = join(tmp, "scripts", "dreamhost", "publish-api.sh")
    mkdirSync(join(tmp, "scripts", "dreamhost"), { recursive: true })
    mkdirSync(join(tmp, "scripts", "oyl-data"), { recursive: true })
    copyFileSync(SCRIPT, script)
    for (const f of ["fetch.sh", "release.env"]) copyFileSync(resolve(SCRIPT, "..", "..", "oyl-data", f), join(tmp, "scripts", "oyl-data", f))
    mkdirSync(join(tmp, "apps", "camis-php-oyl", "laravel"), { recursive: true })
    writeFileSync(join(tmp, "apps", "camis-php-oyl", "laravel", "artisan"), "")
    const bin = join(tmp, "bin"); const log = join(tmp, "steps.log")
    mkdirSync(bin)
    writeExec(join(bin, "git"), "#!/bin/bash\nprintf 'abc1234\\n'\n")
    writeExec(join(bin, "rsync"), `#!/bin/bash\nfor a in "$@"; do [[ $a == -n ]] && { echo "rsync-dry" >> '${log}'; exit 0; }; done\necho rsync >> '${log}'\n`)
    writeExec(join(bin, "ssh"), [
      "#!/bin/bash",
      "input=\"$(cat)\"",
      "kind=none",
      "[[ $input == *'oyl-data fetch'* && $input == *'OYL_DATA_TAG='* ]] && kind=fetch",
      "[[ $input == *'camis:strapi-schema-check'* ]] && kind=remote-body",
      `printf 'ssh %s | %s\\n' "$kind" "\${@: -1}" >> '${log}'`,
    ].join("\n"))
    writeExec(join(bin, "curl"), [
      "#!/bin/bash",
      "url=\"${@: -1}\"",
      `echo "curl $url" >> '${log}'`,
      "case \"$url\" in *_health) printf 204 ;; *food-db/status) printf '%s' \"$FAKE_STATUS\" ;; esac",
    ].join("\n"))
    const res = spawnSync("bash", [script, ...args], {
      env: {
        PATH: `${bin}:${process.env.PATH ?? ""}`, HOME: "/nonexistent", DH_SSH: "x@y", DH_API_ROOT: "camis",
        ...(opts.apiUrl === false ? {} : { DH_API_URL: "https://api.test" }),
        FAKE_STATUS: opts.status ?? '{"data":{"available":true,"release":"v2026.11.18"}}',
      },
      encoding: "utf8",
    })
    const steps = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []
    return { res, steps }
  }

  it("downloads the pinned release before the rsync and flips `current` only after the schema check", () => {
    const { res, steps } = publish([])
    expect(res.status, res.stderr).toBe(0)
    const at = (re: RegExp) => steps.findIndex((s) => re.test(s))
    const fetch = at(/^ssh fetch \| .*--dir camis\/oyl-data --no-switch/)
    const rsync = at(/^rsync$/)
    const body = at(/^ssh remote-body/)
    const flip = at(/^ssh fetch \| .*--dir camis\/oyl-data --switch-only/)
    expect([fetch, rsync, body, flip].every((i) => i >= 0), steps.join("\n")).toBe(true)
    expect(fetch).toBeLessThan(rsync)
    expect(rsync).toBeLessThan(body)
    expect(body).toBeLessThan(flip)
    // the remote shell is a login shell (DreamHost's PHP/sqlite tools) reading the piped script
    expect(steps[fetch]).toContain("bash -l -s --")
  })

  it("with DH_API_URL, fails unless /api/food-db/status reports available, pointing at the README", () => {
    const ok = publish([])
    expect(ok.steps).toContain("curl https://api.test/api/food-db/status")
    const off = publish([], { status: '{"data":{"available":false}}' })
    expect(off.res.status).toBe(1)
    expect(off.res.stderr).toContain("food database")
    expect(off.res.stderr).toContain("apps/camis-php-oyl/README.md")
  })

  it("--dry-run runs no remote fetch", () => {
    const { res, steps } = publish(["--dry-run"])
    expect(res.status, res.stderr).toBe(0)
    expect(steps.some((s) => s.startsWith("ssh fetch"))).toBe(false)
    expect(steps).toContain("rsync-dry")
  })
})
