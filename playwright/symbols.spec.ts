import { test, expect, type Page, type FrameLocator } from '@playwright/test'

const origin = 'https://maokami.github.io'
const token = '0123456789abcdef'.repeat(2)

async function workbook(
  page: Page,
  baseURL: string,
  width = 1440,
  leader = '\\',
  source = '',
) {
  await page.context().grantPermissions(['local-network-access'], { origin })
  await page.setViewportSize({ width, height: 800 })
  const url =
    baseURL +
    '/?lang=ko&theme=dark&abbreviationCharacter=' +
    encodeURIComponent(leader) +
    '&workbookParent=' +
    encodeURIComponent(origin) +
    '&workbookToken=' +
    token +
    '#project=Stable'
  await page.route(origin + '/book', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<style>body{margin:0}iframe{border:0;width:100%;height:780px}</style>
    <script>
      window.messages=[]
      addEventListener('message',e=>{
        const d=e.data
        if(e.origin!=='${baseURL}'||d.token!=='${token}'||d.workbook!==1)return
        messages.push(d)
        if(d.type==='ready') e.source.postMessage({...d,type:'init',source:${JSON.stringify(source)},operation:1,sequence:0},e.origin)
        if(d.type==='draft') e.source.postMessage({...d,type:'ack'},e.origin)
      })
    </script><iframe src="${url}"></iframe>`,
    }),
  )
  await page.goto(origin + '/book')
  const frame = page.frameLocator('iframe')
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          (window as any).messages?.some(
            (event: any) => event.type === 'applied' && event.operation === 1,
          ),
        ),
      { timeout: 30000 },
    )
    .toBe(true)
  await expect(frame.locator('.symbol-bar')).toBeVisible()
  return frame
}

function chip(frame: FrameLocator, glyph: string) {
  return frame.locator('.symbol-chips').getByText(glyph, { exact: true })
}

async function draft(page: Page, source: string) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const events = (window as any).messages
        const last = events.at(-1)
        return last?.type === 'draft' &&
          events.some(
            (e: any) => e.type === 'dirty' && e.sequence === last.sequence,
          )
          ? last.source
          : null
      }),
    )
    .toBe(source)
}

async function layout(frame: FrameLocator | Page) {
  const bar = await frame.locator('.symbol-bar').boundingBox()
  const code = await frame.locator('.codeview').boundingBox()
  const info = await frame.locator('.infoview').boundingBox()
  expect(
    await frame.locator('body').evaluate((el) => el.scrollWidth <= innerWidth),
  ).toBe(true)
  expect(bar!.y + bar!.height).toBeLessThanOrEqual(code!.y + 1)
  expect(code!.height).toBeGreaterThan(150)
  expect(
    code!.x + code!.width <= info!.x + 6 ||
      code!.y + code!.height <= info!.y + 6,
  ).toBe(true)
}

test('workbook wraps selections, positions empty pairs and sends undo drafts', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  await layout(frame)
  await chip(frame, '→').click()
  await draft(page, '→')
  await page.keyboard.press('Control+z')
  await draft(page, '')
  for (const [source, pair] of [
    ['e', '⟦⟧'],
    ['a, b', '⟨⟩'],
  ]) {
    await page.keyboard.insertText(source)
    await page.keyboard.press('Control+a')
    await chip(frame, pair).click()
    await draft(page, pair[0] + source + pair[1])
    await page.keyboard.press('Control+z')
    await draft(page, source)
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backspace')
  }
  await chip(frame, '⟦⟧').click()
  await page.keyboard.type('x')
  await draft(page, '⟦x⟧')
})

test('390px Korean workbook search, scrolling and plain editor', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!, 390)
  await layout(frame)
  await expect(frame.locator('.symbol-bar')).toHaveCSS('color-scheme', 'dark')
  await expect(frame.locator('.symbol-guide')).not.toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  )
  const chips = frame.locator('.symbol-chips')
  expect(await chips.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
    true,
  )
  await frame.locator('.symbol-bar summary').click()
  await expect(frame.locator('.symbol-guide')).toContainText('Nat -> Nat')
  await frame.locator('.symbol-bar summary').click()
  const search = frame.getByRole('searchbox')
  await frame.locator('.symbol-toggle').click()
  await expect(search).toBeHidden()
  let source = ''
  for (const [term, glyph] of [
    ['모든', '∀'],
    ['합성', '∘'],
    ['의미', '⟦⟧'],
    ['->', '→'],
    ['forall', '∀'],
  ]) {
    await page.keyboard.press('Control+;')
    await expect(search).toBeFocused()
    await search.fill(term)
    await search.press('Enter')
    source += glyph
    await draft(page, source)
    await page.keyboard.press('Control+End')
  }
  await frame.getByText('Plain editor').click()
  await expect(frame.locator('.cm-content')).toContainText(source)
  await frame.getByText('Lean editor').click()
  await expect(frame.locator('.view-lines')).toHaveText(source)
  await layout(frame)
  await frame.getByRole('combobox', { name: '분류' }).selectOption('2')
  await page.context().grantPermissions(['clipboard-read'], { origin })
  const editor = frame.locator('.codeview .monaco-editor')
  await editor.locator('.view-lines').click()
  await expect(editor.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+c')
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(source)
  expect(
    await page.evaluate(
      async () => (await navigator.clipboard.readText()).length,
    ),
  ).toBeGreaterThan(0)
  await expect(editor.locator(':focus')).toHaveCount(1)
  await chip(frame, '⟪⟫').click()
  await draft(page, '⟪' + source + '⟫')
})

test('single replacement for Latin, won and Korean input, IME and cancellation', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  const menu = frame.locator('.symbol-suggestions')
  await frame.locator('.view-lines').click()
  for (const [input, key, expected] of [
    ['\\to', 'Tab', '→'],
    ['₩to', 'Tab', '→'],
    ['\\ㅅㅐ', 'click', '→'],
    ['₩ㄹㅐㄱ미ㅣ', 'Tab', '∀'],
    ['\\forall', 'Tab', '∀'],
    ['\\and', 'Space', '∧ '],
    ['\\ㄷㅌㅑㄴㅅㄴ', 'Tab', '∃'],
    ['\\ㅡㅁㅔㄴㅅㅐ', 'Tab', '↦'],
    ['\\ㅣ므ㅠㅇㅁ', 'Tab', 'λ'],
    ['\\무ㅇ', 'Tab', '∧'],
    ['\\ㅐㄱ', 'Tab', '∨'],
    ['\\ㅜㅐㅅ', 'Tab', '¬'],
  ]) {
    await page.keyboard.press('Control+a')
    await page.keyboard.type(input)
    const option = menu.getByRole('option').first()
    await expect(option).toBeVisible()
    await expect(option).toContainText(expected.trim())
    if (key === 'click') await option.click()
    else await page.keyboard.press(key)
    await expect(menu).toBeHidden()
    await draft(page, expected)
  }
  await page.keyboard.press('Control+a')
  await page.keyboard.type('\\to')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await draft(page, '\\to')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('"\\to')
  await expect(menu).toBeHidden()
  await draft(page, '"\\to"')
  await page.keyboard.press('Control+a')
  // Step over the inner closing delimiter inserted by Monaco.
  await page.keyboard.type('/- /- nested ')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type(' ₩to ')
  await expect(menu).toBeHidden()
  await draft(page, '/- /- nested -/ ₩to -/')
})

test('Chromium composes Korean syllables without modifying the active composition', async ({
  page,
}) => {
  await page.goto('/?lang=ko#project=Stable')
  await page.locator('.view-lines').click()
  await page.keyboard.type('₩')
  const session = await page.context().newCDPSession(page)
  for (const text of ['ㅅ', '새']) {
    await session.send('Input.imeSetComposition', {
      text,
      selectionStart: 1,
      selectionEnd: 1,
    })
    await expect(page.locator('.view-lines')).toContainText('₩' + text)
  }
  await expect(
    page.locator('.symbol-suggestions button').first(),
  ).toContainText('\\to')
  await page.locator('.symbol-suggestions button').first().click()
  await expect(page.locator('.view-line').first()).toHaveText('₩새')
  await session.send('Input.insertText', { text: '새' })
  await expect(page.locator('.view-line').first()).toHaveText('→')
})

test('standalone English editor, light theme, Lean diagnostics and InfoView', async ({
  page,
}) => {
  await page.goto('/?lang=en&theme=light#project=Stable')
  await expect(page.locator('.symbol-bar')).toHaveCSS('color-scheme', 'light')
  await expect(page.getByRole('searchbox', { name: 'Search' })).toBeVisible()
  await layout(page)
  await page.locator('.view-lines').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('example (P : Prop) : P \\or \\not P := by ')
  const info = page.frameLocator('.infoview iframe')
  await expect(info.locator('body')).toContainText('⊢ P ∨ ¬P', {
    timeout: 30000,
  })
  await page.keyboard.type('exact Classical.em P')
  await expect(info.locator('body')).toContainText('No goals')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('\\Omega = \\sum')
  await expect(page.locator('.view-lines')).toContainText('Ω = ∑')
  await expect(page.locator('.squiggly-error').first()).toBeVisible()
})

test('eager shortcut waits for Chromium to commit the composition', async ({
  page,
}) => {
  await page.goto('/#project=Stable')
  await page.locator('.view-lines').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('₩')
  const session = await page.context().newCDPSession(page)
  await session.send('Input.imeSetComposition', {
    text: '게',
    selectionStart: 1,
    selectionEnd: 1,
  })
  await expect(
    page.locator('.symbol-suggestions button').first(),
  ).toContainText('→ₚ')
  await expect(page.locator('.view-line').first()).toHaveText('₩게')
  await session.send('Input.insertText', { text: '게' })
  await expect(page.locator('.view-line').first()).toHaveText('→ₚ')
})

test('physical bracket keys replace Monaco auto-closes and preserve the inner cursor', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  await frame.locator('.view-lines').click()
  await page.keyboard.press('Backslash')
  await draft(page, '\\')
  await page.keyboard.press('BracketLeft')
  await draft(page, '\\[]')
  await page.keyboard.press('BracketLeft')
  await draft(page, '⟦⟧')
  await page.keyboard.press('e')
  await draft(page, '⟦e⟧')
  await page.keyboard.press('Control+z')
  await draft(page, '⟦⟧')
  await page.keyboard.press('Control+z')
  await draft(page, '\\[[]]')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('\\llbracket')
  await page.keyboard.press('Tab')
  await draft(page, '⟦⟧')
})

for (const [hashes, opening, shortcut, closing] of [
  [1, '#eval r#"x" ', '₩to', '"#'],
  [0, '#eval r"x ', '₩to', '"'],
  [2, '#eval r##"x"#\n', '\\to', '"##'],
] as const) {
  test(`raw string with ${hashes} hashes keeps the abbreviation literal`, async ({
    page,
    baseURL,
  }) => {
    const frame = await workbook(page, baseURL!, 1440, '\\', opening + closing)
    await frame.locator('.view-lines').click()
    await page.keyboard.press('Control+End')
    for (const _ of closing) await page.keyboard.press('ArrowLeft')
    await page.keyboard.type(shortcut)
    await expect(frame.locator('.symbol-suggestions')).toBeHidden()
    await page.keyboard.press('Space')
    await draft(page, opening + shortcut + ' ' + closing)
  })
}

for (const [name, before, after] of [
  ['escaped quote', 'def «a"b» := 1\n#check Nat ', ' Nat'],
  ['escaped block comment', 'def «a/-b» := 1\n#check Nat ', ' Nat'],
  ['escaped line comment', 'def «a--b» := 1\n#check Nat ', ' Nat'],
  ['unfinished escaped identifier', '«\n#check Nat ', ' Nat'],
  ['cursor in an escaped identifier', 'def «a" ', 'b» := 1'],
  ['quoted character', "def q : Char := '\"'\n#check Nat ", ' Nat'],
  ['prime parameters', "def f (p' q' : Nat) : p' = q' ", ' True := by trivial'],
  [
    'embedded prime and quoted character',
    "def a'b' := '\"'\n#check Nat ",
    ' Nat',
  ],
]) {
  test('shortcut expands after ' + name, async ({ page, baseURL }) => {
    const frame = await workbook(page, baseURL!, 1440, '\\', before + after)
    await frame.locator('.view-lines').click()
    await page.keyboard.press('Control+End')
    for (const _ of after) await page.keyboard.press('ArrowLeft')
    await page.keyboard.type('\\to')
    await page.keyboard.press('Tab')
    await draft(page, before + '→' + after)
  })
}

test('character literal escape does not open shortcut suggestions', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(
    page,
    baseURL!,
    1440,
    '\\',
    "def q : Char := 'n'",
  )
  await frame.locator('.view-lines').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Backslash')
  await draft(page, "def q : Char := '\\n'")
  await expect(frame.locator('.symbol-suggestions')).toBeHidden()
})

for (const [leader, before, keys, literal, afterKeys, after] of [
  ['\\', '', ['Backslash', 'Backslash'], "'\\\\'", ['Space'], ' '],
  [
    '\\',
    'def c : Char := ',
    ['Backslash', 'Backslash'],
    "'\\\\'",
    ['Enter'],
    '\n',
  ],
  ['\\', '', ['Backslash', 't'], "'\\t'", [], ''],
  ['\\', '', ['Backslash', 'n'], "'\\n'", [], ''],
  ['\\', '', ['Backslash', 'Quote'], "'\\''", [], ''],
  ['\\', '', ['Backslash', 'Shift+Quote'], "'\\\"'", [], ''],
  ['\\', '', ['₩'], "'₩'", [], ''],
  ['$', '', ['Shift+Digit4'], "'$'", [], ''],
] as const) {
  test(
    'typing character literal ' + literal + (before ? ' after code' : ''),
    async ({ page, baseURL }) => {
      const frame = await workbook(page, baseURL!, 1440, leader, before)
      await frame.locator('.view-lines').click()
      await page.keyboard.press('Control+End')
      await page.keyboard.press('Quote')
      for (const key of keys) {
        if (key === '₩') {
          const cdp = await page.context().newCDPSession(page)
          const won = { key, code: 'IntlBackslash' }
          await cdp.send('Input.dispatchKeyEvent', {
            ...won,
            type: 'keyDown',
            text: key,
          })
          await cdp.send('Input.dispatchKeyEvent', { ...won, type: 'keyUp' })
          await cdp.detach()
        } else await page.keyboard.press(key)
        await expect.soft(frame.locator('.symbol-suggestions')).toBeHidden({
          timeout: 500,
        })
      }
      await page.keyboard.press('Quote')
      await draft(page, before + literal)
      if (afterKeys.length) {
        for (const key of afterKeys) await page.keyboard.press(key)
        await page.keyboard.press('Backslash')
        await page.keyboard.press('t')
        await page.keyboard.press('o')
        await page.keyboard.press('Space')
        await draft(page, before + literal + after + '→ ')
      }
    },
  )
}

test('ordinary double quotes still pair and pasted quotes stay intact', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  await frame.locator('.view-lines').click()
  await page.keyboard.press('Shift+Quote')
  await page.keyboard.press('x')
  await draft(page, '"x"')
  await page.keyboard.press('Control+a')
  await frame.locator('.codeview .monaco-editor').evaluate((editor) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '""')
    editor.ownerDocument.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true }),
    )
  })
  await page.keyboard.press('x')
  await draft(page, '""x')
})

for (const [before, after] of [
  ["p'", "q'"],
  ["let bad := ' ; def f : Nat ", 'Nat'],
]) {
  test('typing a shortcut after ' + before, async ({ page, baseURL }) => {
    const frame = await workbook(page, baseURL!, 1440, '\\', before)
    await frame.locator('.view-lines').click()
    await page.keyboard.press('Control+End')
    for (const key of ['Backslash', 't', 'o', 'Space'])
      await page.keyboard.press(key)
    await page.keyboard.type(after)
    await draft(page, before + '→ ' + after)
  })
}

test('unselected Enter and terminating punctuation retain the base Lean results', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  await frame.locator('.view-lines').click()
  await page.keyboard.type('\\to')
  await page.keyboard.press('Enter')
  await draft(page, '→\n')
  await expect(frame.locator('.view-line')).toHaveCount(2)
  await page.keyboard.press('Control+a')
  await page.keyboard.type('\\to?')
  await draft(page, '→?')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('\\toa')
  await draft(page, '→ₐ')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('\\to(')
  await page.keyboard.press('x')
  await draft(page, '→(x)')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backslash')
  await page.keyboard.press('Tab')
  await draft(page, '→')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('\\for')
  const menu = frame.locator('.symbol-suggestions')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowDown')
  const choice = await menu.locator('[aria-selected="true"] b').textContent()
  await page.keyboard.press('Enter')
  await draft(page, choice!)
  await expect(frame.locator('.view-line')).toHaveCount(1)
})

test('an explicit leader replaces the default backslash and won leaders', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!, 1440, '$')
  await frame.locator('.view-lines').click()
  await page.keyboard.type('$tau)')
  await draft(page, 'τ)')
  for (const input of ['\\to', '₩to']) {
    await page.keyboard.press('Control+a')
    await page.keyboard.type(input)
    await expect(frame.locator('.symbol-suggestions')).toBeHidden()
    await page.keyboard.press('Space')
    await draft(page, input + ' ')
  }
})

for (const [leader, input, key, expected] of [
  ['\\', '\\to\\alpha', 'Tab', '→α'],
  ['\\', '₩새₩alpha', 'Tab', '→α'],
  ['\\', '\\langle\\alpha,\\beta\\rangle', 'Tab', '⟨α,β⟩'],
  ['$', '$to$alpha', 'Tab', '→α'],
  ['\\', '\\to₩alpha', 'Space', '→α '],
  ['\\', '\\to\\won\\alpha', 'Tab', '→₩α'],
  ['\\', '\\for\\alpha', 'Tab', '\\forα'],
] as const) {
  test('adjacent shortcuts ' + input, async ({ page, baseURL }) => {
    const frame = await workbook(page, baseURL!, 1440, leader)
    await frame.locator('.view-lines').click()
    for (const char of input) {
      if (char === '\\') await page.keyboard.press('Backslash')
      else if (char === '$') await page.keyboard.press('Shift+Digit4')
      else await page.keyboard.type(char)
    }
    await page.keyboard.press(key)
    await draft(page, expected)
  })
}

test('a second backslash expands the literal backslash shortcut', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  await frame.locator('.view-lines').click()
  await page.keyboard.press('Backslash')
  await draft(page, '\\')
  await page.keyboard.press('Backslash')
  await expect(frame.locator('.symbol-suggestions')).toBeHidden()
  await expect(frame.locator('.view-line').first()).toHaveText('\\')
  await page.keyboard.press('x')
  await draft(page, '\\x')
})

test('eager won output leaves Tab and following Latin text literal', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  await frame.locator('.view-lines').click()
  const menu = frame.locator('.symbol-suggestions')
  await page.keyboard.press('Backslash')
  await page.keyboard.type('won')
  await draft(page, '₩')
  await expect(menu).toBeHidden()
  await page.keyboard.press('Tab')
  await expect(frame.locator('.view-line').first()).toHaveText(/^₩\s*$/)

  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backslash')
  await page.keyboard.type('wonto ')
  await draft(page, '₩to ')
  await expect(menu).toBeHidden()
})

test('literal backslash allows plain text and a freshly typed shortcut', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  await frame.locator('.view-lines').click()
  const menu = frame.locator('.symbol-suggestions')
  for (const suffix of ['to ', ' 100', '\\to ']) {
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backslash')
    await page.keyboard.press('Backslash')
    await expect(menu).toBeHidden()
    for (const key of suffix)
      await page.keyboard.press(
        key === '\\' ? 'Backslash' : key === ' ' ? 'Space' : key,
      )
    await draft(page, suffix === '\\to ' ? '\\→ ' : '\\' + suffix)
    await expect(menu).toBeHidden()
  }
})

test('editing near a confirmed leader keeps it literal across cursor and line changes', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  await frame.locator('.view-lines').click()
  await page.keyboard.press('Backslash')
  await page.keyboard.type('wonx')
  await draft(page, '₩x')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('to ')
  await draft(page, '₩to ')
  await expect(frame.locator('.symbol-suggestions')).toBeHidden()

  await page.keyboard.press('Control+a')
  await page.keyboard.type('₩to ')
  await draft(page, '→ ')
})

test('palette and popup outputs matching the configured leader stay literal', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!, 1440, '→')
  const menu = frame.locator('.symbol-suggestions')
  await frame.locator('.view-lines').click()
  await chip(frame, '→').click()
  await draft(page, '→')
  await expect(menu).toBeHidden()
  await page.keyboard.type('to ')
  await draft(page, '→to ')

  await page.keyboard.press('Control+a')
  await page.keyboard.type('→to')
  await menu.getByRole('option').first().click()
  await draft(page, '→')
  await expect(menu).toBeHidden()
  await page.keyboard.type('to ')
  await draft(page, '→to ')
})

test('committed Korean composition can precede an adjacent shortcut', async ({
  page,
  baseURL,
}) => {
  const frame = await workbook(page, baseURL!)
  await frame.locator('.view-lines').click()
  await page.keyboard.type('₩')
  const session = await page.context().newCDPSession(page)
  await session.send('Input.imeSetComposition', {
    text: '새',
    selectionStart: 1,
    selectionEnd: 1,
  })
  await expect(frame.locator('.view-line').first()).toHaveText('₩새')
  await session.send('Input.insertText', { text: '새' })
  await draft(page, '₩새')
  await page.keyboard.press('Backslash')
  await draft(page, '→\\')
  await page.keyboard.type('alpha')
  await page.keyboard.press('Tab')
  await draft(page, '→α')
})

for (const [name, opening, closing] of [
  ['string', '"', '"'],
  ['raw string', 'r#"x" ', '"#'],
  ['line comment', '-- ', ''],
  ['block comment', '/- ', ' -/'],
] as const) {
  test(
    'adjacent shortcuts stay literal in a ' + name,
    async ({ page, baseURL }) => {
      const frame = await workbook(
        page,
        baseURL!,
        1440,
        '\\',
        opening + closing,
      )
      await frame.locator('.view-lines').click()
      await page.keyboard.press('Control+End')
      for (const _ of closing) await page.keyboard.press('ArrowLeft')
      await page.keyboard.type('\\to\\alpha')
      await expect(frame.locator('.symbol-suggestions')).toBeHidden()
      await page.keyboard.press('Space')
      await draft(page, opening + '\\to\\alpha ' + closing)
    },
  )
}
