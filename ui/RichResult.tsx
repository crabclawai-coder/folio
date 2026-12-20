import type { Fragment } from '../core/formula'
import type { CSSProperties } from 'react'
import { tints, isTint } from '../core/art'
import { isPageLink } from '../core/types'
import { useApp } from './common'
export function RichResult({ parts }: { parts: Fragment[] }) {
  const { nav, act } = useApp()
  return (
    <span className="cell-read rich-result">
      {parts.map(({ text, marks, href }, i) => {
        const style: CSSProperties = {}
        for (const m of marks) {
          if (m === 'b') style.fontWeight = 700
          if (m === 'i') style.fontStyle = 'italic'
          if (m === 'c') {
            style.fontFamily = 'ui-monospace,monospace'
            style.background = 'var(--hover)'
          }
          if (m === 'u' || m === 's')
            style.textDecoration = [style.textDecoration, m === 'u' ? 'underline' : 'line-through']
              .join(' ')
              .trim()
          const tint = m.replace(/_background$/, '').replace('gray', 'grey')
          if (isTint(tint)) {
            if (m.endsWith('_background')) style.backgroundColor = tints[tint] + '35'
            else style.color = tints[tint]
          }
        }
        return href && (isPageLink(href) || /^https?:\/\//i.test(href)) ? (
          <button
            className="formula-link"
            key={i}
            style={style}
            title={href}
            onClick={(e) => {
              e.stopPropagation()
              if (isPageLink(href)) void nav(href)
              else void act('external', href)
            }}
          >
            {text}
          </button>
        ) : (
          <span key={i} style={style}>
            {text}
          </span>
        )
      })}
    </span>
  )
}
