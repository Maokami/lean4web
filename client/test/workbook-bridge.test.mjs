import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  connectWorkbook,
  workbookConnection,
} from '../src/editor/workbook-bridge.ts'

const origin = 'https://books.example.org'
const token = '0123456789abcdef'.repeat(2)

test('workbook mode requires the configured exact origin and a valid token', () => {
  const url = new URL('https://editor.example.net/')
  assert.equal(workbookConnection(url, origin), null)
  url.searchParams.set('workbookParent', origin)
  url.searchParams.set('workbookToken', 'invalid')
  assert.equal(workbookConnection(url, origin), null)
  url.searchParams.set('workbookToken', token)
  assert.equal(workbookConnection(url, ''), null)
  assert.equal(workbookConnection(url, origin + '.other'), null)
  assert.deepEqual(workbookConnection(url, origin), { origin, token })
  assert.equal(workbookConnection(url, origin + '/'), null)
  for (const forbidden of ['*', 'null', 'file:///tmp', 'ftp://example.org']) {
    url.searchParams.set('workbookParent', forbidden)
    assert.equal(workbookConnection(url, forbidden), null)
  }
})

test('bridge validates messages, reports blank and oversized drafts, and warns until ACK', () => {
  const pane = new EventTarget()
  const document = new EventTarget()
  const sent = []
  const parent = { postMessage: (data, target) => sent.push({ data, target }) }
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  globalThis.window = Object.assign(pane, { parent })
  globalThis.document = document
  let changed
  let code = ''
  let failReplacement = false
  const options = []
  let warningRemovals = 0
  const remove = pane.removeEventListener.bind(pane)
  pane.removeEventListener = (event, listener) => {
    if (event === 'beforeunload') warningRemovals++
    remove(event, listener)
  }
  const model = {
    getValue: () => code,
    setValue(value) {
      if (failReplacement) throw new Error('model unavailable')
      code = value
      changed()
    },
    onDidChangeContent(handler) {
      changed = handler
      return {
        dispose() {
          changed = () => {}
        },
      }
    },
  }
  const published = []
  const editor = {
    getModel: () => model,
    updateOptions: (value) => options.push(value),
  }
  const disconnect = connectWorkbook(
    { origin, token },
    editor,
    'Stable',
    (code) => published.push(code),
  )
  try {
    assert.equal(sent[0].target, origin)
    assert.equal(sent[0].data.type, 'ready')
    const instance = sent[0].data.instance
    function receive(payload, event = {}) {
      pane.dispatchEvent(
        Object.assign(new Event('message'), {
          origin,
          source: parent,
          data: { workbook: 1, token, instance, ...payload },
          ...event,
        }),
      )
    }
    const init = {
      type: 'init',
      operation: 1,
      sequence: 0,
      source: '#check Nat',
    }
    model.setValue('before init')
    assert.equal(sent.length, 1)
    receive(init, { origin: 'https://other.example.org' })
    receive(init, { source: {} })
    receive({ ...init, token: 'bad' })
    receive({ ...init, workbook: 2 })
    receive({ ...init, instance: 'bad' })
    receive({ ...init, source: '한'.repeat(180000) })
    receive({ ...init, sequence: 8 })
    assert.equal(sent.at(-1).data.type, 'rejected')
    assert.equal(published.length, 0)
    receive(init)
    assert.deepEqual(published, [init.source])
    assert.deepEqual(options, [{ readOnly: false }])
    assert.equal(sent.at(-1).data.operation, init.operation)
    receive({ ...init, operation: 2, source: 'duplicate init' })
    assert.equal(code, init.source)

    const replace = {
      type: 'replace',
      operation: 3,
      sequence: 0,
      source: '#check Bool',
    }
    const firstReplace = sent.length
    receive(replace)
    assert.equal(code, replace.source)
    pane.dispatchEvent(new Event('pagehide'))
    assert.deepEqual(
      sent.slice(firstReplace).map(({ data }) => [data.type, data.operation]),
      [['applied', 3]],
    )
    receive({ ...replace, operation: 4, sequence: 9, source: 'stale' })
    assert.equal(sent.at(-1).data.type, 'rejected')
    assert.equal(code, replace.source)

    failReplacement = true
    receive({ ...replace, operation: 5, source: 'unavailable' })
    assert.equal(sent.at(-1).data.type, 'rejected')
    failReplacement = false
    model.setValue('')
    pane.dispatchEvent(new Event('pagehide'))
    assert.equal(sent.at(-1).data.type, 'draft')
    assert.equal(sent.at(-1).data.source, '')
    const afterFlush = sent.length
    pane.dispatchEvent(new Event('pagehide'))
    assert.equal(sent.length, afterFlush)
    receive({ ...replace, operation: 6, sequence: 1 })
    assert.equal(sent.at(-1).data.type, 'rejected')
    assert.equal(code, '')
    assert.equal(
      pane.dispatchEvent(new Event('beforeunload', { cancelable: true })),
      false,
    )
    receive({ type: 'ack', sequence: 2 })
    assert.equal(
      pane.dispatchEvent(new Event('beforeunload', { cancelable: true })),
      false,
    )
    receive({ type: 'ack', sequence: 1 })
    assert.equal(
      pane.dispatchEvent(new Event('beforeunload', { cancelable: true })),
      true,
    )
    const afterAck = warningRemovals
    receive({ type: 'ack', sequence: 1 })
    assert.equal(warningRemovals, afterAck)
    model.setValue('한'.repeat(180000))
    pane.dispatchEvent(new Event('pagehide'))
    assert.equal(sent.at(-1).data.type, 'oversize')
    assert.equal(sent.at(-1).data.source, undefined)
    model.setValue('last edit before dispose')
    disconnect()
    assert.equal(sent.at(-1).data.source, 'last edit before dispose')
  } finally {
    disconnect()
    globalThis.window = previousWindow
    globalThis.document = previousDocument
  }
})
