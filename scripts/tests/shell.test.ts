// Runs the agent loop's shell tests (scripts/tests/*-test.sh) with bash. They need bash, jq and GNU date/touch, so
// they are skipped where bash or jq is missing rather than failing npm test on a bare machine.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const has = (command: string) => spawnSync('bash', ['-c', `command -v ${command}`]).status === 0
const missing = ['bash', 'jq'].find((command) => !has(command))
const scripts = readdirSync(here)
  .filter((name) => name.endsWith('-test.sh'))
  .sort()

for (const script of scripts) {
  test(script, { skip: missing && `${missing} is not installed` }, () => {
    const run = spawnSync('bash', [join(here, script)], { encoding: 'utf8' })
    assert.equal(run.status, 0, `${script} failed:\n${run.stdout}${run.stderr}`)
  })
}
