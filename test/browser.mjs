import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const launch = () =>
  chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  })
const browser = await launch(),
  mobile = await launch()
const room = 'game-' + Date.now()
const errors = []
const origin = process.argv[2] || 'http://localhost:3000/'
const start = Date.now()
const log = (...args) => console.log((Date.now() - start) / 1000, ...args)
const load = async (touch = false) => {
  const page = await (touch ? mobile : browser).newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 960, height: 600 },
    hasTouch: touch,
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.setDefaultTimeout(45000)
  const res = await page.goto(origin + '?room=' + room)
  assert.equal(res.status(), 200)
  log('document loaded')
  await page.waitForSelector('#loading[hidden]', { state: 'attached' })
  return page
}
try {
  const first = await load()
  log('first loaded')
  const second = await load(true)
  log('second loaded')
  await first.getByText('2 Online').waitFor()
  log('two joined')
  await second.getByRole('button', { name: 'Gravity gun' }).tap()
  await second.waitForFunction(() => document.querySelector('#weapon span').textContent === 'Gravity gun')
  log('touch weapon switched')
  await second.getByRole('button', { name: 'Game menu' }).tap()
  await second.getByText('Controls', { exact: true }).tap()
  log(await second.locator('#content').textContent())
  await second.getByText('Resume', { exact: true }).tap()
  await first.keyboard.press('3')
  await first.waitForFunction(() => document.querySelector('#weapon span').textContent === 'Launcher')
  await first.keyboard.press('f')
  log('launcher fired')
  await second.close()
  await first.getByText('1 Online').waitFor()
  assert.deepEqual(errors, [])
  log('left room without browser errors')
} finally {
  await Promise.all([browser.close(), mobile.close()])
}
