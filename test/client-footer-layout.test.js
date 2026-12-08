import './setup-home.js'
// Localized button labels are longer than the English ones they replaced
// ("重新啟動機器人" against "Restart bot"), and a flex child shrinks below its
// content width by default, so the settings footer wrapped every button onto a
// second line at panel widths around 560 px. The footer must keep each label on
// one line and move the whole group instead.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/** The stylesheet the settings page injects, from the source it ships in. */
const SOURCE = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
const CSS = SOURCE.match(/const CSS = `([\s\S]*?)`/)?.[1]

/** Rules of one selector as a declaration map, media queries flattened. */
function declarations(selector, css = CSS) {
  assert.ok(css, 'the settings page declares an injected stylesheet')
  const text = css.replace(/@media[^{]*\{/g, '')
  const merged = {}
  for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].split(',').map((part) => part.trim())
    if (!selectors.includes(selector)) continue
    for (const pair of match[2].split(';').filter(Boolean)) {
      const index = pair.indexOf(':')
      merged[pair.slice(0, index).trim()] = pair.slice(index + 1).trim()
    }
  }
  return merged
}

test('footer button labels stay on one line', () => {
  const buttons = declarations('.dtb-footerActions>*')
  assert.equal(buttons['white-space'], 'nowrap', 'a label never wraps mid-text, whatever the language')
  assert.equal(buttons.flex, 'none', 'a button keeps its content width instead of shrinking under it')
})

test('the footer moves the button group instead of squeezing it', () => {
  const footer = declarations('.dtb-footer')
  assert.equal(footer['flex-wrap'], 'wrap', 'the footer wraps its children when the panel is narrow')

  const actions = declarations('.dtb-footerActions')
  assert.equal(actions.flex, '0 0 auto', 'the status message beside the buttons cannot shrink the group')

  const message = declarations('.dtb-message')
  assert.equal(message['min-height'], '20px', 'the status line keeps its height when it wraps')
})

test('the stacked footer sizes the status line by its text, not by a flex basis', () => {
  const narrow = CSS.match(/@media \(max-width:560px\)\{([\s\S]*?\})\}/)?.[1]
  assert.ok(narrow, 'the settings page has a narrow-screen block')
  assert.equal(declarations('.dtb-footer', narrow)['flex-direction'], 'column')
  assert.equal(
    declarations('.dtb-message', narrow).flex,
    'none',
    'in a column the 180px basis of the status line would be its height',
  )
})

test('the button group stays at the right when it wraps below the status line', () => {
  assert.equal(declarations('.dtb-footerActions')['margin-left'], 'auto')
})
