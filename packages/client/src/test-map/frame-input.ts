import type { InputState } from './types.js'

export function consumeUpdateFrameInput(input: InputState): InputState {
  const frameInput = { ...input }
  input.jumpPending = false
  input.flightTogglePending = false
  input.boostTogglePending = false
  return frameInput
} // end function consumeUpdateFrameInput
