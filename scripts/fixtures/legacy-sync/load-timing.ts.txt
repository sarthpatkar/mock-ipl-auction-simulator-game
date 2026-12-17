// Local User Timing entries only. Never include room IDs, names or bid amounts.
export function startTiming(name: 'room' | 'auction' | 'catalogue' | 'bid') {
  const start = performance.now()
  return () => {
    const label = 'ipl:' + name
    performance.clearMeasures(label)
    performance.measure(label, { start })
  }
}
