'use client'

import { startTiming } from '@/lib/load-timing'
import { useMemo, useRef, useState } from 'react'
import { AuctionReactions } from '@/components/auction/AuctionReactions'
import { getBidIncrements, formatPrice } from '@/lib/auction-helpers'
import { MATCH_AUCTION_MODE, MATCH_QUICK_BID_INCREMENTS } from '@/lib/match-auction'
import { auctionAction } from '@/lib/auction-action'
import { AuctionLiveState, AuctionMode } from '@/types'

type Props = {
  auction: AuctionLiveState
  stale: boolean
  onRefetch: () => void | Promise<void>
  auctionMode?: AuctionMode
  currentPrice: number
  hasHighestBid: boolean
  budgetRemaining: number
  squadCount: number
  squadLimit: number
  isPaused: boolean
  isExpired: boolean
  skipped: boolean
  isHighestBidder: boolean
  skipCount: number
  activeCount: number
}

type ActionState = {
  tone: 'neutral' | 'success' | 'error'
  text: string
} | null

export function BidActions({
  auction,
  stale,
  onRefetch,
  auctionMode = 'full_auction',
  currentPrice,
  hasHighestBid,
  budgetRemaining,
  squadCount,
  squadLimit,
  isPaused,
  isExpired,
  skipped,
  isHighestBidder,
  skipCount,
  activeCount
}: Props) {
  const [loadingAction, setLoadingAction] = useState<'bid' | 'skip' | null>(null)
  const [message, setMessage] = useState<ActionState>(null)
  const skipStackRef = useRef<HTMLDivElement | null>(null)
  const matchReactionAnchorRef = useRef<HTMLButtonElement | null>(null)
  const isOpeningBid = !hasHighestBid
  const increments =
    isOpeningBid
      ? [{ label: 'Base', amount: 0 }]
      : auctionMode === MATCH_AUCTION_MODE
        ? [...MATCH_QUICK_BID_INCREMENTS]
        : getBidIncrements(currentPrice)
  const hasInsufficientBudget = isOpeningBid ? budgetRemaining < currentPrice : budgetRemaining <= currentPrice

  const busy = useRef(false)
  const blocked = stale || auction.status !== 'live' || !auction.current_player_id || !auction.ends_at
  const disabled = blocked || isPaused || isExpired || isHighestBidder || squadCount >= squadLimit || hasInsufficientBudget
  const disabledReason = useMemo(() => {
    if (stale) return 'Syncing the auction. Bidding will resume when connected.'
    if (isPaused) return 'Host has paused the auction.'
    if (blocked) return 'Waiting for the next player.'
    if (isExpired) return 'Timer expired. Waiting for result.'
    if (isHighestBidder) return 'You already hold the highest confirmed bid.'
    if (squadCount >= squadLimit) return 'Your squad limit is full.'
    if (hasInsufficientBudget) return isOpeningBid ? 'Available budget is below the current price.' : 'Available budget must exceed the current price.'
    if (skipped) return `Pass recorded · ${skipCount}/${activeCount} franchises skipped`
    return 'Place a bid or skip this player.'
  }, [stale, blocked, activeCount, hasInsufficientBudget, isExpired, isHighestBidder, isOpeningBid, isPaused, skipCount, skipped, squadCount, squadLimit])

  const submit = async (action: 'bid' | 'skip', delta = 0) => {
    if (busy.current || blocked || isExpired || isHighestBidder) return
    if (action === 'skip' ? skipped : disabled || currentPrice + delta > budgetRemaining) return
    busy.current = true
    setLoadingAction(action)
    setMessage(null)
    const finishTiming = action === 'bid' ? startTiming('bid') : null
    try {
      const result = await auctionAction(auction, action, action === 'bid' ? currentPrice + delta : undefined)
      if (!result.success) {
        setMessage({ tone: 'error', text: result.error || 'Action rejected.' })
        if (result.refresh) void onRefetch()
      } else {
        setMessage({ tone: 'success', text: action === 'bid' ? 'Bid placed.' : 'Pass recorded.' })
      }
    } catch {
      setMessage({ tone: 'error', text: 'Confirmation lost. Checking the latest bid before you retry.' })
      void onRefetch()
    } finally {
      finishTiming?.()
      busy.current = false
      setLoadingAction(null)
    }
  }

  return (
    <section
      className={`card auction-action-card ${auctionMode === MATCH_AUCTION_MODE ? 'is-match-auction' : ''} ${isOpeningBid ? 'is-opening-bid' : ''}`}
      aria-label="Auction actions"
    >
      <div className="auction-action-head">
        <div className="auction-action-copy">
          <span className="status-label">Action bar</span>
          <p className="auction-action-caption">{disabledReason}</p>
        </div>
        <div className="auction-action-budget">
          <span className="status-label">Budget left</span>
          <strong>{formatPrice(budgetRemaining)}</strong>
        </div>
      </div>

      <div className="auction-action-body">
        <div className="auction-bid-buttons">
          {increments.map((inc, index) => {
            const target = currentPrice + inc.amount
            const unavailable = disabled || budgetRemaining < target || loadingAction !== null
            const isReactionAnchor = auctionMode === MATCH_AUCTION_MODE && index === increments.length - 1

            return (
              <button
                key={inc.label}
                ref={isReactionAnchor ? matchReactionAnchorRef : undefined}
                onClick={() => submit('bid', inc.amount)}
                disabled={unavailable}
                className="btn btn-green btn-sm auction-bid-button"
              >
                <span>{inc.label}</span>
                <strong>{formatPrice(target)}</strong>
              </button>
            )
          })}
        </div>

        <div ref={skipStackRef} className="auction-skip-stack">
          <AuctionReactions
            auctionSessionId={auction.auction_session_id}
            anchorRef={auctionMode === MATCH_AUCTION_MODE ? matchReactionAnchorRef : skipStackRef}
            anchorPlacement={auctionMode === MATCH_AUCTION_MODE ? 'top-right' : 'default'}
          />
          <button
            onClick={() => submit('skip')}
            disabled={blocked || loadingAction !== null || skipped || isPaused || isExpired || isHighestBidder}
            className="btn btn-danger btn-sm auction-skip-button"
          >
            {loadingAction === 'skip' ? 'Submitting…' : skipped ? `${skipCount}/${activeCount} skipped` : 'Skip'}
          </button>
        </div>
      </div>
      {message && <p className={`auction-feedback-copy ${message ? `is-${message.tone}` : ''}`}>{message.text}</p>}
    </section>
  )
}

export default BidActions
