import * as monaco from 'monaco-editor'
import { endsInCharacterQuoteEscape, inCode } from './symbol-context'
import {
  candidates,
  expansion,
  qwerty,
  replacementAtLeader,
  shortcutLeaderAt,
  type SymbolEntry,
} from './symbols'

type Editor = monaco.editor.IStandaloneCodeEditor

const insertingSymbol = new WeakSet<Editor>()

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
  // Model listeners run synchronously during executeEdits.
  insertingSymbol.add(editor)
  try {
    editor.executeEdits(
      'lean.symbol',
      [{ range, text, forceMoveMarkers: true }],
      () => [monaco.Selection.fromPositions(model.getPositionAt(offset))],
    )
  } finally {
    insertingSymbol.delete(editor)
  }
  editor.pushUndoStop()
  editor.focus()
  editor.revealPositionInCenterIfOutsideViewport(editor.getPosition()!)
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
  let pendingAccept: { entry: SymbolEntry; start: monaco.Position } | undefined
  let active:
    | {
        range: monaco.Range
        entries: SymbolEntry[]
        prefix: string
        index: number
        navigated: boolean
        autoClose: string
        adjacent: boolean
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
    const entry = entries[index]
    if (composing) {
      pendingAccept = { entry, start: range.getStartPosition() }
      return
    }
    close()
    insertSymbol(editor, entry, range, suffix)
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
        key.textContent = (leader || '\\') + entry.key
        button.append(symbol, key, ko ? entry.ko : entry.en)
        button.onmousedown = (event) => event.preventDefault()
        button.onclick = () => accept(i)
        return button
      }),
    )
    menu.scrollTop = 0
    editor.layoutContentWidget(widget)
  }
  const leaders = leader === '\\' ? ['\\', '₩'] : [leader].filter(Boolean)
  function update(
    typed: string,
    autoClose = '',
    committed = false,
    adjacent = false,
  ) {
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
    const fullLine = model.getLineContent(lineNumber)
    const line = fullLine.slice(0, column - 1)
    // Only the current input or an open shortcut can introduce a leader.
    // This keeps confirmed output inert even after moving the cursor or editing.
    const lastLine = typed.slice(typed.lastIndexOf('\n') + 1)
    const typedFrom = line.length - lastLine.length
    const previousStart =
      active?.range.getStartPosition() ??
      (committed ? pendingAccept?.start : undefined)
    const at = shortcutLeaderAt(
      line,
      leaders,
      typedFrom,
      previousStart?.lineNumber === lineNumber
        ? previousStart.column - 1
        : undefined,
    )
    if (at < 0 || column - at > 50) return close()
    const matchedLeader = leaders.find((value) => line.startsWith(value, at))!
    const range = new monaco.Range(lineNumber, at + 1, lineNumber, column)
    const start = range.getStartPosition()
    const continuing = active?.range.getStartPosition().equals(start)
      ? active
      : undefined
    const adjacentShortcut = adjacent || (continuing?.adjacent ?? false)
    if (
      !adjacentShortcut &&
      !continuing &&
      (active || at > typedFrom) &&
      leaders.some((value) => line.slice(0, at).endsWith(value))
    )
      return close()
    if (!continuing) {
      const previousLines = model.getValueInRange(
        new monaco.Range(1, 1, lineNumber, 1),
      )
      // Check the leader's context and the character prefix typed up to the cursor.
      if (
        !inCode(
          previousLines + fullLine,
          previousLines.length + at,
          previousLines.length + line.length,
        )
      )
        return close()
    }
    if (committed && pendingAccept?.start.equals(start)) {
      const { entry } = pendingAccept
      close()
      return insertSymbol(editor, entry, range)
    }
    const shortcut = line.slice(at + matchedLeader.length)
    const prefix = qwerty(shortcut)
    if (!composing && autoClose) {
      const paired = prefix + autoClose
      const pair = candidates(paired).find((entry) => entry.key === paired)
      // An ASCII pair such as [] can still become a longer shortcut.
      if (
        pair &&
        pair.glyph !== paired &&
        expansion(pair).includes('$CURSOR')
      ) {
        close()
        return insertSymbol(
          editor,
          pair,
          new monaco.Range(
            lineNumber,
            at + 1,
            lineNumber,
            column + autoClose.length,
          ),
        )
      }
    }
    const entries = candidates(prefix)
    if (!entries.length) {
      // A key that cannot extend an exact shortcut terminates it.
      if (!composing && typed.length === 1 && shortcut.endsWith(typed)) {
        const previous = qwerty(shortcut.slice(0, -1))
        const exact = candidates(previous).find(
          (entry) => entry.key === previous,
        )
        if (exact) {
          close()
          return insertSymbol(editor, exact, range, typed)
        }
      }
      return close()
    }
    active = {
      range,
      prefix,
      entries: entries.slice(0, 8),
      index: 0,
      navigated: false,
      autoClose,
      adjacent: adjacentShortcut,
    }
    // Leave adjacent candidates active so Tab commits them even when unique.
    if (
      !composing &&
      !active.adjacent &&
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
    if (!active.prefix && key === ' ' && !active.navigated) {
      close()
      return
    }
    if (key === 'Enter' && !active.navigated) {
      if (active.entries[0].key === active.prefix) accept(0)
      else close()
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    if (key === 'Escape') close()
    else if (key === 'ArrowDown' || key === 'ArrowUp') {
      active.navigated = true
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
      pendingAccept = undefined
      composing = true
    }),
    editor.onDidCompositionEnd(() => {
      composing = false
      const model = editor.getModel()
      queueMicrotask(() => {
        if (!composing && editor.getModel() === model) {
          if (active || pendingAccept) update('', '', true)
          pendingAccept = undefined
        }
      })
    }),
    editor.onDidChangeModelContent((event) => {
      if (insertingSymbol.has(editor)) {
        pendingAccept = undefined
        return close()
      }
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
      const quotePair = change.text === '""'
      if (
        !quotePair &&
        !active &&
        !leaders.some((l) => change.text.includes(l))
      )
        return
      // Monaco publishes model changes before the final cursor position.
      queueMicrotask(() => {
        if (
          editor.getModel() !== model ||
          event.versionId !== model.getVersionId()
        )
          return
        const position = editor.getPosition()
        if (!position) return close()
        const offset = model.getOffsetAt(position)
        const end = change.rangeOffset + change.text.length
        if (offset < change.rangeOffset || offset > end) return close()
        const typed = change.text.slice(0, offset - change.rangeOffset)
        const insertedClose = change.text.slice(typed.length)
        if (quotePair && typed === '"') {
          const lineEnd = new monaco.Position(
            position.lineNumber,
            model.getLineMaxColumn(position.lineNumber),
          )
          const source = model.getValueInRange(
            monaco.Range.fromPositions(new monaco.Position(1, 1), lineEnd),
          )
          if (endsInCharacterQuoteEscape(source, offset)) {
            // Monaco pairs double quotes even inside this unfinished escape.
            close()
            editor.executeEdits(
              'lean.symbol',
              [
                {
                  range: monaco.Range.fromPositions(
                    position,
                    model.getPositionAt(end),
                  ),
                  text: '',
                },
              ],
              [monaco.Selection.fromPositions(position)],
            )
            return
          }
        }
        // Only consume closers generated by typing an opening bracket.
        if (
          insertedClose &&
          !(
            (typed === '[' && insertedClose === ']') ||
            (typed === '<' && insertedClose === '>') ||
            (typed === '(' && insertedClose === ')') ||
            (typed === '{' && insertedClose === '}')
          )
        )
          return close()
        const changeRange = monaco.Range.lift(change.range)
        const previous = active?.range
          .getEndPosition()
          .equals(changeRange.getStartPosition())
          ? active
          : undefined
        const autoClose = insertedClose + (previous?.autoClose ?? '')
        if (!composing && previous && changeRange.isEmpty()) {
          const replacement = replacementAtLeader(
            model.getValueInRange(previous.range),
            typed,
            leaders,
          )
          if (replacement) {
            const { entry, suffix } = replacement
            const range = monaco.Range.fromPositions(
              previous.range.getStartPosition(),
              position,
            )
            close()
            insertSymbol(editor, entry, range, suffix)
            if (suffix) update(suffix, autoClose, false, true)
            return
          }
        }
        update(typed, autoClose)
      })
    }),
    editor.onDidBlurEditorText(close),
    editor.onDidChangeModel(() => {
      pendingAccept = undefined
      composing = false
      close()
    }),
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
