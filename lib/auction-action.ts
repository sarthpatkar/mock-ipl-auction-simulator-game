import { supabaseClient } from '@/lib/supabase'
import type { AuctionLiveState } from '@/types'

export async function auctionAction(auction: AuctionLiveState, action: 'bid' | 'skip' | 'finalize' | 'advance', amount?: number) {
  const { data, error } = await supabaseClient.rpc('auction_action', {
    p_session: auction.auction_session_id,
    p_player: auction.current_player_id,
    p_round: auction.round_number ?? 1,
    p_deadline: auction.ends_at,
    p_action: action,
    p_amount: amount ?? null
  }).abortSignal(AbortSignal.timeout(6000))
  if (error || !data) throw new Error(error?.message || 'No response from the auction.')
  return data as { success: boolean; error?: string; refresh?: boolean }
}
