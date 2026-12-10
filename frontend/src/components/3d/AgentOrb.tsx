import type { CSSProperties } from 'react'

type AgentOrbStatus = 'running' | 'done' | 'failed' | 'pending'

type AgentOrbProps = {
  status: AgentOrbStatus
}

export function AgentOrb({ status }: AgentOrbProps) {
  const baseClass =
    'inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/20 shadow-[inset_0_1px_2px_rgba(255,255,255,0.35)]'

  let className = `${baseClass} bg-[radial-gradient(circle_at_35%_35%,#60a5fa,#2563eb_60%,#1e3a8a)]`
  let style: CSSProperties = {}

  if (status === 'running') {
    className += ' animate-[orbPulse_2s_ease-in-out_infinite]'
  }

  if (status === 'done') {
    className += ' opacity-60 grayscale-[20%]'
  }

  if (status === 'failed') {
    className = `${baseClass} animate-[flicker_0.15s_steps(2,end)_infinite] bg-[radial-gradient(circle_at_35%_35%,#fb7185,#e11d48_60%,#881337)]`
    style = { boxShadow: '0 0 14px rgba(225,29,72,0.35), inset 0 1px 2px rgba(255,255,255,0.2)' }
  }

  if (status === 'pending') {
    className += ' opacity-35'
  }

  return <span aria-hidden="true" className={className} style={style} />
}
