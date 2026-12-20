import { safeSrc } from '@/lib/safeSrc'
import { useState } from 'react'

interface AvatarProps {
  src?: string | null
  name?: string | null
  size?: 'sm' | 'md' | 'lg' | 'xl'
}

export function Avatar({ src, name, size = 'md' }: AvatarProps) {
  const [failed, setFailed] = useState(false)
  const cls = size === 'md' ? 'avatar' : `avatar avatar--${size}`
  return (
    <span className={`${cls}${src && !failed ? '' : ' avatar--default'}`} aria-hidden={!name}>
      {src && !failed ? (
        <img src={safeSrc(src)} alt={name ? `${name}'s avatar` : ''} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <svg viewBox="0 0 40 40" width="100%" height="100%" aria-hidden focusable="false">
          <circle cx="20" cy="15" r="7.5" fill="currentColor" />
          <path d="M5 40c0-9 6.5-14 15-14s15 5 15 14z" fill="currentColor" />
        </svg>
      )}
    </span>
  )
}
