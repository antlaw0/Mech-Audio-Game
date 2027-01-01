/** A rotating update slice is never authoritative for emitter lifetime. */
export function pruneEnemyAudio(
  runtimes: Map<string, { dispose(): void } /* disposable runtime */>,
  roster: readonly { id: string } /* audible enemy */[]
): void {
  const present = new Set(roster.map(enemy => enemy.id))
  for (const [id, runtime] of runtimes) {
    if (present.has(id)) continue
    runtime.dispose()
    runtimes.delete(id)
  } // end stale emitter cleanup
} // end pruneEnemyAudio
