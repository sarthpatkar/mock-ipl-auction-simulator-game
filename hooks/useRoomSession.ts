'use client'

import { useEffect } from 'react'
import { supabaseClient } from '@/lib/supabase'

// Supabase emits INITIAL_SESSION on subscription and can repeat SIGNED_IN
// when a tab regains focus. Only a different identity needs a fresh load.
export function useRoomSession(hydrate: () => Promise<void>) {
  useEffect(() => {
    let lastUser: string | undefined
    let pending: ReturnType<typeof setTimeout> | undefined
    const { data: { subscription } } = supabaseClient.auth.onAuthStateChange((_, session) => {
      const user = session?.user.id
      if (lastUser === user) return
      lastUser = user
      clearTimeout(pending)
      // Leave the auth callback before accessing the session again.
      if (user) pending = setTimeout(() => void hydrate(), 0)
    })

    return () => {
      clearTimeout(pending)
      subscription.unsubscribe()
    }
  }, [hydrate])
}
