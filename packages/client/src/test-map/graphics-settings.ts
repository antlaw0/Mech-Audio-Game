export const graphicsModes = ['audio', 'minimal', 'low', 'standard', 'enhanced'] as const
export type GraphicsMode = typeof graphicsModes[number]
export type VisualMode = Exclude<GraphicsMode, 'audio'>
const key = 'mech.graphics.mode.v1'

export function isGraphicsMode(value: unknown): value is GraphicsMode {
  return graphicsModes.some(mode => value === mode)
} // end isGraphicsMode

export function readGraphicsMode(): GraphicsMode {
  try {
    const value = localStorage.getItem(key)
    if (isGraphicsMode(value)) return value
  } catch { // storage unavailable
    return 'standard'
  } // end storage
  return 'standard'
} // end readGraphicsMode

export function saveGraphicsMode(mode: GraphicsMode): boolean {
  try {
    localStorage.setItem(key, mode)
    return true
  } catch { // storage unavailable
    return false
  } // end storage
} // end saveGraphicsMode

// Only the WebGL backing buffer is scaled. HUD, focus target and projection stay in CSS pixels.
export function renderScale(mode: VisualMode, width: number, height: number, dpr: number): number {
  const pixels = Math.max(1, width * height)
  if (mode === 'minimal') return Math.min(0.55, Math.sqrt(640 * 360 / pixels))
  if (mode === 'low') return Math.min(0.8, Math.sqrt(1280 * 720 / pixels))
  if (mode === 'standard') return Math.min(1, Math.sqrt(1920 * 1080 / pixels))
  return Math.min(2, Math.max(1, dpr || 1), Math.sqrt(3840 * 2160 / pixels))
} // end renderScale
