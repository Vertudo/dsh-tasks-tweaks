/**
 * Plugin-card test: the Harness scans every `locale/*.json` and reads `meta`
 * from it, and a declared detail document that does not exist is an error, not
 * a README fallback. Both failures break the card at install time, so they are
 * checked here rather than in the browser.
 */

import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

const LOCALES = new URL('../locale/', import.meta.url)
const ROOT = new URL('../', import.meta.url)

test('every locale of the plugin card is complete', () => {
  const files = readdirSync(LOCALES).filter(name => name.endsWith('.json')).sort()
  assert.deepEqual(files, ['en.json', 'ru.json', 'zh.json'])
  for (const file of files) {
    const { meta } = JSON.parse(readFileSync(new URL(file, LOCALES), 'utf8'))
    assert.ok(meta?.title, `${file}: meta.title`)
    assert.ok(meta?.description, `${file}: meta.description`)
    if (meta.detail === undefined) continue
    assert.match(meta.detail, /\.(md|markdown)$/, `${file}: meta.detail must end in .md`)
    assert.ok(existsSync(new URL(meta.detail, ROOT)), `${file}: declared ${meta.detail} is missing`)
  }
})
