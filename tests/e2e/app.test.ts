import { expect, test, type ElectronApplication } from '@playwright/test'
import { launchApp } from '../support/app'

// One launch is shared by the whole file: starting Electron is slow on a busy machine.
let app: ElectronApplication | undefined

test.beforeAll(async () => {
  app = (await launchApp()).app
})

test.afterAll(async () => {
  await app?.close()
})

async function firstWindow() {
  if (!app) throw new Error('The app did not start')
  return app.firstWindow()
}

test('opens a window without errors', async () => {
  const page = await firstWindow()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  // Reload so that messages from the first load are captured too.
  await page.reload()

  await expect(page.getByRole('heading', { name: 'My Camera Raw' })).toBeVisible()
  await expect(page.locator('.version')).toHaveText(/^v\d+\.\d+\.\d+$/)
  expect(errors).toEqual([])
})

test('shows the icon of the app on the start screen', async () => {
  const page = await firstWindow()
  const width = () =>
    page.locator('img.app-icon').evaluate((image: HTMLImageElement) => image.naturalWidth)
  // Zero while it is loading, and if it cannot be loaded.
  await expect.poll(width).toBeGreaterThan(0)
})

test('keeps Node out of the page', async () => {
  const page = await firstWindow()
  const reachable = await page.evaluate(() => ({
    require: 'require' in globalThis,
    process: 'process' in globalThis,
    api: Object.keys((globalThis as unknown as { api: object }).api).sort()
  }))
  expect(reachable).toEqual({
    require: false,
    process: false,
    api: [
      'addLogo',
      'chooseExportFolder',
      'exportPhoto',
      'getAppInfo',
      'getExportName',
      'getLabels',
      'getLogo',
      'getLogos',
      'getPreview',
      'getRaw',
      'getSummaries',
      'getThumbnail',
      'getWatermark',
      'openFile',
      'openFolder',
      'openPhoto',
      'ratePhotos',
      'removeLogo',
      'saveSettings',
      'setLabels',
      'setWatermark'
    ]
  })
})

test('blocks new windows', async () => {
  const page = await firstWindow()
  const opened = await page.evaluate(() => window.open('https://example.com') !== null)
  expect(opened).toBe(false)
  expect(app?.windows()).toHaveLength(1)
})
