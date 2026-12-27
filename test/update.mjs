// Exercise the production update path against a local Wrangler preview.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { WebSocket } from 'ws'

const origin = new URL(process.argv[2] || 'http://127.0.0.1:8787/').origin
const room = 'update-' + Date.now()
const stale = 'assets/index-stale.js'
for (const query of ['', '?version=' + stale]) {
  const socket = new WebSocket(origin.replace('http', 'ws') + '/room/' + room + query, { origin })
  const code = await new Promise((resolve, reject) => {
    socket.on('error', reject)
    socket.on('message', () => reject(new Error('Outdated client received a snapshot')))
    socket.on('close', resolve)
  })
  assert.equal(code, 4002)
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(45000)
  const url = origin + '/?room=' + room
  const changed = (route) => route.fulfill({ json: { version: stale } })
  const refresh = page.getByRole('button', { name: 'Refresh to play' })
  const socket = page.waitForEvent('websocket')
  await page.goto(url)
  await page.locator('#name').fill('Pilot')
  await page.locator('#play').click()
  await page.getByText('1 Online').waitFor()
  const closed = (await socket).waitForEvent('close')
  // No disconnect or focus event. The running game must notice the release.
  await page.route('**/version.json', changed)
  await refresh.waitFor()
  await closed
  await page.keyboard.press('Escape')
  await page.keyboard.press('m')
  await page.mouse.click(5, 5)
  assert.ok(await refresh.isVisible())
  assert.ok(await page.locator('#close').isHidden())
  await page.unroute('**/version.json', changed)
  await Promise.all([page.waitForEvent('load'), refresh.click()])
  await page.getByText('1 Online').waitFor()
  assert.equal(page.url(), url)

  await page.goto(origin + '/?room=solo')
  await page.waitForSelector('#loading[hidden]', { state: 'attached' })
  await page.locator('#menu').click()
  await page.route('**/version.json', changed)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await refresh.waitFor()
  await page.keyboard.press('Escape')
  assert.ok(await refresh.isVisible())
  assert.deepEqual(errors, [])
  console.log('Stale joins rejected, live play blocked until refresh, solo update prompt verified.')
} finally {
  await browser.close()
}
