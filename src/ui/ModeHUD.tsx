import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useStore } from '../state/store'
import { visualModeLabel } from '../visualModes'
import { useCompact } from './useCompact'

const TAP_HINT_KEY = 'spectra.tapHintSeen'

const REACTIVITY_LABEL: Record<string, string> = {
  steady: 'STEADY',
  subtle: 'SUBTLE',
  balanced: 'BALANCED',
  intense: 'INTENSE',
  frenetic: 'FRENETIC',
}

export function ModeHUD() {
  const reactivity = useStore((s) => s.devParams.reactivity)
  const visualMode = useStore((s) => s.devParams.visualMode)
  const compact = useCompact()
  const prevReactivity = useRef(reactivity)
  const prevVisual = useRef(visualMode)
  const [key, setKey] = useState(0)
  const [label, setLabel] = useState(REACTIVITY_LABEL[reactivity] ?? reactivity.toUpperCase())
  const [hint, setHint] = useState(false)

  const show = (text: string) => {
    setLabel(text)
    setKey((k) => k + 1)
  }

  useEffect(() => {
    if (reactivity !== prevReactivity.current) {
      prevReactivity.current = reactivity
      show(REACTIVITY_LABEL[reactivity] ?? reactivity.toUpperCase())
    }
  }, [reactivity])

  // On a phone a tap changes the visual with no menu open, so name what it
  // landed on. Desktop changes come from a labelled select (or the curated show,
  // which has its own HUD), so they stay quiet.
  useEffect(() => {
    if (visualMode !== prevVisual.current) {
      prevVisual.current = visualMode
      if (compact) {
        // The first tap is the hint understood, so it gives way to the name.
        setHint(false)
        show(visualModeLabel(visualMode).toUpperCase())
      }
    }
  }, [visualMode, compact])

  // Once per device: the first time the visualizer opens on a phone, say how
  // tapping works, since a tap used to only bring the controls back.
  useEffect(() => {
    if (!compact) return
    try {
      if (localStorage.getItem(TAP_HINT_KEY)) return
      localStorage.setItem(TAP_HINT_KEY, '1')
    } catch {
      return
    }
    setHint(true)
    const id = window.setTimeout(() => setHint(false), 4200)
    return () => window.clearTimeout(id)
  }, [compact])

  if (hint) {
    return (
      <div style={{ ...toast, ...hintStyle }} data-testid="tap-hint">
        TAP TO CHANGE VISUAL<br />
        <span style={hintSub}>left side: back · top edge: controls</span>
      </div>
    )
  }

  if (key === 0) return null

  return (
    <div key={key} style={toast} data-testid="mode-toast">
      {label}
    </div>
  )
}

const toast: CSSProperties = {
  position: 'fixed',
  top: '50%',
  left: '50%',
  transform: 'translateX(-50%) translateY(-50%)',
  background: 'rgba(3,3,3,0.82)',
  backdropFilter: 'blur(16px)',
  WebkitBackdropFilter: 'blur(16px)',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: 8,
  padding: '10px 18px',
  fontSize: 12,
  fontWeight: 700,
  fontFamily: 'var(--font-mono)',
  letterSpacing: '0.12em',
  color: '#fff',
  zIndex: 100,
  pointerEvents: 'none',
  animation: 'modeToast 1.6s ease forwards',
}

const hintStyle: CSSProperties = {
  textAlign: 'center',
  lineHeight: 1.7,
  animation: 'modeToast 4.2s ease forwards',
}

const hintSub: CSSProperties = {
  fontWeight: 500,
  letterSpacing: '0.06em',
  opacity: 0.7,
  textTransform: 'uppercase',
  fontSize: 10,
}
