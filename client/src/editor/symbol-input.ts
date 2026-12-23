import * as monaco from 'monaco-editor'
import { candidates, expansion, qwerty, type SymbolEntry } from './symbols'

type Editor = monaco.editor.IStandaloneCodeEditor

export function insertSymbol(
  editor: Editor,
  entry: SymbolEntry,
  replace?: monaco.Range,
  suffix = '',
) {
  const range = replace ?? editor.getSelection()
  const model = editor.getModel()
  if (!model || !range || editor.getOption(monaco.editor.EditorOption.readOnly))
    return
  const [left, right] = expansion(entry).split('$CURSOR')
  const inside =
    right !== undefined && !replace ? model.getValueInRange(range) : ''
  const text = left + inside + (right ?? '') + suffix
  const offset =
    model.getOffsetAt(range.getStartPosition()) +
    (right !== undefined && !inside && !suffix ? left.length : text.length)
  editor.pushUndoStop()
  editor.executeEdits(
    'lean.symbol',
    [{ range, text, forceMoveMarkers: true }],
    () => [monaco.Selection.fromPositions(model.getPositionAt(offset))],
  )
  editor.pushUndoStop()
  editor.focus()
  editor.revealPositionInCenterIfOutsideViewport(editor.getPosition()!)
}

// Scan only when a leader starts a shortcut. Comments can nest and both
// comments and strings may span lines.
function inCode(model: monaco.editor.ITextModel, start: monaco.Position) {
  const before = model.getValueInRange(
    new monaco.Range(1, 1, start.lineNumber, start.column),
  )
  let depth = 0
  let quoted = false
  for (let i = 0; i < before.length; i++) {
    const pair = before.slice(i, i + 2)
    if (quoted) {
      if (before[i] === '\\') i++
      else if (before[i] === '"') quoted = false
    } else if (pair === '/-') {
      depth++
      i++
    } else if (depth && pair === '-/') {
      depth--
      i++
    } else if (!depth) {
      if (pair === '--') {
        i = before.indexOf('\n', i)
        if (i < 0) return false
      } else if (before.startsWith("'\"'", i)) i += 2
      else if (before[i] === '"') quoted = true
    }
  }
  return !quoted && !depth
}

