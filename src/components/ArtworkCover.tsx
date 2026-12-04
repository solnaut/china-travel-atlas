import { useId, useState } from 'react'
import { media } from '../data'
import type { IllustrationKind } from '../types/atlas'

const travelKinds: ReadonlySet<IllustrationKind> = new Set(['snow', 'lake', 'town', 'heritage', 'island', 'canyon', 'grassland', 'city'])
const ink = 'var(--art-ink)'
const wash = 'var(--art-wash)'
const paper = 'var(--surface)'
const gold = 'var(--accent)'

function Landscape({ kind }: { kind: IllustrationKind }) {
  switch (kind) {
    case 'snow':
      return <>
        <path fill={ink} d="M-20 206 139 66l49 42 72-82 123 131 118 61v55H-20Z" />
        <path fill={paper} d="m99 102 40-36 49 42-18 14-32-19-16 17Zm100-7 61-69 73 78-32-10-24 15-20-32-27 15-8 17Z" />
        <path fill={gold} opacity=".53" d="m187 108 38 42 34-19 40 51-64-26-37 23-75-7Z" />
        <path fill={wash} d="M0 222q76-26 164-1t167-5 149 2v52H0Z" />
      </>
    case 'lake':
      return <>
        <path fill={ink} opacity=".87" d="M0 145 71 86l57 34 68-77 106 91 54-44 124 68v38H0Z" />
        <path fill={wash} d="M0 162h480v108H0Z" />
        <path fill="none" stroke={ink} strokeWidth="2" opacity=".57" d="M0 180h135m17 0h65m-143 20h201m45-12h135M17 228h111m85-11h112m44 21h111" />
        <path fill={ink} d="M272 211h87l-16 10h-54Zm50-47v44h-30Z" />
        <path fill={gold} d="M324 173v35h26Z" />
      </>
    case 'town':
      return <>
        <path fill={wash} d="M0 185q160-38 248-4t232 0v89H0Z" />
        {[5, 80, 150, 313, 390].map((x, i) => <g key={x} transform={`translate(${x} ${i % 2 ? 24 : 0})`}>
          <path d="M6 165v-57h62v57Z" fill={paper} stroke={ink} strokeWidth="2" />
          <path fill={ink} d="M-5 111q23-11 41-41 17 28 43 41Z" />
          <path fill={gold} d="M23 126h12v19H23Zm21 0h12v19H44Z" />
        </g>)}
        <path d="M153 202q83-91 173-6l12 19h-28q-70-61-131 0h-39Z" fill={ink} />
        <path d="M139 233q103-25 205 0M193 244h88" fill="none" stroke={ink} opacity=".45" />
      </>
    case 'heritage':
      return <>
        <path fill={wash} d="M0 199q143-79 245-5t235 0v76H0Z" />
        <path fill={paper} stroke={ink} strokeWidth="3" d="M124 199v-60h232v60Zm43-69V94h146v36Z" />
        <path fill={ink} d="M90 146q47-18 66-43h168q19 27 66 43ZM137 104q53-16 79-53h48q25 36 79 53Z" />
        <path stroke={gold} strokeWidth="5" d="M146 149v48m43-48v48m51-48v48m51-48v48m43-48v48" />
        <path stroke={ink} strokeWidth="3" d="M103 200h274m-254 13h234m-215 13h196" />
        <path fill={gold} d="M236 42h8l4 13h-16Z" />
      </>
    case 'island':
      return <>
        <path fill={ink} opacity=".68" d="M0 156q62-52 115-29 40-66 110-41 30 11 53 56l202 19v109H0Z" />
        <path fill={wash} d="M40 156q134-41 210 2t230-1v113H0Z" />
        <path fill={gold} d="M0 212q91-42 170-20l79 20-83 18L0 254Z" />
        <path fill="none" stroke={paper} strokeWidth="3" d="M9 206q85-42 161-20m79 0q104 20 217-9M275 229h78m18-18h55" />
        <path fill={ink} d="M80 205q8-28 5-73l8 2q6 43-1 66Zm7-73q-34-31-56 7 28-16 53 1-16 1-29 24 21-16 36-23 14 4 32 21-4-19-24-25 22-14 46-3-27-35-58-2Z" />
      </>
    case 'canyon':
      return <>
        <path fill={ink} d="M0 55 37 61l25 51 32-44 53 24 27 53 42 14 11 111H0Zm480-18-52 37-32-17-26 55-47-15-31 81-40 92h228Z" />
        <path fill="none" stroke={wash} strokeWidth="4" opacity=".65" d="m0 99 40 10 26 35 30-28 56 29m-152 8 72 26 38-16 58 22m312-91-45 26-34-12-38 48-43-8m160 17-83 29-36-6-39 35" />
        <path fill={gold} d="M244 140q-33 22 9 38t-5 43q-43 28 53 49h-92q-37-25 4-50 41-23 15-39-36-24 16-41Z" />
      </>
    case 'grassland':
      return <>
        <path fill={ink} opacity=".6" d="M0 177q112-106 212-56 58 34 111 5 65-33 157 50v94H0Z" />
        <path fill={wash} d="M0 199q98-56 193-24 130 36 287-16v111H0Z" />
        <path fill={ink} opacity=".75" d="M0 243q73-32 143-22 95 12 170-22 78-25 167 2v69H0Z" />
        <g fill={paper} stroke={gold} strokeWidth="3">
          <path d="M104 211v-24l28-20 30 20v24Z" /><path d="M173 217v-18l19-14 22 14v18Z" />
        </g>
        <path stroke={ink} strokeWidth="3" d="M104 189h58m-33 10v11m44-10h39m-22 7v10" />
      </>
    default:
      return <>
        <path fill={wash} d="M0 178h480v92H0Z" />
        <path fill={ink} d="M21 181v-62h39v62h16V92h40v89h21v-78h35v78h14v-55h45v55h30v-50h21V83h7V55h5v28h7v48h17v50h26v-70h42v70h18v-83h37v83h20v-42h19v52H0v-10Z" />
        <path stroke={gold} strokeWidth="3" d="M32 138h17m38-28h16m47 12h11m40 25h16m68-11h15m58-9h20m39-10h14" />
        <path fill="none" stroke={ink} strokeWidth="2" opacity=".53" d="M18 214h119m16 0h154m29 0h125M71 233h163m39 9h135" />
      </>
  }
}

