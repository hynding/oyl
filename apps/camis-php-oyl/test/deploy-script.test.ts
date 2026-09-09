import { execFileSync, spawnSync } from "node:child_process"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const SCRIPT = resolve(
  __dirname,
  "..",
  "..",
  "..",
  "scripts",
  "deploy-prod.sh",
)

describe("deploy-prod.sh", () => {
  it("parses", () => {
    expect(() => execFileSync("bash", ["-n", SCRIPT])).not.toThrow()
  })
  it("refuses to run without OYL_PROD_SSH and says which keys to set", () => {
    const res = spawnSync("bash", [SCRIPT, "--dry-run"], {
      env: {
        PATH: process.env.PATH ?? "",
        HOME: "/nonexistent",
        OYL_PROD_SSH: "",
      },
      encoding: "utf8",
    })
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("OYL_PROD_SSH")
    expect(res.stderr).toContain("OYL_PROD_APP_ROOT")
  })
  it("rejects unknown arguments", () => {
    const res = spawnSync("bash", [SCRIPT, "--yolo"], {
      env: { PATH: process.env.PATH ?? "", OYL_PROD_SSH: "x@y" },
      encoding: "utf8",
    })
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("unknown argument")
  })
})
