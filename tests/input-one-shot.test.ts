import { setControlBinding } /* remapping */ from '../packages/client/src/test-map/controls.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { consumeUpdateFrameInput } from '../packages/client/src/test-map/frame-input.js'
import { bindInput } from '../packages/client/src/test-map/input.js'
import { createInputState } from '../packages/client/src/test-map/player-state.js'
import type { AudioController } from '../packages/client/src/test-map/types.js'

type KeyboardListener = (event: KeyboardEvent) => void | Promise<void>

class FakeElement {
  isContentEditable = false
} // end class FakeElement

class FakeHtmlElement extends FakeElement {
} // end class FakeHtmlElement

class FakeInputElement extends FakeHtmlElement {
} // end class FakeInputElement

class FakeTextAreaElement extends FakeHtmlElement {
} // end class FakeTextAreaElement

class FakeSelectElement extends FakeHtmlElement {
} // end class FakeSelectElement

class FakeDocument {
  activeElement: FakeElement | null = null
  private readonly listeners = new Map<string, KeyboardListener[]>()

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (typeof listener !== 'function') {
      return
    } // end if listener object is unsupported by this test document
    const listeners = this.listeners.get(type) ?? []
    listeners.push(listener as KeyboardListener)
    this.listeners.set(type, listeners)
  } // end method addEventListener

  async dispatchKeyboard(type: 'keydown' | 'keyup', code: string, repeat = false): Promise<void> {
    const event = {
      code,
      repeat,
      target: this.activeElement,
      composedPath: () => this.activeElement ? [this.activeElement] : [],
      preventDefault: () => undefined
    } as unknown as KeyboardEvent
    for (const listener of this.listeners.get(type) ?? []) {
      await listener(event)
    } // end for each keyboard listener
  } // end method dispatchKeyboard
} // end class FakeDocument

const installFakeDom = (): { document: FakeDocument; restore: () => void } => {
  const globals = globalThis as unknown as Record<string, unknown>
  const previous = {
    document: globals.document,
    Element: globals.Element,
    HTMLElement: globals.HTMLElement,
    HTMLInputElement: globals.HTMLInputElement,
    HTMLTextAreaElement: globals.HTMLTextAreaElement,
    HTMLSelectElement: globals.HTMLSelectElement
  }
  const document = new FakeDocument()
  globals.document = document
  globals.Element = FakeElement
  globals.HTMLElement = FakeHtmlElement
  globals.HTMLInputElement = FakeInputElement
  globals.HTMLTextAreaElement = FakeTextAreaElement
  globals.HTMLSelectElement = FakeSelectElement
  return {
    document,
    restore: () => {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete globals[key]
        } else {
          globals[key] = value
        } // end if restoring or removing global
      } // end for each saved global
    }
  }
} // end function installFakeDom

const bindTestInput = (document: FakeDocument) => {
  const input = createInputState()
  const audio = { ensureAudio: async () => undefined } as AudioController
  bindInput(input, audio)
  return { input, document }
} // end function bindTestInput

test('Space press and release remains queued exactly once until the frame consumes it', async () => {
  const dom = installFakeDom()
  try {
    const { input, document } = bindTestInput(dom.document)
    await document.dispatchKeyboard('keydown', 'Space')
    await document.dispatchKeyboard('keydown', 'Space', true)
    await document.dispatchKeyboard('keyup', 'Space')

    assert.equal(input.jumpPending, true)
    assert.equal(consumeUpdateFrameInput(input).jumpPending, true)
    assert.equal(consumeUpdateFrameInput(input).jumpPending, false)
  } finally {
    dom.restore()
  } // end try restoring fake DOM
} // end test Space one-shot lifetime
)

test('held Space and repeated keydown events do not queue another jump after consumption', async () => {
  const dom = installFakeDom()
  try {
    const { input, document } = bindTestInput(dom.document)
    await document.dispatchKeyboard('keydown', 'Space')
    consumeUpdateFrameInput(input)
    await document.dispatchKeyboard('keydown', 'Space', true)

    assert.equal(input.jumpPending, false)

    await document.dispatchKeyboard('keyup', 'Space')
    await document.dispatchKeyboard('keydown', 'Space')
    assert.equal(input.jumpPending, true)
  } finally {
    dom.restore()
  } // end try restoring fake DOM
} // end test held and repeated Space input
)