function Dish({ kind }: { kind: IllustrationKind }) {
  switch (kind) {
    case 'hotpot':
      return <>
        <circle cx="240" cy="152" r="73" fill={ink} />
        <circle cx="240" cy="152" r="62" fill={gold} />
        <path fill={wash} d="M240 90a62 62 0 0 1 0 124c-43 0-42-60 0-62 41-1 41-63 0-62Z" />
        <path stroke={ink} strokeWidth="8" strokeLinecap="round" d="M146 145h21m146 0h21" />
        <g fill={paper}><ellipse cx="225" cy="113" rx="13" ry="7" /><circle cx="270" cy="163" r="8" /><ellipse cx="217" cy="185" rx="8" ry="12" /><ellipse cx="195" cy="147" rx="8" ry="5" /></g>
      </>
    case 'noodles':
      return <>
        <circle cx="240" cy="152" r="70" fill={wash} stroke={ink} strokeWidth="4" />
        <path fill="none" stroke={gold} strokeWidth="5" strokeLinecap="round" d="M205 128q6-30 42-15 45 23 25 48-18 23-55 7-20-10 2-20 24-8 28 9t-32 34m-24-53q-12 28 8 42 29 20 57 7 30-17 36-43m-60-22q17 7 10 15-10 12-27 1-17-10-15 9" />
        <path stroke={ink} strokeWidth="5" strokeLinecap="round" d="m286 127 72-92m-60 99 80-90" />
        <g fill={ink}><circle cx="206" cy="147" r="4" /><circle cx="253" cy="127" r="4" /><circle cx="266" cy="176" r="4" /><circle cx="228" cy="190" r="5" /></g>
      </>
    case 'dim-sum':
      return <>
        <circle cx="240" cy="151" r="77" fill={gold} stroke={ink} strokeWidth="3" />
        <circle cx="240" cy="151" r="63" fill={wash} stroke={ink} strokeWidth="1.5" />
        <path stroke={gold} strokeWidth="3" d="M186 132h107m-113 14h120m-120 14h120m-113 14h107" />
        {[[221, 122], [262, 148], [216, 181]].map(([x, y]) => <g key={y} transform={`translate(${x} ${y})`}>
          <path fill={paper} stroke={ink} strokeWidth="2" d="M-23 8q4-32 23-29 19 0 25 28-25 20-48 1Z" />
          <path stroke={gold} fill="none" strokeWidth="2" d="M-10 6q11-15 10-24m2 24q9-15 2-24m9 23v-14" />
        </g>)}
      </>
    case 'grill':
      return <>
        <ellipse cx="237" cy="160" rx="90" ry="57" fill={wash} stroke={ink} strokeWidth="3" />
        {[-24, 8, 40].map(offset => <g key={offset} transform={`translate(${offset} 0) rotate(30 240 145)`}>
          <path d="M240 72v150" stroke={gold} strokeWidth="4" />
          {[105, 134, 161].map((y, i) => <path key={y} d={`M225 ${y}q10-7 30 0v18q-12 8-30 0Z`} fill={i % 2 ? gold : ink} stroke={paper} strokeWidth="1.5" />)}
        </g>)}
      </>
    case 'snack':
      return <>
        <path fill={wash} stroke={ink} strokeWidth="2" d="m150 172 46-73 113 12 24 64-58 52-104-14Z" />
        {[[208, 139], [261, 150], [235, 183]].map(([x, y]) => <g key={y} transform={`translate(${x} ${y}) rotate(-13)`}>
          <path fill={gold} stroke={ink} strokeWidth="3" d="M-25-17q25-14 52 2l-4 28q-22 17-50 0Z" />
          <path stroke={paper} strokeWidth="2" d="M-14-8h7m7 10h7m5-12h7m-34 24h8" />
        </g>)}
      </>
    case 'seafood':
      return <>
        <ellipse cx="240" cy="156" rx="92" ry="56" fill={wash} stroke={ink} strokeWidth="3" />
        <path fill={gold} stroke={ink} strokeWidth="2" d="M182 150q44-52 113-4l33-14-8 23 8 20-34-14q-64 46-112-6Z" />
        <circle fill={ink} cx="205" cy="148" r="4" />
        <path stroke={ink} strokeWidth="2" fill="none" d="M219 136q15 11 1 30m25-30 12 14-12 16m22-26 11 11-11 12m-79 26 19-8m71 8 17-11" />
      </>
    case 'meal':
      return <>
        <circle cx="239" cy="149" r="78" fill={wash} stroke={ink} strokeWidth="3" />
        <circle cx="239" cy="149" r="65" fill="none" stroke={ink} strokeWidth="1" strokeDasharray="3 5" />
        <path fill={paper} stroke={gold} strokeWidth="2" d="M191 166q-8-39 29-46 42-5 59 38 10 21-39 30-38 7-49-22Z" />
        <path fill={ink} d="M212 140q-26-44 23-38 6 13 20 13 33-7 40 14-9 54-47 37-18-6-36-26Z" />
        <path stroke={gold} strokeWidth="3" d="m233 117 17 44m-1-43 18 40m-1-38 16 31" />
      </>
    default:
      return <>
        <ellipse cx="240" cy="207" rx="87" ry="16" fill={wash} stroke={ink} strokeWidth="2" />
        <path fill={gold} stroke={ink} strokeWidth="3" d="m169 166 41-64 91 27-16 65-103 12Z" />
        <path fill={paper} stroke={ink} strokeWidth="2" d="m167 168 43-66 91 27-40 35Zm7 11 90-1 32-31-6 18-26 25-85 2Z" />
        <path fill={ink} d="M218 110q-13-12 0-23 20-3 22 15-4 13-22 8Z" />
        <path fill="none" stroke={ink} strokeWidth="2" d="M226 94q3-20 17-23" />
      </>
  }
}

