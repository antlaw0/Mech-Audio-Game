import * as THREE from 'three'

// One draw for a moving population. Reuse buffers until capacity actually grows.
export function dynamicBatch(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material) {
  let mesh = new THREE.InstancedMesh(geometry, material, 8)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.visible = false
  scene.add(mesh)
  let used = 0
  const color = new THREE.Color()
  return {
    begin(limit: number) {
      used = 0
      if (limit <= mesh.instanceMatrix.count) return
      mesh.removeFromParent()
      mesh.dispose()
      mesh = new THREE.InstancedMesh(geometry, material, 2 ** Math.ceil(Math.log2(limit)))
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      scene.add(mesh)
    }, // end begin
    push(matrix: THREE.Matrix4, tint?: number) {
      mesh.setMatrixAt(used, matrix)
      if (tint !== undefined) mesh.setColorAt(used, color.setHex(tint))
      used++
    }, // end push
    finish() {
      mesh.visible = used > 0
      mesh.count = used
      if (!used) return
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      mesh.computeBoundingSphere()
    } // end finish
  } // end batch
} // end dynamicBatch