export function installSymbolInput(
  editor: Editor,
  leader: string,
  ko: boolean,
) {
  const root = editor.getDomNode()!
  const menu = document.createElement('div')
  menu.className = 'symbol-suggestions'
  menu.setAttribute('role', 'listbox')
  menu.setAttribute('aria-label', ko ? '기호 후보' : 'Symbol suggestions')
  let composing = false
  let active:
    | {
        range: monaco.Range
        entries: SymbolEntry[]
        prefix: string
        index: number
      }
    | undefined
  const widget: monaco.editor.IContentWidget = {
    getId: () => 'lean.symbols',
    getDomNode: () => menu,
    suppressMouseDown: true,
    getPosition: () =>
      active
        ? {
            position: active.range.getEndPosition(),
            preference: [
              monaco.editor.ContentWidgetPositionPreference.BELOW,
              monaco.editor.ContentWidgetPositionPreference.ABOVE,
            ],
          }
        : null,
  }
  editor.addContentWidget(widget)
  function close() {
    if (!active) return
    active = undefined
    editor.layoutContentWidget(widget)
  }
  function accept(index: number, suffix = '') {
    if (!active) return
    const { range, entries } = active
    close()
    insertSymbol(editor, entries[index], range, suffix)
  }
  function draw() {
    if (!active) return
    const { entries, index } = active
    menu.replaceChildren(
      ...entries.map((entry, i) => {
        const button = document.createElement('button')
        button.type = 'button'
        button.setAttribute('role', 'option')
        button.setAttribute('aria-selected', String(i === index))
        const symbol = document.createElement('b')
        symbol.textContent = entry.glyph
        const key = document.createElement('kbd')
        key.textContent = '\\' + entry.key
        button.append(symbol, key, ko ? entry.ko : entry.en)
        button.onclick = () => accept(i)
        return button
      }),
    )
    menu.scrollTop = 0
    editor.layoutContentWidget(widget)
  }
  const leaders = ['\\', '₩', leader].filter(Boolean)
  function update(typed: string) {
    const selection = editor.getSelection()
    const model = editor.getModel()
    if (
      !model ||
      !selection?.isEmpty() ||
      editor.getSelections()?.length !== 1 ||
      !editor.hasTextFocus()
    )
      return close()
    const { lineNumber, column } = selection.getPosition()
    const line = model.getLineContent(lineNumber).slice(0, column - 1)
    const at = Math.max(...leaders.map((l) => line.lastIndexOf(l)))
    if (at < 0 || column - at > 50) return close()
    if (at > 0 && leaders.includes(line[at - 1])) return close()
    const range = new monaco.Range(lineNumber, at + 1, lineNumber, column)
    if (
      !active?.range.getStartPosition().equals(range.getStartPosition()) &&
      !inCode(model, range.getStartPosition())
    )
      return close()
    const prefix = qwerty(line.slice(at + 1))
    const entries = candidates(prefix)
    // A delimiter completes an exact shortcut, including punctuation typed
    // without an intervening space (e.g. \tau)).
    if (!entries.length) {
      if (
        !composing &&
        typed.length === 1 &&
        /[\s,.;:(){}+=*/\]-]/.test(typed)
      ) {
        const previous = candidates(prefix.slice(0, -1))[0]
        if (previous && previous.key === prefix.slice(0, -1)) {
          close()
          insertSymbol(editor, previous, range, typed)
        }
      }
      return close()
    }
    active = { range, prefix, entries: entries.slice(0, 8), index: 0 }
    // Keep Lean's eager expansion for unambiguous non-palette shortcuts.
    if (
      !composing &&
      entries.length === 1 &&
      entries[0].key === prefix &&
      entries[0].eager
    )
      return accept(0)
    draw()
  }
  function keydown(event: KeyboardEvent) {
    if (
      !active ||
      event.isComposing ||
      composing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return
    const { key } = event
    if (!['Escape', 'Tab', 'Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(key))
      return
    if (!active.prefix && ['Tab', 'Enter', ' '].includes(key)) {
      close()
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    if (key === 'Escape') close()
    else if (key === 'ArrowDown' || key === 'ArrowUp') {
      const length = active.entries.length
      active.index =
        (active.index + length + (key === 'ArrowDown' ? 1 : -1)) % length
      for (const [i, option] of Array.from(menu.children).entries()) {
        option.setAttribute('aria-selected', String(i === active.index))
        if (i === active.index) option.scrollIntoView({ block: 'nearest' })
      }
    } else accept(active.index, key === ' ' ? ' ' : '')
  }
  // Capture before Monaco's Tab, suggestion and newline bindings.
  root.addEventListener('keydown', keydown, true)
  const disposables = [
    editor.onDidCompositionStart(() => {
      composing = true
    }),
    editor.onDidCompositionEnd(() => {
      composing = false
      if (active) update('')
    }),
    editor.onDidChangeModelContent((event) => {
      const model = editor.getModel()
      if (
        !model ||
        event.isFlush ||
        event.isUndoing ||
        event.isRedoing ||
        event.changes.length !== 1
      )
        return close()
      const change = event.changes[0]
      if (!active && !leaders.some((l) => change.text.includes(l))) return
      // Monaco publishes model changes before the final cursor position.
      queueMicrotask(() => {
        if (
          editor.getModel() !== model ||
          event.versionId !== model.getVersionId()
        )
          return
        const end = model.getPositionAt(change.rangeOffset + change.text.length)
        if (editor.getPosition()?.equals(end)) update(change.text)
        else close()
      })
    }),
    editor.onDidBlurEditorText(close),
    editor.onDidChangeModel(close),
    editor.onDidChangeCursorSelection((event) => {
      if (composing || event.reason === monaco.editor.CursorChangeReason.NotSet)
        return
      if (
        active &&
        !event.selection.equalsRange(
          monaco.Range.fromPositions(active.range.getEndPosition()),
        )
      )
        close()
    }),
  ]
  return () => {
    root.removeEventListener('keydown', keydown, true)
    disposables.forEach((d) => d.dispose())
    editor.removeContentWidget(widget)
  }
}