function Illustration({ kind }: { kind: IllustrationKind }) {
  const id = useId()
  const travel = travelKinds.has(kind)
  return (
    <svg className={`artwork__drawing artwork__drawing--${travel ? 'travel' : 'food'}`}
      viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-sky`} x2="0" y2="1">
          <stop stopColor={paper} /><stop offset="1" stopColor={wash} />
        </linearGradient>
        <pattern id={`${id}-paper`} width="7" height="7" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".5" fill={ink} opacity=".22" />
          <circle cx="5" cy="5" r=".5" fill={ink} opacity=".14" />
        </pattern>
      </defs>
      <rect width="480" height="270" fill={`url(#${id}-sky)`} />
      {travel ? <>
        <circle cx="368" cy="70" r="35" fill={gold} opacity=".8" />
        <path fill="none" stroke={ink} strokeWidth="1.5" opacity=".45" d="M54 66h92m-72-8h41m235 60h94m-46-9h35" />
        <Landscape kind={kind} />
      </> : <>
        <path fill={wash} d="M0 189q179-50 297 18 80 45 183-13v76H0Z" />
        <path fill="none" stroke={ink} strokeWidth="1" opacity=".28" d="M20 22h440v226H20Zm10 10h420v206H30Z" />
        <path fill="none" stroke={gold} strokeWidth="3" strokeLinecap="round" d="M101 81h23m-12-12v24m252 81h20m-10-10v20m-54-105h14m-7-7v14" />
        <Dish kind={kind} />
      </>}
      <rect width="480" height="270" fill={`url(#${id}-paper)`} />
    </svg>
  )
}

export interface ArtworkCoverProps {
  id: string
  name: string
  illustrationKind: IllustrationKind
  imageUrl?: string
  mode?: 'photo' | 'illustration'
  className?: string
  eager?: boolean
}

function localImage(url?: string) {
  if (!url) return undefined
  if (/^data:image\/(?:jpeg|png|webp|avif|gif);base64,/i.test(url)) return url
  if (url.startsWith('blob:') && URL.canParse(url) && new URL(url).origin === window.location.origin) return url
  // Disallow protocol-relative URLs and encoded or literal slash/backslash escapes at the root.
  if (/^\/(?![\\/]|%2f|%5c)[^\\\u0000-\u0020]*$/i.test(url)) return url
  return undefined
}

function Photo({ url, eager, onError }: { url: string; eager: boolean; onError: () => void }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading')
  if (status === 'failed') return null
  return <img src={url} alt="" decoding="async"
    loading={eager ? 'eager' : 'lazy'} className={`artwork__photo artwork__photo--${status}`}
    onLoad={() => setStatus('loaded')} onError={() => { setStatus('failed'); onError() }} />
}

export function ArtworkCover({ id, name, illustrationKind, imageUrl, mode = 'photo', className = '', eager = false }: ArtworkCoverProps) {
  const [failedCustom, setFailedCustom] = useState<string>()
  const custom = localImage(imageUrl)
  const url = mode === 'photo' ? (custom && custom !== failedCustom ? custom : media[id]) : undefined
  return (
    <div className={`artwork ${className}`} role="img" aria-label={name}>
      <Illustration kind={illustrationKind} />
      {url && <Photo key={url} url={url} eager={eager}
        onError={() => { if (url === custom) setFailedCustom(url) }} />}
    </div>
  )
}
