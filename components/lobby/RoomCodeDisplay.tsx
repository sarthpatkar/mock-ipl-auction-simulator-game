'use client'

import { invitePath } from '@/lib/room-invite'
import { useMemo, useState } from 'react'

type Props = { code: string }

const AUCTION_TIPS = [
  'Nominate early role players to pressure loose budgets before the star rounds begin.',
  'Balance the squad first. A flashy top order rarely fixes thin bowling depth.',
  'Track which owners still need wicketkeepers or finishers before pushing a bid war.',
  'Save flexibility for the final third of the room when value buys start appearing.',
  'One oversized purchase can distort the rest of a franchise build for several rounds.',
  'If two rivals are low on purse, force contests on players that solve their weak spots.',
  'Strong auction rooms are usually built through role fit and timing, not just star power.'
]

function getAuctionTip(code: string) {
  const seed = code.split('').reduce((sum, char, index) => sum + char.charCodeAt(0) * (index + 1), 0)
  return AUCTION_TIPS[seed % AUCTION_TIPS.length]
}

export function RoomCodeDisplay({ code }: Props) {
  const [notice, setNotice] = useState('')
  const fact = useMemo(() => getAuctionTip(code), [code])

  const inviteUrl = () => window.location.origin + invitePath(code)
  async function copy(link: boolean) {
    const value = link ? inviteUrl() : code
    try {
      await navigator.clipboard.writeText(value)
      setNotice(link ? 'Invite link copied.' : 'Code copied.')
    } catch {
      setNotice('Copy manually: ' + value)
    }
  }

  function whatsapp() {
    const text = 'Join my T20 Arena auction. Room code ' + code + ' ' + inviteUrl()
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="room-code-card">
      <div className="rc-label">Room Code</div>
      <div className="rc-thala text-gold font-display text-lg tracking-[0.18em] uppercase">Auction Room Live</div>
      <div className="rc-code-wrap">
        <div className="rc-code">{code}</div>
        <button className="copy-btn" type="button" onClick={() => void copy(false)}>
          Copy code
        </button>
      </div>
      <div className="flex flex-wrap justify-center gap-2 mt-4">
        <button type="button" className="btn btn-primary" onClick={() => void copy(true)}>Copy invite link</button>
        <button type="button" className="btn btn-ghost" onClick={whatsapp}>WhatsApp</button>
      </div>
      <p role="status" className="text-sm break-all mt-2">{notice}</p>
      <div className="mt-4 rounded-xl border border-[rgba(245,197,24,0.25)] bg-[rgba(245,197,24,0.08)] px-4 py-3">
        <div className="text-[0.65rem] font-mono uppercase tracking-[0.24em] text-gold">Auction Tip</div>
        <p className="mt-2 text-sm text-secondary">{fact}</p>
      </div>
      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 10 }}>Share this code with friends</p>
    </div>
  )
}

export default RoomCodeDisplay
