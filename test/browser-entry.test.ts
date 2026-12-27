import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { describe, it } from 'node:test'

type MockRuntimeState = {
  runtime: EventTarget
  readyCalled: boolean
  resolveReady: () => void
  init: { loadModule: (moduleUrl: string, exportName: string) => Promise<unknown> } | undefined
}

const mockStateKey = Symbol.for('on-deck.test.browserEntryMockState')

describe('browser entry', () => {
  it('listens for runtime error events and awaits ready()', async () => {
    let resolveReady!: () => void
    let readyPromise = new Promise<void>((resolve) => {
      resolveReady = resolve
    })
    let state: MockRuntimeState = {
      runtime: new EventTarget(),
      readyCalled: false,
      resolveReady,
      init: undefined,
    }
    ;(globalThis as Record<symbol, unknown>)[mockStateKey] = {
      ...state,
      get readyCalled() {
        return state.readyCalled
      },
      set readyCalled(value: boolean) {
        state.readyCalled = value
      },
      get init() {
        return state.init
      },
      set init(value: MockRuntimeState['init']) {
        state.init = value
      },
      readyPromise,
    }

    let mockModuleUrl = `data:text/javascript,${encodeURIComponent(`
      const s = globalThis[Symbol.for('on-deck.test.browserEntryMockState')];
      export function run(init) {
        s.init = init;
        return Object.assign(s.runtime, {
          ready() {
            s.readyCalled = true;
            return s.readyPromise;
          },
          flush() {},
          dispose() {},
        });
      }
    `)}`

    let entryUrl = new URL('../app/browser/entry.ts', import.meta.url)
    let targetSpecifier = `${entryUrl.href}?t=${Date.now()}`

    let hooks = registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === 'remix/component' && context.parentURL === targetSpecifier) {
          return { url: mockModuleUrl, shortCircuit: true }
        }
        return nextResolve(specifier, context)
      },
    })

    let errors: unknown[][] = []
    let originalConsoleError = console.error
    console.error = (...args: unknown[]) => {
      errors.push(args)
    }

    try {
      let settled = false
      let loading = import(targetSpecifier).then(() => {
        settled = true
      })

      await new Promise((resolve) => setTimeout(resolve, 25))
      assert.equal(state.readyCalled, true, 'entry.ts should call app.ready()')
      assert.equal(settled, false, 'entry.ts should await app.ready() before finishing')

      let boom = new Error('hydration failed')
      let event = Object.assign(new Event('error'), { error: boom })
      state.runtime.dispatchEvent(event)

      assert.deepEqual(errors, [['Component error:', boom]])

      state.resolveReady()
      await loading
      assert.equal(settled, true)
    } finally {
      console.error = originalConsoleError
      hooks.deregister()
      delete (globalThis as Record<symbol, unknown>)[mockStateKey]
      state.resolveReady()
    }
  })
})
