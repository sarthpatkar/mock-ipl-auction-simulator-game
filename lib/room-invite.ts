export const validRoomCode = (value: string) => /^[1-9][0-9]{6}$/.test(value)

export function invitePath(code: string) {
  return validRoomCode(code) ? '/#join=' + code : '/room/join'
}

const key = 'arena-pending-action'

export function rememberAction(action: string) {
  try {
    if (!action) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify({ action, expires: Date.now() + 900000 }))
    return true
  } catch {
    return false
  }
}

export function takeAction() {
  try {
    const raw = sessionStorage.getItem(key)
    sessionStorage.removeItem(key)
    if (!raw) return ''
    const { action, expires } = JSON.parse(raw)
    return expires > Date.now() && typeof action === 'string' && (action === 'create' || validRoomCode(action)) ? action : ''
  } catch {
    return ''
  }
}
