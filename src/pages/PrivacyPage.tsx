import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

// Single source of truth: public/privacy-he.md and public/privacy-en.md
const PrivacyPage: React.FC = () => {
  const { i18n } = useTranslation()
  const navigate = useNavigate()
  const isRtl = i18n.language === 'he'
  const file = isRtl ? '/privacy-he.md' : '/privacy-en.md'
  // Result is keyed by file, so switching language shows the spinner until the new text arrives
  const [result, setResult] = useState<{ file: string; text: string | null; failed: boolean } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(file)
      .then(r => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then(text => { if (!cancelled) setResult({ file, text, failed: false }) })
      .catch(() => { if (!cancelled) setResult({ file, text: null, failed: true }) })
    return () => { cancelled = true }
  }, [file])

  const current = result?.file === file ? result : null
  const markdown = current?.text ?? null
  const failed = current?.failed ?? false

  return (
    <div className="min-h-screen bg-[#f0f7f4] p-4">
      <div className="max-w-2xl mx-auto bg-white rounded-2xl shadow p-6" dir={isRtl ? 'rtl' : 'ltr'}>
        <button onClick={() => navigate(-1)} className="text-[#2d6a4f] text-sm mb-4 hover:underline">
          {isRtl ? '→ חזרה' : '← Back'}
        </button>

        {failed ? (
          <p className="text-sm text-red-600">
            {isRtl ? 'לא ניתן לטעון את מדיניות הפרטיות. נסה שוב מאוחר יותר.' : 'Could not load the privacy policy. Please try again later.'}
          </p>
        ) : markdown === null ? (
          <div className="flex justify-center py-10">
            <div className="w-6 h-6 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <MarkdownView source={markdown} />
        )}
      </div>
    </div>
  )
}

// ─── Minimal Markdown renderer (headings, paragraphs, lists, tables, **bold**) ───
// Renders React elements only (no innerHTML), so file content can't inject markup.

function renderInline(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part, i) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={i} className="font-semibold text-gray-800">{part.slice(2, -2)}</strong>
      : <React.Fragment key={i}>{part}</React.Fragment>
  )
}

const splitRow = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())

const MarkdownView: React.FC<{ source: string }> = ({ source }) => {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const blocks: React.ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) { i++; continue }

    if (trimmed.startsWith('# ')) {
      blocks.push(<h1 key={i} className="text-xl font-bold text-[#2d6a4f] mb-2">{renderInline(trimmed.slice(2))}</h1>)
      i++
      continue
    }

    if (trimmed.startsWith('## ')) {
      blocks.push(<h2 key={i} className="text-base font-bold text-gray-800 mt-6 mb-2">{renderInline(trimmed.slice(3))}</h2>)
      i++
      continue
    }

    if (trimmed.startsWith('### ')) {
      blocks.push(<h3 key={i} className="text-sm font-bold text-gray-800 mt-4 mb-1">{renderInline(trimmed.slice(4))}</h3>)
      i++
      continue
    }

    // Any other line starting with '#' (e.g. '####'): render as plain text so the loop always advances
    if (trimmed.startsWith('#')) {
      blocks.push(<p key={i} className="text-sm font-semibold text-gray-800 my-2">{renderInline(trimmed.replace(/^#+\s*/, ''))}</p>)
      i++
      continue
    }

    if (trimmed.startsWith('- ')) {
      const items: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('- ')) {
        items.push(lines[i].trim().slice(2))
        i++
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc ps-5 space-y-1 my-2 text-sm text-gray-700">
          {items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}
        </ul>
      )
      continue
    }

    if (trimmed.startsWith('|')) {
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = splitRow(lines[i])
        if (!cells.every(c => /^:?-{3,}:?$/.test(c))) rows.push(cells) // skip the |---| separator
        i++
      }
      const [head, ...body] = rows
      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto my-3">
          <table className="w-full text-xs border border-gray-200">
            <thead className="bg-gray-50">
              <tr>{head.map((c, j) => <th key={j} className="text-start font-semibold text-gray-700 px-2 py-1.5 border-b border-gray-200">{renderInline(c)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k} className="border-t border-gray-100 align-top">
                  {r.map((c, j) => <td key={j} className="px-2 py-1.5 text-gray-600">{renderInline(c)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }

    // Paragraph: consecutive non-special lines
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#|- |\|)/.test(lines[i].trim())) {
      para.push(lines[i].trim())
      i++
    }
    blocks.push(<p key={`p-${i}`} className="text-sm text-gray-700 my-2 leading-relaxed">{renderInline(para.join(' '))}</p>)
  }

  return <div>{blocks}</div>
}

export default PrivacyPage
