interface ClipEvent {
  player: { start:(when:number) => unknown } // seconds in the same audio context
  startMs: number
} // ClipEvent

export function scheduleReloadClips(start:number, clips:readonly ClipEvent[]):void {
  for (const clip of clips) clip.player.start(start + clip.startMs / 1000)
} // scheduleReloadClips

// The game clock still owns rounds and damage. This state only supervises the loop voice.
export function createLoopSchedule() {
  let nextCheck = Infinity
  return {
    get scheduled():boolean {
      return nextCheck !== Infinity
    }, // scheduled
    arm(start:number, spinSeconds:number):number {
      nextCheck = start + spinSeconds
      return nextCheck
    }, // arm
    recover(now:number, playing:boolean):boolean {
      if (now < nextCheck || playing) return false
      nextCheck = now + 0.5
      return true
    }, // recover
    cancel():boolean {
      const scheduled = nextCheck !== Infinity
      nextCheck = Infinity
      return scheduled
    } // cancel
  } // loop supervisor
} // createLoopSchedule
