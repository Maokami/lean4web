// Scan only when a leader starts a shortcut. Comments can nest and both
// comments and strings may span lines.
export function inCode(before: string) {
  let depth = 0
  let quoted = false
  let rawEnd: string | undefined
  const rawStart = /r(#*)"/y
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
      } else if (before.startsWith("'\"'", i)) i += 2
      else if (before[i] === '"') quoted = true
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
