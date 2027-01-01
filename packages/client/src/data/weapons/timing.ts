// Mechanical timing only. Audio playback still uses the complete original clips.
// spanMs advances the servo clock, not playback. Preserve the laser's 308 ms alignment.
export const minigunSpinUpMs = 1779
export const servoLoop = 'assets/sounds/servoBed.ogg'
export const reloadDirectory = 'assets/sounds/weapons/reload/'
export const defaultReload = 'reload.ogg'

export type ReloadStep =
  | { pauseMs:number; pitch:number } // servo interval
  | { clip:string; spanMs:number; pitch?:number } // mechanical clip

export const reloadProfiles: Readonly<Record<string,readonly ReloadStep[]>> = {
  'basic.pistol': [
    { pauseMs:30, pitch:0.5 }, // engage
    { clip:'pistol_reload_pt1.ogg', spanMs:309 }, // remove
    { pauseMs:80, pitch:0.5 }, // shift
    { clip:'pistol_reload_pt2.ogg', spanMs:414 }, // insert
    { pauseMs:20, pitch:0.5 } // settle
  ],
  'basic.laser-pistol': [
    { pauseMs:100, pitch:0.5 }, // engage
    { clip:'pistol_reload_pt1.ogg', spanMs:308 }, // remove
    { pauseMs:260, pitch:0.5 }, // shift
    { clip:'pistol_reload_pt2.ogg', spanMs:414 }, // insert
    { pauseMs:40, pitch:0.5 } // settle
  ],
  'basic.shotgun': [
    { pauseMs:80, pitch:0.5 }, // engage
    { clip:'rifle_reload_pt1.ogg', spanMs:526, pitch:-0.25 }, // open
    { pauseMs:280, pitch:0.5 }, // shift
    { clip:'shotgun_reload.ogg', spanMs:524, pitch:-0.25 }, // close
    { pauseMs:80, pitch:0.5 } // settle
  ],
  'basic.assault-rifle': [
    { pauseMs:60, pitch:0.65 }, // engage
    { clip:'rifle_reload_pt1.ogg', spanMs:526 }, // remove
    { pauseMs:160, pitch:0.65 }, // shift
    { clip:'rifle_reload_pt2.ogg', spanMs:1088 }, // insert
    { pauseMs:220, pitch:0.5 }, // cycle
    { clip:'rifle_reload_pt3.ogg', spanMs:731 }, // latch
    { pauseMs:80, pitch:0.5 } // settle
  ],
  'basic.sniper-rifle': [
    { clip:'sniper_reload.ogg', spanMs:0 } // single clip, no subsequent servo interval
  ]
} // reloadProfiles
