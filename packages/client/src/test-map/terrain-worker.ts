import { createTerrainSource } from './scene-layout.js'

const read = createTerrainSource()
self.onmessage = (event: MessageEvent<string[]>) => {
  self.postMessage(event.data.map(read))
} // end background generation
