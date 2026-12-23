import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  endsInCharacterQuoteEscape,
  inCode,
} from '../src/editor/symbol-context.ts'
import {
  searchSymbols,
  qwerty,
  candidates,
  categories,
  expansion,
  shortcutLeaderAt,
  replacementAtLeader,
} from '../src/editor/symbols.ts'

test('Dubeolsik decodes compatibility jamo, syllables and compound finals', () => {
  for (const [input, key, glyph] of [
    ['ㅅㅐ', 'to', '→'],
    ['ㄹㅐㄱ미ㅣ', 'forall', '∀'],
    ['ㄷㅌㅑㄴㅅㄴ', 'exists', '∃'],
    ['ㅡㅁㅔㄴㅅㅐ', 'mapsto', '↦'],
    ['ㅣ므ㅠㅇㅁ', 'lambda', 'λ'],
    ['무ㅇ', 'and', '∧'],
    ['ㅐㄱ', 'or', '∨'],
    ['ㅜㅐㅅ', 'not', '¬'],
    ['새', 'to', '→'],
    ['랙미ㅣ', 'forall', '∀'],
  ]) {
    assert.equal(qwerty(input), key)
    assert.equal(candidates(key)[0].glyph, glyph)
  }
  assert.equal(qwerty('값과'), 'rkqtrhk')
})

test('category entries use their Lean shortcut and preserve paired cursors', () => {
  categories.forEach(([, , glyphs], i) => {
    const entries = searchSymbols('', i)
    assert.equal(entries.map((e) => e.glyph).join(' '), glyphs)
    for (const entry of entries)
      assert.equal(candidates(entry.key)[0].glyph, entry.glyph)
  })
  assert.equal(expansion(searchSymbols('의미')[0]), '⟦$CURSOR⟧')
})

test('meaning, shortcut, ASCII and case-sensitive searches', () => {
  for (const [term, glyph] of Object.entries({
    모든: '∀',
    합성: '∘',
    arrow: '→',
    forall: '∀',
    ' angle': '⟨⟩',
    '\\llbracket': '⟦⟧',
    '\\_1': '₁',
    '\\Gamma': 'Γ',
    '->': '→',
    '=>': '⇒',
    '<-': '←',
    '<->': '↔',
    '/\\': '∧',
    '\\/': '∨',
    '~': '¬',
    '<=': '≤',
    '>=': '≥',
    '!=': '≠',
    '[|': '⟦⟧',
    '|]': '⟦⟧',
    '<|': '⟨⟩',
    '|>': '⟨⟩',
    and: '∧',
    or: '∨',
    not: '¬',
    lub: '⊔',
  }))
    assert.equal(searchSymbols(term)[0]?.glyph, glyph, term)
})

test('Lean raw strings close only with their matching quote and hashes', () => {
  for (const [opening, inside, closing] of [
    ['r"', 'x\\', '"'],
    ['r#"', 'x" ₩to ', '"#'],
    ['r##"', 'x"#\n\\to ', '"##'],
    ['r###"', 'x"## /- --\n', '"###'],
  ]) {
    const source = '#eval ' + opening + inside
    assert.equal(inCode(source), false, source)
    assert.equal(inCode(source + closing + ' '), true, source + closing)
  }
  assert.equal(inCode('r"'), false)
  assert.equal(inCode('identifier"escaped\\" ₩to '), false)
  assert.equal(inCode('identifier"escaped\\" ₩to " '), true)
  assert.equal(inCode(`'"' `), true)
  assert.equal(inCode('/- /- r#" -/ '), false)
  assert.equal(inCode('/- /- r#" -/ -/ '), true)
  assert.equal(inCode('-- r#" ₩to'), false)
  assert.equal(inCode('-- r#"\n'), true)
})

test('escaped identifiers do not open comments or strings', () => {
  for (const identifier of ['«a"b»', '«a/-b»', '«a--b»', "«a'b»"]) {
    const source = 'def ' + identifier + ' := 1\n#check Nat \\to Nat'
    assert.equal(inCode(source, source.indexOf('\\to')), true, source)
    assert.equal(inCode(source, 7), true, source)
  }
  for (const source of ['«\n#check Nat \\to Nat', '«\r\n#check Nat \\to Nat »'])
    assert.equal(inCode(source, source.indexOf('\\to')), true, source)
  assert.equal(inCode('«a"\n»'), false)
  assert.equal(inCode('«a"\r»'), false)
})

test('closed character literals protect delimiters and reject shortcuts inside', () => {
  for (const literal of [
    "'\"'",
    "'\\''",
    "'\\\\'",
    "'\\x22'",
    "'\\u0022'",
    "'😀'",
  ]) {
    const source = 'def q : Char := ' + literal + '\n#check Nat \\to Nat'
    assert.equal(inCode(source, source.indexOf('\\to')), true, source)
    for (let offset = 1; offset < literal.length; offset++)
      assert.equal(inCode(literal, offset), false, literal)
    assert.equal(inCode(literal, literal.length), true, literal)
  }
  assert.equal(inCode("('\"')", 2), false)
  assert.equal(inCode("'\n'", 1), true)
})

