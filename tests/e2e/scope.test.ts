import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { Vector } from '../../src/shared/color/matrix'
import { cornersJpeg, expectSetting, launchApp, openFile, pixelsOf } from '../support/app'
import { chart, COLORS, expected, numberSetting } from '../support/chart'
import { buildRaw, buildTiff } from '../support/photo-files'

let app: ElectronApplication
let page: Page
let folder: string
let preview: Uint8Array

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'my-camera-raw-scope-'))
  ;({ app, page } = await launchApp('--force-color-profile=srgb'))
  preview = await cornersJpeg(app)
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0
  })
})

test.afterAll(async () => {
  await app?.close()
  if (folder) await rm(folder, { recursive: true, force: true })
})

test.beforeEach(async () => {
  await page.reload()
})

async function open(name: string, light: (x: number) => Vector = chart.light): Promise<void> {
  const path = join(folder, name)
  await writeFile(path, buildRaw({ ...chart, light, preview }))
  await openFile(app, page, path)
  await expect(page.locator('.histogram-red')).toBeVisible()
}

/** The values that at least a tenth of the pixels have, from the shape of the chart. */
async function peaks(channel: string): Promise<number[]> {
  const path = (await page.locator(`.histogram-${channel}`).getAttribute('d')) ?? ''
  const heights = [...path.matchAll(/L(\d+) ([\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)])
  return heights.filter(([, y = 100]) => y < 50).map(([x = 0]) => x)
}

/** Every value is in the list, and the list has no others. One step of rounding is fine. */
function expectSameValues(actual: number[], values: number[]) {
  const isIn = (list: number[]) => (value: number) => list.some((v) => Math.abs(v - value) <= 1.5)
  expect(actual.length).toBeGreaterThan(0)
  expect(actual.filter((value) => !isIn(values)(value))).toEqual([])
  expect(values.filter((value) => !isIn(actual)(value))).toEqual([])
}

test('shows the values of the photo in the histogram, also after a change', async () => {
  await open('histogram.arw')
  const values = (channel: number, exposure = 0) => {
    const settings = [numberSetting('Exposure2012', exposure)]
    return COLORS.map((color) => expected(color, settings)[channel] ?? 0)
  }
  for (const [index, channel] of ['red', 'green', 'blue'].entries()) {
    expectSameValues(await peaks(channel), values(index))
  }
  await page.locator('[data-setting="Exposure2012"] .slider').press('Shift+ArrowLeft')
  await expectSetting(page, 'Exposure2012', '-0.50')
  await expect(async () => expectSameValues(await peaks('green'), values(1, -0.5))).toPass()
})

test('changes the matching setting by dragging in the histogram', async () => {
  await open('drag.arw')
  const area = page.locator('.scope-drag')
  const box = await area.boundingBox()
  if (!box) throw new Error('No histogram')
  const y = box.y + box.height / 2
  const at = (part: number) => box.x + box.width * part
  const drag = async (part: number, distance: number) => {
    await page.mouse.move(at(part), y)
    await page.mouse.down()
    await page.mouse.move(at(part) + distance, y, { steps: 6 })
    await page.mouse.up()
  }
  const undo = page.getByRole('button', { name: 'Undo' })

  const regions = [
    ['Blacks2012', 0.05],
    ['Shadows2012', 0.2],
    ['Contrast2012', 0.4],
    ['Highlights2012', 0.8],
    ['Whites2012', 0.95]
  ] as const
  for (const [name, part] of regions) {
    await drag(part, -box.width / 10)
    await expectSetting(page, name, '-20')
    // The whole drag is one step.
    await undo.click()
    await expectSetting(page, name, 'Not set')
    await expect(undo).toBeDisabled()
  }

  await drag(0.55, box.width / 10)
  await expectSetting(page, 'Exposure2012', '+1.00')
  await expect(page.locator('.scope-hint')).toHaveText('Exposure +1.00')
  await page.keyboard.down('Shift')
  await drag(0.55, box.width / 10)
  await page.keyboard.up('Shift')
  await expectSetting(page, 'Exposure2012', '+1.10')
  await area.dblclick({ position: { x: box.width * 0.55, y: box.height / 2 } })
  await expectSetting(page, 'Exposure2012', 'Not set')
})

test('marks places without details in the photo', async () => {
  // Black, a middle gray, and light that is far too bright.
  await open('clipped.arw', (x) => {
    const value = x < 120 ? 0 : x < 240 ? 0.18 : 1
    return [value, value, value]
  })
  await page.locator('[data-setting="Exposure2012"] .slider').press('Shift+ArrowRight')
  const shown = async () => {
    const picture = await page.locator('.decoded canvas').screenshot()
    const places = [1, 3, 5].map((part) => [part / 6, 0.5])
    return (await pixelsOf(page, picture, places)).map(([r = 0, g = 0, b = 0]) =>
      r > b + 100 ? 'red' : b > r + 100 ? 'blue' : g < 5 ? 'black' : g > 250 ? 'white' : 'gray'
    )
  }
  await expect.poll(shown).toEqual(['black', 'gray', 'white'])
  const dark = page.getByRole('button', { name: 'Mark clipped shadows' })
  const bright = page.getByRole('button', { name: 'Mark clipped highlights' })
  await expect(bright).toHaveAttribute('title', /clipped in red, green, blue/)
  await bright.click()
  await expect.poll(shown).toEqual(['black', 'gray', 'red'])
  await dark.click()
  await expect.poll(shown).toEqual(['blue', 'gray', 'red'])
  await bright.click()
  await dark.click()
  await expect.poll(shown).toEqual(['black', 'gray', 'white'])
})

test('shows a color in its direction on the vectorscope', async () => {
  await open('red.arw', () => [0.3, 0.03, 0.03])
  await page.getByRole('button', { name: 'Vectorscope' }).click()
  /** Where the painted place is, seen from the middle, in degrees. */
  const direction = () =>
    page.locator('.vectorscope canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { width, height } = canvas
      const data = canvas.getContext('2d')?.getImageData(0, 0, width, height).data ?? []
      const at = data.findIndex((value, index) => index % 4 === 3 && value === 255) >> 2
      if (at < 0) return undefined
      const x = (at % width) - width / 2
      const y = height / 2 - Math.floor(at / width)
      return (Math.atan2(y, x) * 180) / Math.PI
    })
  // Red is near the top, slightly to the left.
  await expect.poll(direction).toBeGreaterThan(95)
  expect(await direction()).toBeLessThan(125)
  await page.getByLabel("Red at 3 o'clock").check()
  await expect.poll(async () => Math.abs((await direction()) ?? 180)).toBeLessThan(20)
})

test('shows no charts without a decoded photo', async () => {
  await open('decoded.arw')
  const path = join(folder, 'preview-only.arw')
  await writeFile(path, buildTiff({ preview }))
  await openFile(app, page, path)
  await expect(page.getByText('This RAW photo cannot be decoded')).toBeVisible()
  await expect(page.locator('.histogram-red')).toHaveCount(0)
  await expect(page.locator('.scope-drag')).toHaveCount(0)
})
