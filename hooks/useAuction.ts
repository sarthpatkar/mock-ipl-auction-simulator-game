'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRoomSession } from '@/hooks/useRoomSession'
import { startTiming } from '@/lib/load-timing'
import { supabaseClient } from '@/lib/supabase'
import { AuctionLiveState, Bid, Room, RoomParticipant, SquadPlayer } from '@/types'

export type RealtimeStatus = 'connecting' | 'live' | 'degraded' | 'offline'

type Board = {
  room: Room
  auction: AuctionLiveState | null
  participants: RoomParticipant[]
  squads: SquadPlayer[]
  player_queue: string[]
  bids: Bid[]
  server_ms: number
}

function merge<T extends { id: string }>(rows: T[], incoming: T) {
  const index = rows.findIndex(row => row.id === incoming.id)
  if (index < 0) return [...rows, incoming]
  const next = [...rows]
  next[index] = { ...rows[index], ...incoming }
  return next
}

export function useAuction(roomId: string | null) {
  const [board, setBoard] = useState<Board | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [connectionState, setConnectionState] = useState<RealtimeStatus>('connecting')
  const [clockOffset, setClockOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [denied, setDenied] = useState(false)
  const subscribed = useRef(false)
  const generation = useRef(0)
  const changes = useRef(0)
  const revision = useRef(-1)
  const sessionId = board?.auction?.auction_session_id
  const invalidate = useCallback(() => { generation.current++ }, [])

  const hydrate = useCallback(async () => {
    if (!roomId) return
    const request = ++generation.current
    const finishTiming = startTiming('auction')
    setLoading(true)
    setConnectionState('connecting')
    setError(null)
    setDenied(false)
    try {
      // A change while reading may include a debit, sale or bid in another table.
      // Never publish a partial or older snapshot over a newer event.
      for (let i = 0; i < 4; i++) {
        const before = changes.current
        const start = Date.now()
        const { data, error } = await supabaseClient.rpc('auction_snapshot', { p_room_id: roomId })
          .abortSignal(AbortSignal.timeout(8000))
        if (generation.current !== request) return
        if (error) throw new Error(error.message)
        if (!data) {
          setBoard(null)
          setDenied(true)
          throw new Error('This room is unavailable or you are no longer a participant.')
        }
        const next = data as Board
        if (before !== changes.current || (next.auction?.revision ?? 0) < revision.current) continue
        revision.current = next.auction?.revision ?? 0
        setClockOffset(Math.round(next.server_ms - (start + Date.now()) / 2))
        setBoard(next)
        finishTiming()
        if (subscribed.current && next.auction) setConnectionState('live')
        return
      }
      throw new Error('The board changed during sync. Reconnecting…')
    } catch (cause) {
      if (generation.current !== request) return
      setError(cause instanceof Error ? cause.message : 'Unable to load the auction.')
      setConnectionState('degraded')
    } finally {
      if (generation.current === request) setLoading(false)
    }
  }, [roomId])

  useEffect(() => {
    setBoard(null)
    revision.current = -1
    setLoading(true)
    return invalidate
  }, [invalidate, roomId])

  useRoomSession(hydrate)

  useEffect(() => {
    if (!roomId) return
    if (!sessionId) {
      window.addEventListener('online', hydrate)
      return () => window.removeEventListener('online', hydrate)
    }
    let active = true
    const offline = () => {
      invalidate()
      subscribed.current = false
      setLoading(false)
      setConnectionState('offline')
    }
    const retry = () => setAttempt(n => n + 1)
    const resume = () => {
      if (document.visibilityState === 'visible') {
        if (subscribed.current) void hydrate()
        else retry()
      }
    }
    const filter = 'room_id=eq.' + roomId
    setConnectionState('connecting')
    const channel = supabaseClient.channel('auction-room:' + roomId + ':' + sessionId + ':' + attempt)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: 'id=eq.' + roomId }, payload => {
        if (!active) return
        changes.current++
        setBoard(b => b && ({ ...b, room: { ...b.room, ...payload.new } }))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_live_state', filter }, payload => {
        if (!active) return
        const next = payload.new as AuctionLiveState
        if (payload.eventType === 'DELETE' || next.auction_session_id !== sessionId) {
          revision.current = -1
          void hydrate()
          return
        }
        if (next.revision <= revision.current) return
        if (next.revision > revision.current + 1) {
          void hydrate()
          return
        }
        revision.current = next.revision
        changes.current++
        setBoard(b => b && ({ ...b, auction: next }))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bids', filter: 'auction_session_id=eq.' + sessionId }, payload => {
        if (!active) return
        const bid = payload.new as Bid
        changes.current++
        setBoard(b => !b || b.bids.some(row => row.id === bid.id) ? b : { ...b, bids: [bid,...b.bids].slice(0,50) })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_participants', filter }, payload => {
        if (!active) return
        if (payload.eventType !== 'UPDATE') {
          void hydrate()
          return
        }
        changes.current++
        const row = payload.new as RoomParticipant
        setBoard(b => b && ({ ...b, participants: row.removed_at
          ? b.participants.filter(p => p.id !== row.id) : merge(b.participants, row) }))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'squad_players', filter }, payload => {
        if (!active) return
        changes.current++
        setBoard(b => b && ({ ...b, squads: payload.eventType === 'DELETE'
          ? b.squads.filter(s => s.id !== payload.old.id) : merge(b.squads, payload.new as SquadPlayer) }))
      })
      .subscribe(status => {
        if (!active) return
        if (status === 'SUBSCRIBED') {
          subscribed.current = true
          // Close the interval between the first snapshot and the channel joining.
          void hydrate()
        } else {
          offline()
        }
      })
    window.addEventListener('offline', offline)
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', resume)
    return () => {
      active = false
      subscribed.current = false
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', retry)
      document.removeEventListener('visibilitychange', resume)
      void supabaseClient.removeChannel(channel)
    }
  }, [attempt, hydrate, invalidate, roomId, sessionId])

  const refetch = useCallback(async () => {
    if (sessionId && !subscribed.current) setAttempt(n => n + 1)
    else await hydrate()
  }, [hydrate, sessionId])

  useEffect(() => {
    if (denied || loading || connectionState === 'live' || !navigator.onLine) return
    const delay = sessionId && connectionState === 'connecting' ? 12000 : 4000
    const timer = window.setTimeout(() => void refetch(), delay)
    return () => window.clearTimeout(timer)
  }, [denied, loading, connectionState, refetch, sessionId, attempt])

  return {
    room: board?.room ?? null, auction: board?.auction ?? null,
    playerQueue: board?.player_queue ?? [],
    participants: board?.participants ?? [], squads: board?.squads ?? [], bidHistory: board?.bids ?? [],
    error, loading, connectionState, clockOffset, refetch,
    isStale: loading || connectionState !== 'live'
  }
}
