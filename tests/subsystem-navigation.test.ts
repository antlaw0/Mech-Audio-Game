import test from 'node:test'
import assert from 'node:assert/strict'
import { navigateSubsystem, describeSelection } /* navigation */ from '../packages/client/src/test-map/subsystem-navigation.js'
import { getExposedSubsystems } /* layout */ from '../packages/client/src/test-map/target-layout.js'

test('first direction selects a spatial neighbor and every exposed node is reachable', () => {
  const layouts = [
    ['HumanoidMech', 'Head', 'LeftArm', 'RightArm'],
    ['Tank', 'Turret', 'LeftTrack', 'RightTrack'],
    ['Helicopter', 'MainRotor', 'LeftWing', 'RightWing'],
    ['APC', 'Turret', 'LeftWheel', 'RightWheel'],
    ['Drone', 'SensorArray', 'LeftRotor', 'RightRotor']
  ] as const
  for (const [layoutId, up, left, right] of layouts) {
    const entity = { layoutId } // end layout fixture
    assert.equal(navigateSubsystem(entity, null, 'up'), up)
    assert.equal(navigateSubsystem(entity, null, 'left'), left)
    assert.equal(navigateSubsystem(entity, null, 'right'), right)
    assert.equal(navigateSubsystem(entity, left, 'general'), null)
    const reached = new Set<string | null>([null])
    for (const node of reached) {
      for (const direction of ['left', 'right', 'up', 'down'] as const) {
        reached.add(navigateSubsystem(entity, node, direction))
      } // end directions
    } // end traversal
    assert.deepEqual([...reached].filter(Boolean).sort(), getExposedSubsystems(entity).map(n => n.nodeId).sort())
  } // end layouts
} // end reachability test
)

test('edges stay put and unavailable parts fall back without exposing internals', () => {
  const tank = { layoutId: 'Tank' } /* tank */ as const
  assert.equal(navigateSubsystem(tank, 'Turret', 'up'), 'Turret')
  assert.equal(navigateSubsystem(tank, 'Chassis', 'down'), 'Chassis')
  assert.equal(navigateSubsystem(tank, 'Engine', 'up'), 'Chassis')
  assert.equal(navigateSubsystem(tank, 'Turret', 'left', new Set(['Turret'])), 'Chassis')
  assert.equal(navigateSubsystem(tank, 'Chassis', 'up', new Set(['Turret'])), 'Chassis')
  assert.equal(navigateSubsystem(tank, 'invalid', 'up'), null)
  assert.equal(describeSelection('LeftTrack', { health: 37, maxHealth: 100 } /* enemy */), 'Left Track. Enemy health 37 percent.')
} // end unavailable nodes
)
