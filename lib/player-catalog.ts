import { supabaseClient } from '@/lib/supabase'
import { Player, RoomSettings } from '@/types'
import { catalogueHash } from '@/lib/catalog-version'

export const AUCTION_PLAYER_COLUMNS = [
  'id',
  'name',
  'age',
  'matches',
  'performance_score',
  'nationality',
  'team_code',
  'role',
  'category',
  'batting_style',
  'bowling_style',
  'image_url',
  'base_price',
  'base_price_label',
].join(', ')

export const SUMMARY_PLAYER_COLUMNS = [
  'id',
  'name',
  'team_code',
  'role',
  'base_price_label',
  'image_url'
].join(', ')

export const RESULTS_PLAYER_COLUMNS = [
  'id',
  'name',
  'team_code',
  'role',
  'image_url',
  'impact_type',
  'experience_level',
  'performance_score',
  'consistency_score',
  'recent_form_score',
  'matches',
  'batting_avg',
  'strike_rate',
  'wickets',
  'economy'
].join(', ')

const playerCatalogCache = new Map<string, Promise<Record<string, Player>>>()

function toPlayerMap(players: Player[]) {
  return players.reduce<Record<string, Player>>((acc, player) => {
    acc[player.id] = player
    return acc
  }, {})
}

async function loadPublishedPlayers() {
  const url = '/catalog/2027.' + catalogueHash.slice(0, 16) + '.json'
  const response = await fetch(url, { cache: 'force-cache', signal: AbortSignal.timeout(4000) })
  if (!response.ok) throw new Error('Catalogue unavailable')
  const bytes = await response.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  if (hash !== catalogueHash) throw new Error('Catalogue integrity check failed')
  return JSON.parse(new TextDecoder().decode(bytes)) as Player[]
}

async function readPlayers(version: RoomSettings['roster_version']) {
  if (version === '2027-v1') {
    try {
      return toPlayerMap(await loadPublishedPlayers())
    } catch {
      // A failed asset request must never mix players from different seasons.
    }
  }
  const query = () => supabaseClient.from('players').select(AUCTION_PLAYER_COLUMNS)
  const result = await query().eq('roster_version', version ?? '2026')
  // An unversioned room may still be running against the pre-0032 schema.
  const { data, error } = !version && result.error?.code === '42703' ? await query() : result
  if (error) throw error
  const players = (data as unknown as Player[]) ?? []
  if (version === '2027-v1' && players.length !== 249) throw new Error('Incomplete 2027 roster')
  return toPlayerMap(players)
}

export async function fetchPlayerCatalog(version: RoomSettings['roster_version'], teams?: string[]) {
  const key = version ?? '2026'
  let pending = playerCatalogCache.get(key)
  if (!pending) {
    pending = readPlayers(version).catch(error => {
      playerCatalogCache.delete(key)
      throw error
    })
    playerCatalogCache.set(key, pending)
  }
  const map = await pending
  return teams ? toPlayerMap(Object.values(map).filter(p => p.team_code && teams.includes(p.team_code))) : map
}

export async function fetchPlayersByIds(ids: string[], columns: string) {
  if (ids.length === 0) return {} as Record<string, Player>

  const published = playerCatalogCache.get('2027-v1')
  if (columns === SUMMARY_PLAYER_COLUMNS && published) {
    const map = await published
    const subset: Record<string, Player> = {}
    ids.forEach((id) => {
      if (map[id]) subset[id] = map[id]
    })
    if (Object.keys(subset).length === ids.length) {
      return subset
    }
  }

  const { data, error } = await supabaseClient.from('players').select(columns).in('id', ids)
  if (error) throw error

  return toPlayerMap(((data as unknown) as Player[] | null) ?? [])
}
