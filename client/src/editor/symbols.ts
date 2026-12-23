import { AbbreviationProvider } from '@leanprover/unicode-input'

export const categories = [
  ['자주 쓰는 기호', 'Common', '→ ↦ ← ↔ ∀ ∃ ∧ ∨ ¬ λ ≤ ≥ ≠ ⊢ ⟦⟧ ⟨⟩'],
  ['논리·증명', 'Logic', '∀ ∃ ∧ ∨ ¬ → ↔ ⊢ ⊨ ⊤ ⊥ ≡ ≈'],
  ['화살표·괄호', 'Arrows & Brackets', '→ ↦ ← ↔ ⇒ ⟶ ⟹ ⟦⟧ ⟨⟩ ⟪⟫ ∘'],
  ['순서·격자·집합', 'Order & Sets', '≤ ≥ ≠ ⊑ ⊒ ⊔ ⊓ ∈ ∉ ⊆ ∪ ∩ ∅ ×'],
  ['그리스·첨자', 'Greek & Sub', 'α β γ σ τ ρ Γ Δ Σ Ω ₀ ₁ ₂ ₃ ₙ ᵢ ⁻¹'],
]

export type SymbolEntry = {
  glyph: string
  key: string
  ko: string
  en: string
  aliases: string[]
  eager?: boolean
}

// A $CURSOR marker follows Lean's convention for paired delimiters.
const provider = new AbbreviationProvider({
  abbreviationCharacter: '\\',
  customTranslations: {
    '<<>>': '⟪$CURSOR⟫',
    llbracket: '⟦$CURSOR⟧',
  },
  eagerReplacementEnabled: false,
})
const shortcuts = new Map(Object.entries(provider.getSymbolsByAbbreviation()))
const palette: SymbolEntry[] = [
  ['to', '오른쪽 화살표', 'right arrow', '-> arrow 함수 함의 implies'],
  ['mapsto', '매핑 화살표', 'maps to', '|->'],
  ['leftarrow', '왼쪽 화살표', 'left arrow', '<-'],
  ['iff', '동치 화살표', 'if and only if', '<-> arrow'],
  ['forall', '모든', 'for all', '전칭'],
  ['exists', '존재', 'exists'],
  ['and', '그리고', 'and', '/\\ 논리곱'],
  ['or', '또는', 'or', '\\/ 논리합'],
  ['not', '부정', 'not', '~'],
  ['lambda', '람다', 'lambda', 'fun'],
  ['le', '작거나 같음', 'less or equal', '<='],
  ['ge', '크거나 같음', 'greater or equal', '>='],
  ['ne', '같지 않음', 'not equal', '!= 다름'],
  ['vdash', '턴스타일', 'turnstile', '증명 목표 |-'],
  ['[[]]', '의미 괄호', 'semantic brackets', '[| |] llbracket rrbracket'],
  ['<>', '꺾쇠 괄호', 'angle brackets', '<| |> langle rangle'],
  ['<<>>', '이중 꺾쇠 괄호', 'double angle brackets'],
  ['vDash', '의미론적 함의', 'models', 'semantic |='],
  ['top', '참', 'top', 'true'],
  ['bot', '거짓', 'bottom', 'false'],
  ['==', '동치', 'equivalence'],
  ['approx', '근사', 'approximately'],
  ['Rightarrow', '이중 화살표', 'double arrow', '=>'],
  ['longrightarrow', '긴 화살표', 'long arrow', '-->'],
  ['==>', '긴 이중 화살표', 'long double arrow'],
  ['comp', '합성', 'composition'],
  ['sqsubseteq', '부분 순서', 'partial order'],
  ['sqsupseteq', '역순서', 'reverse order'],
  ['lub', '최소상계', 'join', 'sup'],
  ['glb', '최대하계', 'meet', 'inf'],
  ['in', '원소', 'member'],
  ['notin', '원소 아님', 'not a member'],
  ['subseteq', '부분집합', 'subset'],
  ['union', '합집합', 'union'],
  ['inter', '교집합', 'intersection'],
  ['emptyset', '공집합', 'empty set'],
  ['times', '곱', 'product', 'multiply'],
  ['alpha', '알파', 'alpha'],
  ['beta', '베타', 'beta'],
  ['gamma', '감마', 'gamma'],
  ['sigma', '시그마', 'sigma'],
  ['tau', '타우', 'tau'],
  ['rho', '로', 'rho'],
  ['Gamma', '대문자 감마', 'capital gamma'],
  ['Delta', '대문자 델타', 'capital delta'],
  ['Sigma', '대문자 시그마', 'capital sigma'],
  ['Omega', '대문자 오메가', 'capital omega'],
  ...['0', '1', '2', '3', 'n', 'i'].map((x) => [
    '_' + x,
    '아래첨자 ' + x,
    'subscript ' + x,
  ]),
  ['inv', '위첨자 역원', 'inverse', 'superscript ^-1'],
].map(([key, ko, en, extra = '']) => ({
  key,
  ko,
  en,
  aliases: extra.split(' ').filter(Boolean),
  glyph: shortcuts.get(key)!.replace('$CURSOR', ''),
}))

