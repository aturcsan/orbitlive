import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Pause, RotateCcw, Orbit, ExternalLink, Loader2, Sparkles, Sparkle, ChevronDown, ChevronUp, ChevronRight, ChevronLeft, Satellite } from 'lucide-react'
import type { GlobeScene, SelectionInfo } from '@/lib/globe'
import { getSatMeta, type SatMeta } from '@/lib/satmeta'
import { fetchLive, fetchSnapshot, CATEGORY_META, type SatRecord, type Category, type TLESource } from '@/lib/tle'

const RATES = [1, 10, 60, 300, 1000]
const ALL_CATS = Object.keys(CATEGORY_META) as Category[]

// camera auto-rotate speed presets
const SPINS = [
  { label: 'Off', value: 0 },
  { label: 'Slow', value: 0.08 },
  { label: 'Fast', value: 0.35 },
] as const

function fmtUTC(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} UTC`
}

export default function Home() {
  const mountRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<GlobeScene | null>(null)
  const simMsRef = useRef(0)
  const lastWallRef = useRef(0)
  const rateRef = useRef(1)
  const pausedRef = useRef(false)

  const [tle, setTle] = useState<TLESource | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [clock, setClock] = useState('')
  const [rate, setRate] = useState(1)
  const [paused, setPaused] = useState(false)
  const [cats, setCats] = useState<Set<Category>>(new Set(ALL_CATS))
  const [counts, setCounts] = useState<Partial<Record<Category, number>>>({})
  const [selected, setSelected] = useState<SatRecord | null>(null)
  const [selInfo, setSelInfo] = useState<SelectionInfo | null>(null)
  const [query, setQuery] = useState('')
  const [spin, setSpin] = useState<number>(0.35)
  const [starsVisible, setStarsVisible] = useState(true)
  const [meta, setMeta] = useState<SatMeta | null>(null)
  const [metaLoading, setMetaLoading] = useState(false)
  const [metaSelection, setMetaSelection] = useState<SatRecord | null>(null)
  const [headerOpen, setHeaderOpen] = useState(false)
  const [legendOpen, setLegendOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  const [railOpen, setRailOpen] = useState(true)
  const deepLinkApplied = useRef(false)

  const visibleCount = useMemo(() => {
    if (!tle) return 0
    return tle.records.filter((r) => cats.has(r.category)).length
  }, [tle, cats])

  const results = useMemo(() => {
    const q = query.trim().toUpperCase()
    if (!q || !tle) return []
    const out: SatRecord[] = []
    for (const r of tle.records) {
      if (r.name.toUpperCase().includes(q) || String(r.noradId) === q) {
        out.push(r)
        if (out.length >= 12) break
      }
    }
    return out
  }, [query, tle])

  // Reset metadata when selection changes (React "adjust state during render" pattern)
  if (selected !== metaSelection) {
    setMetaSelection(selected)
    setMeta(null)
    setMetaLoading(selected != null)
  }

  const applyData = (scene: GlobeScene, t: TLESource) => {
    const prevSelectedId = selectedRef.current?.noradId
    setTle(t)
    scene.setData(t.records)
    const c: Partial<Record<Category, number>> = {}
    for (const r of t.records) c[r.category] = (c[r.category] ?? 0) + 1
    setCounts(c)
    // re-select across data swaps
    if (prevSelectedId) {
      const match = t.records.find((r) => r.noradId === prevSelectedId)
      if (match) scene.select(match)
    }
    // deep link: ?sat=<noradId or name>
    if (!deepLinkApplied.current) {
      const q = new URLSearchParams(window.location.search).get('sat')
      if (q) {
        const hit =
          t.records.find((r) => String(r.noradId) === q) ??
          t.records.find((r) => r.name.toUpperCase().includes(q.toUpperCase()))
        if (hit) {
          scene.select(hit)
          deepLinkApplied.current = true
        }
      }
    }
  }

  const selectedRef = useRef<SatRecord | null>(null)
  useEffect(() => { selectedRef.current = selected }, [selected])

  // init scene once (lazy-load three.js / satellite.js chunk)
  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    let cancelled = false
    let scene: GlobeScene | null = null

    simMsRef.current = Date.now()
    lastWallRef.current = performance.now()
    setClock(fmtUTC(simMsRef.current))

    void (async () => {
      try {
        const { GlobeScene: GlobeSceneCtor } = await import('@/lib/globe')
        if (cancelled || !mountRef.current) return
        scene = new GlobeSceneCtor({
          container: mountRef.current,
          getSimTime: () => {
            const now = performance.now()
            const dt = now - lastWallRef.current
            lastWallRef.current = now
            if (!pausedRef.current) simMsRef.current += dt * rateRef.current
            return simMsRef.current
          },
          getRate: () => (pausedRef.current ? 0 : rateRef.current),
          onSelect: (rec, info) => {
            setSelected(rec)
            setSelInfo(info)
          },
          onFrame: (ms) => setClock(fmtUTC(ms)),
        })
        if (cancelled) {
          scene.dispose()
          scene = null
          return
        }
      } catch (e) {
        if (!cancelled) setError(`WebGL initialization failed: ${String(e)}`)
        return
      }

      sceneRef.current = scene
      // snapshot first for instant display; live CelesTrak swaps in when it arrives
      fetchSnapshot()
        .then((t) => {
          if (!cancelled && scene) applyData(scene, t)
        })
        .catch((e) => {
          if (!cancelled) setError(String(e))
        })
      fetchLive().then((t) => {
        if (!cancelled && scene && t) applyData(scene, t)
      })
    })()

    return () => {
      cancelled = true
      scene?.dispose()
      sceneRef.current = null
    }
  }, [])

  // sync category visibility
  useEffect(() => {
    sceneRef.current?.setVisibleCategories(cats)
  }, [cats])

  // sync camera auto-rotate speed
  useEffect(() => {
    sceneRef.current?.setSpin(spin)
  }, [spin])

  // sync starfield visibility
  useEffect(() => {
    sceneRef.current?.setStarsVisible(starsVisible)
  }, [starsVisible])

  // fetch satellite metadata (image + info link) when selection changes
  useEffect(() => {
    if (!selected) return
    let cancelled = false
    getSatMeta(selected.name).then((m) => {
      if (cancelled) return
      setMeta(m)
      setMetaLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [selected])

  const toggleCat = (c: Category) => {
    setCats((prev) => {
      const next = new Set(prev)
      if (next.has(c)) next.delete(c)
      else next.add(c)
      return next
    })
  }

  const applyRate = (r: number) => {
    rateRef.current = r
    setRate(r)
    setPaused(false)
    pausedRef.current = false
  }

  const togglePause = () => {
    pausedRef.current = !pausedRef.current
    setPaused(pausedRef.current)
  }

  const resetTime = () => {
    simMsRef.current = Date.now()
    rateRef.current = 1
    setRate(1)
    pausedRef.current = false
    setPaused(false)
  }

  const selectSat = (rec: SatRecord) => {
    sceneRef.current?.select(rec)
    setQuery('')
  }

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-black font-sans text-white">
      <div ref={mountRef} className="absolute inset-0" />

      {/* vignette */}
      <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)' }} />

      {/* header */}
      <div className="absolute left-4 top-4 select-none md:left-5 md:top-5">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-bold tracking-[0.25em] text-white/95 md:text-2xl">
            ORBIT<span className="text-cyan-400">LIVE</span>
          </h1>
          <span className="rounded-full border border-cyan-400/30 px-1.5 py-0.5 font-mono text-[9px] text-cyan-300/70">
            v1.1
          </span>
          <button
            onClick={() => setHeaderOpen((o) => !o)}
            aria-label="Toggle header details"
            className="rounded-full border border-white/10 bg-black/40 p-1 text-cyan-300 backdrop-blur-md transition-colors hover:bg-cyan-400/15 md:hidden"
          >
            {headerOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>
        <p className={`mt-1 text-[11px] uppercase tracking-[0.2em] text-white/40 ${headerOpen ? 'block' : 'hidden'} md:block`}>
          Real-time SGP4 constellation tracker
        </p>
        <div className="mt-2 font-mono text-sm tabular-nums text-cyan-300/90 md:mt-3 md:text-lg">{clock}</div>
        <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-white/45">
          {paused ? (
            <>
              <Pause size={10} className="text-amber-400" />
              <span>paused</span>
            </>
          ) : (
            <>
              <Play size={10} className="text-cyan-400" />
              <span>{rate}× real time</span>
            </>
          )}
          {tle && (
            <span className="ml-3">
              {visibleCount.toLocaleString()} / {tle.records.length.toLocaleString()} satellites
            </span>
          )}
        </div>
        {tle && (
          <div className={`mt-1 font-mono text-[10px] text-white/30 ${headerOpen ? 'block' : 'hidden'} md:block`}>
            TLE: {tle.source === 'celestrak' ? 'CelesTrak live' : 'bundled snapshot'} · propagated locally in browser
          </div>
        )}
      </div>

      {/* search: bottom-right on phone, top-right on tablet+ (never overlaps footer text) */}
      <div
        className="absolute right-2.5 w-40 md:top-5 md:right-5 md:w-64"
        style={{ bottom: 'calc(0.625rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name or NORAD ID…"
          className="w-full rounded-md border border-white/15 bg-black/60 px-2.5 py-1.5 text-sm text-white placeholder-white/30 outline-none backdrop-blur-md focus:border-cyan-400/60 md:px-3 md:py-2"
          style={{ fontSize: '16px' }}
        />
        {results.length > 0 && (
          <div className="absolute bottom-full right-0 mb-1 max-h-72 w-full overflow-y-auto rounded-md border border-white/10 bg-black/80 backdrop-blur-md md:bottom-auto md:top-full md:mb-0 md:mt-1">
            {results.map((r) => (
              <button
                key={r.noradId}
                onClick={() => selectSat(r)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-cyan-400/10"
              >
                <span className="truncate text-white/85">{r.name}</span>
                <span
                  className="ml-2 shrink-0 font-mono text-[10px]"
                  style={{ color: CATEGORY_META[r.category].color }}
                >
                  {r.noradId}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* legend: bottom-left on both, collapsed by default on mobile */}
      <div
        className="absolute left-2.5 max-w-[46vw] rounded-lg border border-white/10 bg-black/55 p-2.5 backdrop-blur-md md:bottom-24 md:left-5 md:max-w-none md:p-3"
        style={{ bottom: 'calc(0.625rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <button
          onClick={() => setLegendOpen((o) => !o)}
          className={`flex w-full items-center justify-between gap-2 whitespace-nowrap text-[9px] font-semibold uppercase tracking-[0.18em] text-white/40 md:gap-3 md:text-[10px] ${legendOpen ? 'mb-2' : ''}`}
        >
          Constellations
          {legendOpen ? <ChevronUp size={12} className="text-cyan-300" /> : <ChevronDown size={12} className="text-cyan-300" />}
        </button>
        <div className={`${legendOpen ? 'grid' : 'hidden'} max-h-[38vh] grid-cols-1 gap-x-5 gap-y-1.5 overflow-y-auto md:max-h-none md:grid-cols-2 md:overflow-visible`}>
          {ALL_CATS.map((c) => {
            const active = cats.has(c)
            return (
              <button
                key={c}
                onClick={() => toggleCat(c)}
                className={`flex items-center gap-2 text-left text-xs transition-opacity ${active ? 'opacity-100' : 'opacity-35'}`}
              >
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ background: CATEGORY_META[c].color, boxShadow: active ? `0 0 6px ${CATEGORY_META[c].color}` : 'none' }}
                />
                <span className="text-white/80">{CATEGORY_META[c].label}</span>
                <span className="font-mono text-[10px] text-white/35">{(counts[c] ?? 0).toLocaleString()}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* time controls: slim vertical rail on mobile/tablet, horizontal pill on wide desktop */}
      <div className={`absolute right-2 top-1/2 flex max-h-[92vh] -translate-y-1/2 flex-col items-center gap-1 overflow-y-auto rounded-full border border-white/10 bg-black/55 p-1.5 backdrop-blur-md transition-transform duration-300 lg:bottom-6 lg:left-1/2 lg:right-auto lg:top-auto lg:max-h-none lg:-translate-x-1/2 lg:translate-y-0 lg:flex-row lg:overflow-visible lg:pl-2 ${railOpen ? 'translate-x-0' : 'translate-x-[calc(100%+1rem)]'}`}>
        {/* collapse toggle */}
        <button
          onClick={() => setRailOpen(false)}
          title="Hide controls"
          className="flex h-8 w-8 items-center justify-center rounded-full text-cyan-300/70 transition-colors hover:bg-cyan-400/15 hover:text-cyan-300 lg:hidden"
        >
          <ChevronRight size={18} />
        </button>
        {/* play / pause */}
        <button
          onClick={togglePause}
          title={paused ? 'Resume' : 'Pause'}
          className={`flex h-9 w-9 items-center justify-center rounded-full transition-all lg:h-8 lg:w-8 ${
            paused
              ? 'bg-cyan-400 text-black shadow-[0_0_12px_rgba(34,211,238,0.5)]'
              : 'text-white/80 hover:bg-white/10'
          }`}
        >
          {paused ? <Play size={16} className="ml-0.5" fill="currentColor" /> : <Pause size={16} fill="currentColor" />}
        </button>

        <div className="my-1 h-px w-5 bg-white/10 lg:mx-1 lg:my-0 lg:h-5 lg:w-px" />

        {/* rate presets */}
        {RATES.map((r) => (
          <button
            key={r}
            onClick={() => applyRate(r)}
            className={`rounded-full px-1.5 py-1 font-mono text-[11px] transition-colors lg:px-3 lg:py-1 lg:text-xs ${
              !paused && rate === r ? 'bg-cyan-400/25 text-cyan-300' : 'text-white/55 hover:bg-white/10'
            }`}
          >
            {r}×
          </button>
        ))}

        {/* reset to now */}
        <button
          onClick={resetTime}
          title="Reset to current time"
          className="flex h-9 w-9 items-center justify-center rounded-full text-white/55 transition-colors hover:bg-white/10 hover:text-white lg:h-8 lg:w-8"
        >
          <RotateCcw size={14} />
        </button>

        <div className="my-1 h-px w-5 bg-white/10 lg:mx-1 lg:my-0 lg:h-5 lg:w-px" />

        {/* camera auto-rotate */}
        <div className="flex flex-col items-center gap-1 rounded-full bg-white/5 p-0.5 lg:flex-row" title="Camera auto-rotate">
          <Orbit size={13} className="my-1 text-white/40 lg:mx-1.5 lg:my-0" />
          {SPINS.map((s) => (
            <button
              key={s.label}
              onClick={() => setSpin(s.value)}
              className={`rounded-full px-1.5 py-1 text-[9px] font-medium uppercase tracking-wide transition-colors lg:px-2.5 lg:py-1 lg:text-[10px] ${
                spin === s.value ? 'bg-cyan-400/25 text-cyan-300' : 'text-white/45 hover:bg-white/10'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="my-1 h-px w-5 bg-white/10 lg:mx-1 lg:my-0 lg:h-5 lg:w-px" />

        {/* starfield toggle */}
        <button
          onClick={() => setStarsVisible((v) => !v)}
          title={starsVisible ? 'Hide background stars' : 'Show background stars'}
          className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors lg:h-8 lg:w-8 ${
            starsVisible ? 'text-cyan-300 hover:bg-white/10' : 'text-white/40 hover:bg-white/10'
          }`}
        >
          {starsVisible ? <Sparkles size={15} /> : <Sparkle size={15} />}
        </button>
      </div>

      {/* edge tab to reopen the hidden rail (mobile only) */}
      {!railOpen && (
        <button
          onClick={() => setRailOpen(true)}
          title="Show controls"
          aria-label="Show controls"
          className="absolute right-0 top-1/2 flex h-20 w-10 -translate-y-1/2 items-center justify-center rounded-l-full border border-r-0 border-cyan-400/30 bg-black/60 text-cyan-300 backdrop-blur-md shadow-[0_0_14px_rgba(34,211,238,0.25)] transition-colors hover:bg-cyan-400/15 hover:text-cyan-200 md:hidden"
        >
          <ChevronLeft size={28} />
        </button>
      )}

      {/* selected satellite panel */}
      {selected && (
        <div className="absolute bottom-24 left-3 right-3 max-h-[42vh] w-auto overflow-y-auto rounded-lg border border-white/10 bg-black/60 p-4 backdrop-blur-md md:bottom-24 md:left-auto md:right-5 md:max-h-none md:w-72 md:overflow-visible">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-sm font-semibold text-white/95">{selected.name}</div>
              <div className="mt-0.5 font-mono text-[10px] uppercase tracking-wider" style={{ color: CATEGORY_META[selected.category].color }}>
                {CATEGORY_META[selected.category].label} · #{selected.noradId}
              </div>
            </div>
            <button
              onClick={() => { sceneRef.current?.select(null); setSelected(null) }}
              className="text-white/40 hover:text-white"
            >
              ✕
            </button>
          </div>
          {/* image + source link */}
          {metaLoading && (
            <div className="mt-3 flex items-center gap-2 text-[11px] text-white/40">
              <Loader2 size={12} className="animate-spin" />
              fetching info…
            </div>
          )}
          {meta && !metaLoading && (
            <div className="mt-3">
              {meta.imageUrl ? (
                <a href={meta.pageUrl} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-md border border-white/10">
                  <img
                    src={meta.imageUrl}
                    alt={meta.title}
                    className="h-32 w-full object-cover transition-transform duration-300 hover:scale-105"
                    loading="lazy"
                    onError={(e) => { (e.target as HTMLImageElement).closest('a')!.style.display = 'none' }}
                  />
                </a>
              ) : (
                <div className="flex h-20 items-center justify-center rounded-md border border-white/10 bg-white/[0.03]">
                  <Satellite size={28} className="text-cyan-400/50" />
                </div>
              )}
              <a
                href={meta.pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-cyan-300 hover:text-cyan-200 hover:underline"
              >
                <ExternalLink size={11} />
                {meta.title}
                {meta.description ? <span className="text-white/40">· {meta.description}</span> : null}
              </a>
            </div>
          )}
          {!meta && !metaLoading && (
            <div className="mt-3 flex h-20 items-center justify-center rounded-md border border-white/10 bg-white/[0.03]">
              <Satellite size={28} className="text-cyan-400/50" />
            </div>
          )}
          {selInfo && (
            <div className="mt-3 grid grid-cols-2 gap-y-1.5 font-mono text-xs">
              <span className="text-white/40">Latitude</span>
              <span className="text-right text-cyan-200">{selInfo.lat.toFixed(3)}°</span>
              <span className="text-white/40">Longitude</span>
              <span className="text-right text-cyan-200">{selInfo.lon.toFixed(3)}°</span>
              <span className="text-white/40">Altitude</span>
              <span className="text-right text-cyan-200">{selInfo.altKm.toFixed(1)} km</span>
              <span className="text-white/40">Velocity</span>
              <span className="text-right text-cyan-200">{selInfo.velKmS.toFixed(2)} km/s</span>
              <span className="text-white/40">Period</span>
              <span className="text-right text-cyan-200">{selInfo.periodMin.toFixed(1)} min</span>
              <span className="text-white/40">Inclination</span>
              <span className="text-right text-cyan-200">{selInfo.inclination.toFixed(2)}°</span>
            </div>
          )}
          <div className="mt-3 border-t border-white/10 pt-2 text-[10px] text-white/35">
            Red = trailing orbit · white = orbit ahead · cyan circle = coverage footprint
          </div>
        </div>
      )}

      {/* hint (2xl only — needs the horizontal pill + wide margins to fit) */}
      <div className="pointer-events-none absolute bottom-6 right-5 hidden text-right text-[10px] uppercase tracking-widest text-white/25 2xl:block">
        drag · rotate&nbsp;&nbsp;scroll · zoom&nbsp;&nbsp;click · track
      </div>

      {/* loading / error overlay */}
      {!tle && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black">
          {error ? (
            <div className="max-w-md text-center">
              <div className="text-red-400">Failed to load TLE data</div>
              <div className="mt-2 font-mono text-xs text-white/40">{error}</div>
            </div>
          ) : (
            <>
              <div className="h-10 w-10 animate-spin rounded-full border-2 border-cyan-400/30 border-t-cyan-400" />
              <div className="mt-5 text-sm tracking-[0.3em] text-white/60">FETCHING TLE FROM CELESTRAK…</div>
              <div className="mt-2 text-[11px] text-white/30">~12,000 active satellites · no API key required</div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
