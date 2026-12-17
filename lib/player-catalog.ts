import { catalogueHash } from '@/lib/catalog-version'
import { supabaseClient } from '@/lib/supabase'
import { Player } from '@/types'
import { LEGENDS_PLAYER_POOL, SEASON_2027_POOL, SEASON_PLAYER_POOL } from '@/lib/match-auction'

export const AUCTION_PLAYER_COLUMNS = [
  'id',
  'name',
  'age',
  'nationality',
  'team_code',
  'role',
  'category',
  'batting_style',
  'bowling_style',
  'image_url',
  'base_price',
  'base_price_label',
  'matches',
  'performance_score'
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

const playerCatalogCache = new Map<string, Promise<Record<string, Player>> | Record<string, Player>>()

type PlayerPool = typeof SEASON_2027_POOL | typeof SEASON_PLAYER_POOL | typeof LEGENDS_PLAYER_POOL

type PlayerCatalogOptions = {
  pool?: PlayerPool
}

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

export async function fetchPlayerCatalog(columns: string, options: PlayerCatalogOptions = {}) {
  const pool = options.pool ?? SEASON_PLAYER_POOL
  const cacheKey = `${columns}::${pool}`
  const cached = playerCatalogCache.get(cacheKey)
  if (cached) {
    return await cached
  }

  const pending = (async () => {
    try {
      if (pool === SEASON_2027_POOL && columns === AUCTION_PLAYER_COLUMNS) {
        try {
          return toPlayerMap(await loadPublishedPlayers())
        } catch {
          // Fall back to the same pool if the CDN is unavailable or stale.
        }
      }
      const { data, error } = await supabaseClient.from('players').select(columns).eq('player_pool', pool)
      if (error) throw error

      const map = toPlayerMap(((data as unknown) as Player[] | null) ?? [])
      if (pool === SEASON_2027_POOL && Object.keys(map).length !== 249) {
        throw new Error('Incomplete 2027 roster')
      }
      playerCatalogCache.set(cacheKey, map)
      return map
    } catch (error) {
      playerCatalogCache.delete(cacheKey)
      throw error
    }
  })()

  playerCatalogCache.set(cacheKey, pending)
  return await pending
}

export async function fetchPlayersByIds(ids: string[], columns: string) {
  if (ids.length === 0) return {} as Record<string, Player>

  for (const [key, cached] of playerCatalogCache) {
    if (!key.startsWith(columns + '::') &&
        !(columns === SUMMARY_PLAYER_COLUMNS && key.startsWith(AUCTION_PLAYER_COLUMNS + '::'))) continue
    const map = await Promise.resolve(cached).catch(() => null)
    if (!map) continue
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

export async function fetchPlayersByTeamCodes(teamCodes: string[], columns: string, options: PlayerCatalogOptions = {}) {
  if (teamCodes.length === 0) return {} as Record<string, Player>
  const pool = options.pool ?? SEASON_PLAYER_POOL

  if (pool === SEASON_2027_POOL && columns === AUCTION_PLAYER_COLUMNS) {
    const map = await fetchPlayerCatalog(columns, options)
    return toPlayerMap(Object.values(map).filter(p => p.team_code && teamCodes.includes(p.team_code)))
  }
  const { data, error } = await supabaseClient.from('players').select(columns).eq('player_pool', pool).in('team_code', teamCodes)
  if (error) throw error

  return toPlayerMap(((data as unknown) as Player[] | null) ?? [])
}
