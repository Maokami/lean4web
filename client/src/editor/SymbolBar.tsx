import { useEffect, useRef, useState } from 'react'
import type { editor as monaco } from 'monaco-editor'
import { categories, searchSymbols, type SymbolEntry } from './symbols'
import { insertSymbol, installSymbolInput } from './symbol-input'
import '../css/Symbols.css'
import { lightThemes, type Theme } from '../settings/settings-types'

const language =
  new URLSearchParams(location.search).get('lang') ??
  new URLSearchParams(location.hash.slice(1)).get('lang') ??
  navigator.language
const ko = language.toLowerCase().startsWith('ko')
const label = (korean: string, english: string) => (ko ? korean : english)

function Guide() {
  return (
    <div className="symbol-guide">
      <strong>{label('입력 도움말', 'Input guide')}</strong>
      <p>
        <code>\to</code> + <kbd>Space</kbd> / <kbd>Tab</kbd> / <kbd>Enter</kbd>{' '}
        → <b>→</b>
      </p>
      <p>
        {label(
          '₩ 키와 한글 두벌식도 인식합니다.',
          'The won key and Korean Dubeolsik work too.',
        )}{' '}
        <code>₩to</code> · <code>\ㅅㅐ</code> → <b>→</b>
      </p>
      <p>
        <code>\[[</code> · <code>\llbracket</code> + <kbd>Tab</kbd> → <b>⟦⟧</b>
      </p>
      <p>
        {label(
          '텍스트를 선택하고 괄호를 누르면 선택 영역을 감쌉니다.',
          'Select text and click a bracket pair to wrap it.',
        )}
      </p>
      <table>
        <thead>
          <tr>
            <th>{label('ASCII로 입력 가능', 'ASCII works')}</th>
            <th>{label('기호로 입력', 'Use symbols')}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>
                fun x =&gt; x + 1<br />
                Nat -&gt; Nat
                <br />a &lt;= b<br />a &gt;= b<br />a != b
              </code>
            </td>
            <td>
              ∀ ∃ ∧ ∨ ¬ ↦<br />
              ⟨a, b⟩
              <br />
              ⟦e⟧
              <br />⊢
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        {label(
          '!= 는 Bool 비교이고 ≠ 는 명제입니다.',
          '!= returns Bool, while ≠ is a proposition.',
        )}
      </p>
    </div>
  )
}

export function SymbolBar({
  editor,
  leader,
  theme,
}: {
  editor: monaco.IStandaloneCodeEditor
  leader: string
  theme: Theme
}) {
  const [open, setOpen] = useState(true)
  const [category, setCategory] = useState(0)
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const help = useRef<HTMLDetailsElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const results = searchSymbols(query, category)
  const search = label('기호 검색', 'Search')
  useEffect(() => installSymbolInput(editor, leader, ko), [editor, leader])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing) return
      if ((event.ctrlKey || event.metaKey) && event.code === 'Semicolon') {
        event.preventDefault()
        event.stopPropagation()
        setOpen(true)
        requestAnimationFrame(() => input.current?.select())
      }
      if (
        event.key === 'Escape' &&
        bar.current?.contains(event.target as Node)
      ) {
        event.preventDefault()
        event.stopPropagation()
        if (help.current) help.current.open = false
        setQuery('')
        editor.focus()
      }
    }
    function dismiss(event: PointerEvent) {
      if (help.current && !help.current.contains(event.target as Node))
        help.current.open = false
    }
    document.addEventListener('keydown', shortcut, true)
    document.addEventListener('pointerdown', dismiss)
    return () => {
      document.removeEventListener('keydown', shortcut, true)
      document.removeEventListener('pointerdown', dismiss)
    }
  }, [editor])

  function insert(entry: SymbolEntry) {
    insertSymbol(editor, entry)
    setQuery('')
  }
  return (
    <div
      ref={bar}
      className="symbol-bar"
      lang={ko ? 'ko' : 'en'}
      style={{ colorScheme: lightThemes.includes(theme) ? 'light' : 'dark' }}
    >
      <button
        type="button"
        className="symbol-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label('기호', 'Symbols')} {open ? '▾' : '▸'}
      </button>
      {open && (
        <>
          <select
            aria-label={label('분류', 'Category')}
            value={category}
            onChange={(event) => {
              setCategory(Number(event.target.value))
              setQuery('')
            }}
          >
            {categories.map(([k, en], i) => (
              <option key={en} value={i}>
                {label(k, en)}
              </option>
            ))}
          </select>
          <input
            type="search"
            aria-label={search}
            placeholder={search}
            title={search + ' (Ctrl/⌘ + ;)'}
            ref={input}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.nativeEvent.isComposing &&
                results[0]
              ) {
                event.preventDefault()
                event.stopPropagation()
                insert(results[0])
              }
            }}
          />
          <div className="symbol-chips" key={category + query}>
            {results.map((entry) => {
              const hint = '\\' + entry.key + ' · ' + label(entry.ko, entry.en)
              return (
                <button
                  type="button"
                  title={hint}
                  aria-label={entry.glyph + ' ' + hint}
                  key={entry.glyph}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insert(entry)}
                >
                  {entry.glyph}
                  {query && <kbd>{'\\' + entry.key}</kbd>}
                </button>
              )
            })}
            {!results.length && (
              <span>{label('검색 결과 없음', 'No matches')}</span>
            )}
          </div>
          <details ref={help}>
            <summary aria-label={label('입력 도움말', 'Input guide')}>
              ?
            </summary>
            <Guide />
          </details>
        </>
      )}
    </div>
  )
}