test('flight toggle survives key release and editable fields protect gameplay input', async () => {
  const dom = installFakeDom()
  try {
    const { input, document } = bindTestInput(dom.document)
    await document.dispatchKeyboard('keydown', 'KeyF')
    await document.dispatchKeyboard('keyup', 'KeyF')
    assert.equal(input.flightTogglePending, true)

    consumeUpdateFrameInput(input)
    document.activeElement = new FakeInputElement()
    await document.dispatchKeyboard('keydown', 'Space')
    await document.dispatchKeyboard('keydown', 'KeyF')
    assert.equal(input.jumpPending, false)
    assert.equal(input.flightTogglePending, false)
  } finally {
    dom.restore()
  } // end try restoring fake DOM
} // end test flight release and editable focus protection
)

test('keypad lock and weapon taps survive release and ignore repeats and typing', async () => {
  const dom = installFakeDom()
  try {
    const input = bindTestInput(dom.document).input
    const slots = [
      ['Numpad1', 'LeftHand'], ['Numpad3', 'RightHand'],
      ['Numpad7', 'ShoulderLeft'], ['Numpad9', 'ShoulderRight'],
      ['Numpad5', null]
    ] as const
    for (const [code, slot] of slots) {
      dom.document.activeElement = new FakeInputElement()
      await dom.document.dispatchKeyboard('keydown', code)
      await dom.document.dispatchKeyboard('keyup', code)
      assert.equal(input.selectedWeaponSlot, null)
      assert.equal(input.targetLockTogglePending, false)
      dom.document.activeElement = null
      await dom.document.dispatchKeyboard('keydown', code)
      await dom.document.dispatchKeyboard('keyup', code)
      assert.equal(input.selectedWeaponSlot, slot, code)
      assert.equal(input.targetLockTogglePending, code === 'Numpad5', code)
      assert.equal(input.pitchResetPending, false)
      input.selectedWeaponSlot = null
      input.targetLockTogglePending = false
      await dom.document.dispatchKeyboard('keydown', code, true)
      assert.equal(input.selectedWeaponSlot, null)
      assert.equal(input.targetLockTogglePending, false)
    } // end for each keypad action
  } /* end keypad checks */ finally {
    dom.restore()
  } // end DOM cleanup
} // end keypad regression
)

test('reload queues synchronously before audio initialization and ignores repeat', async () => {
  const dom = installFakeDom()
  try {
    const input = bindTestInput(dom.document).input
    const press = dom.document.dispatchKeyboard('keydown', 'Tab')
    assert.equal(input.reloadPending, true)
    await press
    input.reloadPending = false
    await dom.document.dispatchKeyboard('keydown', 'Tab', true)
    assert.equal(input.reloadPending, false)
  } /* end reload assertions */ finally {
    dom.restore()
  } // end DOM cleanup
} // end reload input regression
)

test('locked aim taps are ordered, rebindable and isolated from manual rotation and fire', async () => {
  const dom = installFakeDom()
  const input = createInputState()
  const commands: string[] = []
  let locked = true
  let blocked = false
  try {
    const audio = { ensureAudio: async () => undefined } /* test audio */ as AudioController
    bindInput(input, audio, () => blocked, () => false, command => {
      if (locked) commands.push(command)
      return locked
    }) // end lock handler
    const key = dom.document.dispatchKeyboard.bind(dom.document)
    for (const code of ['Numpad4', 'Numpad8', 'Numpad6', 'Numpad2', 'Digit5']) {
      await key('keydown', code)
      await key('keydown', code, true)
      assert.ok(!input.turnLeft && !input.turnRight && !input.lookUp && !input.lookDown && !input.pitchResetPending)
      await key('keyup', code)
    } // end quick taps
    blocked = true
    await key('keydown', 'Numpad4')
    blocked = false
    dom.document.activeElement = new FakeInputElement()
    await key('keydown', 'Numpad8')
    dom.document.activeElement = null
    setControlBinding('lookUp', 'KeyY')
    await key('keydown', 'Numpad0')
    await key('keydown', 'KeyY')
    assert.equal(input.fireHeld, true)
    assert.deepEqual(commands, ['left', 'up', 'right', 'down', 'general', 'up'])
    locked = false
    await key('keydown', 'KeyY', true)
    assert.equal(input.lookUp, false)
    await key('keyup', 'KeyY')
    await key('keydown', 'KeyY')
    assert.equal(input.lookUp, true)
    await key('keydown', 'Numpad2')
    assert.equal(input.pitchResetPending, true)
    dom.document.activeElement = null
    await key('keydown', 'Numpad4')
    dom.document.activeElement = new FakeInputElement()
    await key('keyup', 'Numpad4')
    assert.equal(input.turnLeft, false)
  } /* end keyboard simulation */ finally {
    setControlBinding('lookUp', 'Numpad8')
    dom.restore()
  } // end restore
} // end locked input regression
)
