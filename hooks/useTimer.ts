'use client'

import { useEffect, useRef, useState } from 'react'

export function useTimer(endsAt: string | null, onExpire?: (endsAt: string) => void, clockOffset = 0) {
  const [remaining, setRemaining] = useState(0)
  const expiredRef = useRef<string | null>(null)
  const callback = useRef(onExpire)
  useEffect(() => { callback.current = onExpire }, [onExpire])

  useEffect(() => {
    if (!endsAt) {
      setRemaining(0)
      return
    }

    const deadline = Date.parse(endsAt) - clockOffset
    if (!Number.isFinite(deadline)) {
      setRemaining(0)
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const syncRemaining = () => {
      const diff = deadline - Date.now()
      const seconds = Math.max(0, Math.ceil(diff / 1000))
      setRemaining(seconds)

      if (seconds === 0 && expiredRef.current !== endsAt) {
        expiredRef.current = endsAt
        callback.current?.(endsAt)
      }

      // Align with the next visible second and correct for background tab throttling.
      if (seconds > 0) timer = setTimeout(syncRemaining, Math.max(1, diff - (seconds - 1) * 1000))
    }

    syncRemaining()

    return () => clearTimeout(timer)
  }, [endsAt, clockOffset])

  return {
    remaining,
    isWarning: remaining <= 5 && remaining > 0,
    isDanger: remaining <= 3 && remaining > 0
  }
}
