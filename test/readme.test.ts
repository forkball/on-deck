import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

// The README points at the files that hold each fact rather than repeating
// them. What it still names — a script, a path, a variable, the CI job the
// ruleset requires — is checked here against the file that defines it, so a
// rename that leaves the README behind fails the suite instead of misleading
// the next reader.

const root = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

const readme = read('README.md')
const fenced = [...readme.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]).join('\n')
const prose = readme.replace(/```[\s\S]*?```/g, '')
const inline = [...prose.matchAll(/`([^`\n]+)`/g)].map((m) => m[1])

const scripts = Object.keys((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts)

describe('README', () => {
  it('names only scripts package.json defines', () => {
    const named = [
      ...[...readme.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]),
      ...[...readme.matchAll(/npm (test|start)\b/g)].map((m) => m[1]),
    ]
    assert.ok(named.length > 0)
    for (const script of named) assert.ok(scripts.includes(script), `npm run ${script}`)
  })

  // A token with a slash or a dot is a path in this repo or a package
  // specifier; anything with a placeholder or a wildcard is neither.
  it('names only files and packages that exist', () => {
    const paths = inline.filter(
      (token) => /^[\w./-]+$/.test(token) && /[./]/.test(token) && !/^\.?\w*\.$/.test(token),
    )
    assert.ok(paths.length > 0)
    for (const path of paths) {
      if (existsSync(new URL(path, root))) continue
      assert.doesNotThrow(() => import.meta.resolve(path), `${path} is neither a file nor a package`)
    }
  })

  it('names only variables .env.example declares', () => {
    const declared = new Set([...read('.env.example').matchAll(/^([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]))
    const named = inline.filter((token) => /^[A-Z][A-Z0-9_]+$/.test(token))
    assert.ok(named.length > 0)
    for (const name of named) assert.ok(declared.has(name), name)
  })

  it('describes the CI it names', () => {
    const ci = read('.github/workflows/ci.yml')
    assert.match(ci, /^ {2}verify:$/m, 'the job the ruleset requires is called verify')
    assert.match(ci, /^ {2}deploy:\n {4}needs: verify$/m, 'deploy waits on verify')
    // Every step listed under "Before you push" is one CI runs.
    for (const script of [...fenced.matchAll(/npm run (lint|typecheck)\b/g)].map((m) => m[1])) {
      assert.match(ci, new RegExp(`run: npm run ${script}$`, 'm'), script)
    }
    assert.match(ci, /run: npm run format:check$/m)
    assert.match(ci, /run: npm test$/m)
  })

  it('describes the deploy it names', () => {
    assert.match(read('fly.toml'), /^\s*release_command = /m)
    assert.ok((JSON.parse(read('package.json')) as { engines?: { node?: string } }).engines?.node)
  })
})
