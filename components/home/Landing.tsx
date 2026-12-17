'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { APP_DISCLAIMER, APP_NAME } from '@/lib/branding'
import { rememberAction, validRoomCode } from '@/lib/room-invite'
import styles from './Landing.module.css'

const players = [
  { name: 'Kabir Rao', role: 'Fast bowler', number: '27', ceiling: 4, color: '#ffca3a' },
  { name: 'Dev Malik', role: 'Opening batter', number: '09', ceiling: 5, color: '#61e6c6' },
  { name: 'Arun Das', role: 'All-rounder', number: '36', ceiling: 6, color: '#ff976e' }
]

function Shirt({ number, color }: { number: string; color: string }) {
  return (
    <svg className={styles.shirt} viewBox="0 0 230 200" aria-hidden="true">
      <defs>
        <linearGradient id="fabric" x2="0.9" y2="1">
          <stop stopColor="#fff" stopOpacity=".52"/><stop offset=".36" stopColor="#fff" stopOpacity="0"/>
          <stop offset=".78" stopColor="#151629" stopOpacity=".19"/><stop offset="1" stopColor="#fff" stopOpacity=".17"/>
        </linearGradient>
        <path id="jersey" d="M85 13 Q115 25 145 13 L193 31 224 85 181 107 174 93 177 184 Q115 198 53 184 L56 93 49 107 6 85 37 31Z"/>
        <clipPath id="outline"><use href="#jersey"/></clipPath>
      </defs>
      <use href="#jersey" fill={color}/>
      <g clipPath="url(#outline)" fill="#0c2131">
        <path d="M36 30 85 13 100 22 57 44 55 94 49 107 0 88 0 0ZM194 30 145 13 130 22 173 44 175 94 181 107 230 88 230 0Z"/>
        <path d="M80 7 Q115 64 150 7Z"/>
        <path d="M49 110 115 173 181 110 181 126 115 184 49 126Z" opacity=".12"/>
        <path d="M50 135 115 190 180 135V204H50Z" opacity=".16"/>
        <path d="M59 38 51 122 39 77ZM171 38 179 122 191 77Z" opacity=".3"/>
        <path d="M4 73 53 98M177 98 226 73" stroke={color} strokeWidth="5"/>
        <text x="115" y="61" fontFamily="Arial,sans-serif" fontWeight="900" fontSize="12" letterSpacing="3" textAnchor="middle">ARENA</text>
        <text x="115" y="142" fontFamily="var(--font-display)" fontSize="97" textAnchor="middle">{number}</text>
        <use href="#jersey" fill="url(#fabric)"/>
      </g>
    </svg>
  )
}

function PracticeAuction() {
  const [index, setIndex] = useState(0)
  const [bid, setBid] = useState(2)
  const [purse, setPurse] = useState(10)
  const [won, setWon] = useState(0)
  const [result, setResult] = useState('')
  const player = players[index]
  const last = index === players.length - 1
  const price = bid + 1
  function offer() {
    if (price > purse || result) return
    if (price <= player.ceiling) {
      setBid(price + 1)
    } else {
      setPurse(purse - price)
      setWon(won + 1)
      setResult('You signed ' + player.name + ' for ₹' + price + ' Cr.')
    }
  }
  function next() {
    setIndex(last ? 0 : index + 1)
    if (last) { setPurse(10); setWon(0) }
    setResult('')
    setBid(2)
  }
  return (
    <section className={styles.demo} aria-label="Practice auction">
      <div className={styles.strip}><span>Practice auction</span><span>0{index+1} / 03</span></div>
      <div className={styles.player}>
        <Shirt {...player}/>
        <div><small>{player.role}</small><h2>{player.name}</h2><span>Base price ₹2 Cr</span></div>
      </div>
      <div className={styles.purse}><span>Purse <b>₹{purse} Cr</b></span><span>Signed <b>{won}</b></span></div>
      <div className={styles.live} aria-live="polite">
        {result ? <strong>{result}</strong> : <><span>{bid === 2 ? 'Rival bid' : 'Rival raised to'}</span><strong>₹{bid} Cr</strong></>}
      </div>
      <div className={styles.buttons}>
        {result ? <button onClick={next}>{last ? 'Play again' : 'Next player →'}</button> : <>
          <button onClick={offer} disabled={price > purse}>{price > purse ? 'Over budget' : 'Bid ₹' + price + ' Cr'}</button>
          <button onClick={() => setResult('Rival signed ' + player.name + ' for ₹' + bid + ' Cr.')}>Pass</button>
        </>}
      </div>
      <p>{last && result ? 'Final squad · ' + won + ' signed · ₹' + purse + ' Cr left' : 'Three sample players. One ₹10 Cr purse.'}</p>
    </section>
  )
}

export function Landing({ invite, error }: { invite: string; error: string | null }) {
  const router = useRouter()
  const [typed, setTyped] = useState<string | null>(null)
  const [warning, setWarning] = useState('')
  const code = typed ?? invite
  function enter(action: string) {
    if (!rememberAction(action) && action) {
      setWarning('This browser cannot save your selection. Sign in first, then open your room from the dashboard.')
      return
    }
    router.push('/auth/login')
  }
  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <header className={styles.header}>
          <div className={styles.brand}><span aria-hidden="true">{'///'}</span>{APP_NAME}</div>
          <nav><a href="#how">How to play</a><button onClick={() => enter('')}>Sign in ↗</button></nav>
        </header>
        <div className={styles.hero}>
          <section className={styles.copy}>
            <small>Multiplayer cricket auction</small>
            <h1>Build your<br/><em>dream XI.</em></h1>
            <p>Host a private auction. Bid against friends for your favourite T20 players and see who builds the strongest squad.</p>
            <button className={styles.create} onClick={() => enter('create')}>Create a room <span aria-hidden="true">→</span></button>
            <form onSubmit={e => {
              e.preventDefault()
              if (!validRoomCode(code)) { setWarning('Enter the seven-digit code from your host.'); return }
              enter(code)
            }}>
              <label htmlFor="invite-code">{invite ? 'Your invitation' : 'Already have a room code?'}</label>
              <div className={styles.join}>
                <input id="invite-code" autoComplete="off" inputMode="numeric" placeholder="7-digit code" value={code} onChange={e => {setTyped(e.target.value.replace(/\D/g, '').slice(0,7));setWarning('')}}/>
                <button>Join room</button>
              </div>
            </form>
            {(warning || error) && <p role="alert">{warning || error}</p>}
          </section>
          <PracticeAuction/>
        </div>
        <section className={styles.how} id="how" aria-label="How to play">
          <article><small>01 / Set up</small><h2>Invite your friends</h2><p>Choose the purse, squad size and bid timer. Share the private link or room code.</p></article>
          <article><small>02 / Bid</small><h2>Beat the clock</h2><p>Raise the bid or pass. Each new bid resets the clock. Only the winner pays.</p></article>
          <article><small>03 / Results</small><h2>Compare squads</h2><p>See how your best XI ranks, check your biggest buys and share your results.</p></article>
        </section>
        <footer className={styles.footer}><span>{APP_DISCLAIMER}</span><span>Built by Sarth Patkar</span></footer>
      </div>
    </main>
  )
}