test('unfinished character prefixes only protect the current token', () => {
  for (const body of [
    '\\',
    '\\\\',
    '\\t',
    '\\n',
    "\\'",
    '\\"',
    '\\r',
    '\\x',
    '\\xA',
    '\\xAf',
    '\\u',
    '\\u1',
    '\\u12',
    '\\u123',
    '\\u123F',
    '₩',
    '$',
    '𝒙',
  ]) {
    const source = "def c : Char := '" + body
    const leader = source.indexOf("'") + 1
    assert.equal(inCode(source), false, source)
    for (let offset = leader; offset < source.length; offset++)
      assert.equal(
        inCode(source + ' ; #check Nat', offset, source.length),
        false,
        source,
      )
  }
  for (const source of [
    "let bad := ' ; def f : Nat \\to Nat",
    "'\n#check Nat \\to Nat",
    "';\\to",
    "'\\to",
    "'\\xG",
    "'\\u12345",
    "p'\\to q'",
  ]) {
    const leader = source.indexOf('\\')
    assert.equal(inCode(source, leader, source.length), true, source)
  }
})

test('only character quote escapes suppress Monaco quote pairing', () => {
  const escape = '\'\\"'
  assert.equal(endsInCharacterQuoteEscape(escape + '"', escape.length), true)
  assert.equal(endsInCharacterQuoteEscape('"', 1), false)
  for (const before of ['p', '-- ', '/- ', '"', 'r#"'])
    assert.equal(
      endsInCharacterQuoteEscape(
        before + escape,
        before.length + escape.length,
      ),
      false,
      before,
    )
  assert.equal(endsInCharacterQuoteEscape('«' + escape + '»', 4), false)
})

test('identifier primes do not start character literals', () => {
  for (const source of [
    "def f (p' q' : Nat) : p' = q' \\to True := by trivial",
    "def a'b' := '\"'\n#check Nat \\to Nat",
    "def x'' := '\"'\n#check Nat \\to Nat",
  ])
    assert.equal(inCode(source, source.indexOf('\\to')), true, source)
  for (const identifier of ['p', "x'", 'a', 'α', '𝒙', 'h₁', 'x\u0301', '_'])
    assert.equal(inCode(identifier + "'b'", identifier.length + 1), true)
  assert.equal(inCode("p'\"'"), false)
})

test('a new leader terminates a complete shortcut and starts the next one', () => {
  for (const [leaders, shortcuts, expected] of [
    [['\\', '₩'], ['\\to', '\\alpha'], '→α'],
    [['\\', '₩'], ['₩새', '₩alpha'], '→α'],
    [['\\', '₩'], ['\\langle', '\\alpha', ',', '\\beta', '\\rangle'], '⟨α,β⟩'],
    [['$'], ['$to', '$alpha'], '→α'],
  ]) {
    const result = shortcuts.map((shortcut, index) => {
      const leader = leaders.find((value) => shortcut.startsWith(value))
      if (!leader) return shortcut
      const next = shortcuts[index + 1]
      const nextLeader = next && leaders.find((value) => next.startsWith(value))
      if (nextLeader) {
        const replacement = replacementAtLeader(shortcut, nextLeader, leaders)
        assert.equal(replacement?.suffix, nextLeader)
        return replacement?.entry.glyph
      }
      const key = qwerty(shortcut.slice(leader.length))
      return candidates(key).find((entry) => entry.key === key)?.glyph
    })
    assert.equal(result.join(''), expected)
  }
})

test('a leader boundary preserves incomplete shortcuts and the literal backslash', () => {
  const leaders = ['\\', '₩']
  assert.equal(replacementAtLeader('\\for', '\\', leaders), undefined)
  assert.equal(replacementAtLeader('₩', '₩', leaders), undefined)
  assert.equal(replacementAtLeader('\\to', '$', leaders), undefined)
  assert.equal(replacementAtLeader('\\to', '\\alpha', leaders), undefined)
  assert.equal(replacementAtLeader('$to', '\\', ['$']), undefined)
  const literal = replacementAtLeader('\\', '\\', leaders)
  assert.equal(literal?.entry.glyph, '\\')
  assert.equal(literal?.suffix, '')
})

test('leader detection only considers new input or a continuing shortcut', () => {
  const defaults = ['\\', '₩']
  for (const [line, leaders, typedFrom, continuingAt, expected] of [
    ['₩to', defaults, 1, undefined, -1],
    ['\\to', defaults, 1, undefined, -1],
    ['$to', ['$'], 1, undefined, -1],
    ['₩to', defaults, 1, 0, 0],
    ['→\\alpha', defaults, 2, 1, 1],
    ['₩\\', defaults, 1, undefined, 1],
    ['₩a', defaults, 1, 1, -1],
    ['x', defaults, 0, undefined, -1],
  ]) {
    assert.equal(
      shortcutLeaderAt(line, leaders, typedFrom, continuingAt),
      expected,
      line,
    )
  }
})
