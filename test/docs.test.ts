import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

// README.md and AGENTS.md point at the files that hold each fact rather than
// repeating them. What they still name — a script, a path, a variable, the CI
// job the ruleset requires — is checked here against the file that defines it,
// so a rename that leaves the docs behind fails the suite instead of misleading
// the next reader, person or agent.

const root = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

function parse(markdown: string) {
  const prose = markdown.replace(/```[\s\S]*?```/g, '')
  return {
    all: markdown,
    fenced: [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]).join('\n'),
    inline: [...prose.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]),
  }
}

const readme = parse(read('README.md'))
const agents = parse(read('AGENTS.md'))

const scripts = Object.keys((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts)

function namedScripts(markdown: string): string[] {
  return [
    ...[...markdown.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]),
    ...[...markdown.matchAll(/npm (test|start)\b/g)].map((m) => m[1]),
  ]
}

function assertScriptsExist(markdown: string) {
  const named = namedScripts(markdown)
  assert.ok(named.length > 0)
  for (const script of named) assert.ok(scripts.includes(script), `npm run ${script}`)
}

function assertPathsExist(paths: string[]) {
  assert.ok(paths.length > 0)
  for (const path of paths) {
    if (existsSync(new URL(path, root))) continue
    assert.doesNotThrow(() => import.meta.resolve(path), `${path} is neither a file nor a package`)
  }
}

describe('README.md', () => {
  it('names only scripts package.json defines', () => assertScriptsExist(readme.all))

  // A token with a slash or a dot is a path in this repo or a package
  // specifier; anything with a placeholder or a wildcard is neither.
  it('names only files and packages that exist', () => {
    assertPathsExist(
      readme.inline.filter(
        (token) => /^[\w./-]+$/.test(token) && /[./]/.test(token) && !/^\.?\w*\.$/.test(token),
      ),
    )
  })

  it('names only variables .env.example declares', () => {
    const declared = new Set([...read('.env.example').matchAll(/^([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]))
    const named = readme.inline.filter((token) => /^[A-Z][A-Z0-9_]+$/.test(token))
    assert.ok(named.length > 0)
    for (const name of named) assert.ok(declared.has(name), name)
  })

  it('describes the deploy it names', () => {
    assert.match(read('fly.toml'), /^\s*release_command = /m)
    assert.ok((JSON.parse(read('package.json')) as { engines?: { node?: string } }).engines?.node)
  })
})

describe('AGENTS.md', () => {
  it('names only scripts package.json defines', () => assertScriptsExist(agents.all))

  // Only paths from the repo root: the guide also names paths relative to the
  // directory it is describing, and URL segments, which aren't files.
  it('names only files that exist', () => {
    // Named as directories not to create.
    const counterexamples = new Set(['app/lib/', 'app/utils/', 'app/components/'])
    assertPathsExist(
      agents.inline.filter(
        (token) =>
          /^[\w./-]+$/.test(token) &&
          /^(app|test|scripts|db|public|\.github|\.agents)\//.test(token) &&
          !counterexamples.has(token),
      ),
    )
  })
})

// The definition of done both docs give is CI's verify job; each step they
// list has to be one it runs.
describe('CI', () => {
  const ci = read('.github/workflows/ci.yml')

  it('has the verify job the ruleset requires, and deploys only after it', () => {
    assert.match(ci, /^ {2}verify:$/m)
    assert.match(ci, /^ {2}deploy:\n {4}needs: verify$/m)
  })

  it('runs every step the docs list before a push', () => {
    const listed = new Set([...namedScripts(readme.fenced), ...namedScripts(agents.fenced)])
    for (const script of listed) {
      if (['dev', 'start', 'db:up', 'db:migrate'].includes(script)) continue
      // Locally `format` writes; CI checks.
      const step =
        script === 'format' ? 'npm run format:check' : script === 'test' ? 'npm test' : `npm run ${script}`
      assert.match(ci, new RegExp(`run: ${step}$`, 'm'), script)
    }
  })
})
