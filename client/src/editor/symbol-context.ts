// Scan only when a leader starts a shortcut. Comments can nest and both
// comments and strings may span lines.
// The offset is the leader's start. A partial character is checked through
// the cursor so that a malformed token cannot hide a later shortcut.
export function inCode(
  source: string,
  offset = source.length,
  cursor = offset + 1,
) {
  const before = source.slice(0, offset)
  let depth = 0
  let quoted = false
  let rawEnd: string | undefined
  const rawStart = /r(#*)"/y
  const escapedIdentifier = /«[^»\r\n]+»/y
  const characterStart = /(?<![\p{L}\p{N}\p{M}_'])'/uy
  const characterLiteral =
    /(?:\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|.)|[^'\\\r\n])'/uy
  const characterPrefix =
    /^(?:\\(?:x[0-9a-f]{0,2}|u[0-9a-f]{0,4}|.)?|[^'\\\s])$/iu
  for (let i = 0; i < before.length; i++) {
    const pair = before.slice(i, i + 2)
    if (rawEnd !== undefined) {
      if (before.startsWith(rawEnd, i)) {
        i += rawEnd.length - 1
        rawEnd = undefined
      }
    } else if (quoted) {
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
      } else if (before[i] === '«') {
        // The closing delimiter can be beyond the shortcut leader.
        escapedIdentifier.lastIndex = i
        if (escapedIdentifier.test(source)) i = escapedIdentifier.lastIndex - 1
      } else if (before[i] === "'") {
        characterStart.lastIndex = i
        if (!characterStart.test(source)) continue
        characterLiteral.lastIndex = i + 1
        if (characterLiteral.test(source)) {
          if (characterLiteral.lastIndex > offset) return false
          i = characterLiteral.lastIndex - 1
        } else if (characterPrefix.test(source.slice(i + 1, cursor)))
          return false
      } else if (before[i] === '"') quoted = true
      else if (
        before[i] === 'r' &&
        !/[\p{L}\p{N}\p{M}_']/u.test(before[i - 1] ?? '')
      ) {
        rawStart.lastIndex = i
        const opening = rawStart.exec(before)
        if (opening) {
          rawEnd = '"' + opening[1]
          i = rawStart.lastIndex - 1
        }
      }
    }
  }
  return rawEnd === undefined && !quoted && !depth
}

export function endsInCharacterQuoteEscape(source: string, cursor: number) {
  const opening = cursor - 3
  return (
    source.slice(opening, cursor) === '\'\\"' &&
    inCode(source, opening) &&
    !inCode(source, opening + 1, cursor)
  )
}