const byGlyph = new Map(palette.map((entry) => [entry.glyph, entry]))
export function searchSymbols(query: string, category = 0) {
  const term = query.trim().replace(/^[\\₩](?=[^/])/, '')
  if (!term)
    return categories[category][2].split(' ').map((g) => byGlyph.get(g)!)
  const lower = term.toLowerCase()
  const exact = shortcuts.get(term)
  function rank(entry: SymbolEntry) {
    const { key, ko, en, aliases, glyph } = entry
    if (key === term || glyph === term || aliases.includes(term)) return 0
    if (glyph === exact || ko === term || en === lower) return 1
    return [key, ko, en, glyph, ...aliases].some((x) =>
      x.toLowerCase().includes(lower),
    )
      ? 2
      : 3
  }
  return palette.filter((e) => rank(e) < 3).sort((a, b) => rank(a) - rank(b))
}

const initials = 'rRseEfaqQtTdwWczxvg'
const vowels = 'k o i O j p u P h hk ho hl y n nj np nl b m ml l'.split(' ')
const finals =
  ' r R rt s sw sg e f fr fa fq ft fx fv fg a q qt t T d w c z x v g'.split(' ')
const jamo =
  'r R rt s sw sg e E f fr fa fq ft fx fv fg a q Q qt t T d w W c z x v g'
    .split(' ')
    .concat(vowels)

export function qwerty(input: string) {
  return Array.from(input, (c) => {
    const n = c.charCodeAt(0)
    if (n >= 0x3131 && n <= 0x3163) return jamo[n - 0x3131]
    const syllable = n - 0xac00
    if (syllable < 0 || syllable >= 11172) return c
    return (
      initials[Math.floor(syllable / 588)] +
      vowels[Math.floor(syllable / 28) % 21] +
      finals[syllable % 28]
    )
  }).join('')
}

export function candidates(prefix: string) {
  if (!prefix) return searchSymbols('')
  const matches: SymbolEntry[] = []
  for (const [key, text] of shortcuts) {
    if (!key.startsWith(prefix)) continue
    const glyph = text.replace('$CURSOR', '')
    const entry = byGlyph.get(glyph)
    matches.push({
      key,
      glyph,
      ko: entry?.ko ?? '기호',
      en: entry?.en ?? 'symbol',
      aliases: [],
      eager: !entry,
    })
  }
  return matches.sort((a, b) => a.key.length - b.key.length)
}

export function expansion(entry: SymbolEntry) {
  return shortcuts.get(entry.key)!
}

export function shortcutLeaderAt(
  line: string,
  leaders: readonly string[],
  typedFrom: number,
  continuingAt?: number,
) {
  const at = Math.max(-1, ...leaders.map((leader) => line.lastIndexOf(leader)))
  return at >= typedFrom || at === continuingAt ? at : -1
}

export function replacementAtLeader(
  previous: string,
  typed: string,
  leaders: readonly string[],
) {
  if (!leaders.includes(typed)) return
  const leader = leaders.find((value) => previous.startsWith(value))!
  const prefix = qwerty(previous.slice(leader.length))
  // The default leader also introduces Lean's literal backslash shortcut.
  const literal = previous === '\\' && typed === '\\'
  const key = literal ? typed : prefix
  if (!key) return
  const entry = candidates(key).find((value) => value.key === key)
  if (entry) return { entry, suffix: literal ? '' : typed }
}
