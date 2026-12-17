import { useEffect } from 'react'
import { auctionAction } from '@/lib/auction-action'
import type { AuctionLiveState, RoomParticipant } from '@/types'

export function useAuctionTransitions(
  auction: AuctionLiveState | null,
  participants: RoomParticipant[],
  userId: string | null,
  hostId: string | undefined,
  offset: number,
  stale: boolean,
  refetch: () => Promise<void>
) {
  // The host gets the first attempt. Other seats take over in join order.
  const seat = userId === hostId ? 0 : 1 + participants.filter(p => p.user_id !== hostId).findIndex(p => p.user_id === userId)
  const eligible = participants.some(p => p.user_id === userId)
  useEffect(() => {
    if (!eligible || stale || !auction?.current_player_id) return
    const resolved = auction.status === 'sold' || auction.status === 'unsold'
    if (!resolved && (auction.status !== 'live' || !auction.ends_at)) return
    const due = resolved ? 2000 : Math.max(0, Date.parse(auction.ends_at!) - Date.now() - offset) + 100
    let active = true
    let watchdog: ReturnType<typeof setTimeout> | undefined
    const timer = setTimeout(async () => {
      try {
        const result = await auctionAction(auction, resolved ? 'advance' : 'finalize')
        if (!active) return
        // Confirm by Realtime. Recover if the response arrived but the event did not.
        watchdog = setTimeout(() => void refetch(), result.success ? 1500 : 700)
      } catch {
        if (active) void refetch()
      }
    }, due + seat * 450)
    return () => {
      active = false
      clearTimeout(timer)
      clearTimeout(watchdog)
    }
  }, [auction, eligible, offset, refetch, seat, stale])
}
