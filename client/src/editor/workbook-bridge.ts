import type * as monaco from 'monaco-editor'

const version = 1
const limit = 512 * 1024
const encoder = new TextEncoder()

export function workbookConnection(url: URL, allowed: string) {
  const origin = url.searchParams.get('workbookParent')
  const token = url.searchParams.get('workbookToken')
  if (
    !origin ||
    !allowed
      .split(',')
      .map((value) => value.trim())
      .includes(origin)
  )
    return null
  try {
    const parsed = new URL(origin)
    if (
      !['https:', 'http:'].includes(parsed.protocol) ||
      parsed.origin !== origin
    )
      return null
  } catch {
    return null
  }
  if (!token || !/^[0-9a-f]{32}$/.test(token)) return null
  return { origin, token }
}

export function connectWorkbook(
  connection: { origin: string; token: string },
  editor: monaco.editor.IStandaloneCodeEditor,
  project: string,
  publishCode: (source: string) => void,
) {
  const { origin, token } = connection
  const instance = crypto.randomUUID()
  const model = editor.getModel()!
  const post = (type: string, payload: object = {}) =>
    window.parent.postMessage(
      { workbook: version, token, instance, type, ...payload },
      origin,
    )
  let initialized = false
  let applying = false
  let sequence = 0
  let acknowledged = 0
  let sent = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function warn(event: BeforeUnloadEvent) {
    event.preventDefault()
    event.returnValue = true
  }

  function flush() {
    clearTimeout(timer)
    timer = undefined
    if (sequence === sent) return
    sent = sequence
    const source = model.getValue()
    if (encoder.encode(source).byteLength > limit) {
      post('oversize', { sequence })
    } else {
      post('draft', { sequence, source })
    }
  }

  function onMessage(event: MessageEvent) {
    if (event.origin !== origin || event.source !== window.parent) return
    const data = event.data
    if (
      !data ||
      data.workbook !== version ||
      data.token !== token ||
      data.instance !== instance
    )
      return
    if (data.type === 'ack') {
      if (
        !Number.isSafeInteger(data.sequence) ||
        data.sequence <= acknowledged ||
        data.sequence > sent
      )
        return
      acknowledged = data.sequence
      if (acknowledged === sequence)
        window.removeEventListener('beforeunload', warn)
      return
    }
    if (!Number.isSafeInteger(data.operation) || data.operation <= 0) return
    if (
      data.type === 'init'
        ? initialized
        : data.type !== 'replace' || !initialized
    )
      return
    if (
      data.sequence !== sequence ||
      (acknowledged !== sequence && data.type === 'replace')
    ) {
      post('rejected', { operation: data.operation, sequence: data.sequence })
      return
    }
    if (
      typeof data.source !== 'string' ||
      data.source.length > limit ||
      encoder.encode(data.source).byteLength > limit
    )
      return
    applying = true
    try {
      model.setValue(data.source)
      publishCode(model.getValue())
    } catch {
      post('rejected', { operation: data.operation, sequence })
      return
    } finally {
      applying = false
    }
    initialized = true
    editor.updateOptions({ readOnly: false })
    post('applied', { operation: data.operation, sequence })
  }

  const changes = model.onDidChangeContent(() => {
    if (!initialized || applying) return
    publishCode(model.getValue())
    sequence++
    window.addEventListener('beforeunload', warn)
    post('dirty', { sequence })
    timer ??= setTimeout(flush, 150)
  })
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flush()
  }
  window.addEventListener('message', onMessage)
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', onVisibility)
  post('ready', { project })
  return () => {
    flush()
    changes.dispose()
    window.removeEventListener('message', onMessage)
    window.removeEventListener('beforeunload', warn)
    window.removeEventListener('pagehide', flush)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
