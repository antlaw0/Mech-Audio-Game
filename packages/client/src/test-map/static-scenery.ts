import * as THREE from 'three'

/** Only for fixed walls and scenery under the identity scene root. */
export class StaticScenery extends THREE.Group {
  private baked = false

  override updateMatrixWorld(force?: boolean): void {
    if (this.baked) return
    super.updateMatrixWorld(force)
    this.baked = true
  } // end one-time world transform
} // end StaticScenery
