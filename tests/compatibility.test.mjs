import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(await readFile(root + 'package.json', 'utf8'))
const readme = await readFile(root + 'README.md', 'utf8')

test('DSH compatibility is declared with the standard top-level engines.dsh field', () => {
  assert.equal(typeof manifest.engines?.dsh, 'string')
  assert.match(manifest.engines.dsh, />=0\.3\.0-rc\.1 <0\.4\.0-0/)
  assert.match(manifest.engines.dsh, />=0\.4\.0-rc\.1 <0\.5\.0-0/)
  assert.equal(manifest.dsh?.engines, undefined, 'legacy nested dsh.engines is ignored by DSH 0.4')
  assert.equal(manifest.dsh?.manifestVersion, undefined)
})

test('DSH 0.4 is listed both in the compatibility notes and the current version history', () => {
  assert.match(readme, /0\.4\.0-rc\.1/)
  assert.match(readme, new RegExp('当前版本 `' + manifest.version.replaceAll('.', '\\.') + '`'))
  assert.match(manifest.version, /^0\.3\.\d+$/)
})
