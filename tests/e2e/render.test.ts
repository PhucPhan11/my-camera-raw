import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cameraProfile, type CameraProfile } from '../../src/shared/color/camera'
import { developPixel, prepareDevelop } from '../../src/shared/color/develop'
import { lookOf } from '../../src/shared/color/look'
import type { Vector } from '../../src/shared/color/matrix'
import { parseXmp } from '../../src/shared/xmp/parse'
import type { Setting } from '../../src/shared/xmp/values'
import {
  cornersJpeg,
  cornersOf,
  expectSetting,
  launchApp,
  openFile,
  pixelsOf
} from '../support/app'
import { buildRaw, long, short, TEST_CAMERA, type RawOptions } from '../support/photo-files'

const EXAMPLE = resolve('example/PP_06598.ARW')

let app: ElectronApplication
let page: Page
let folder: string
let preview: Uint8Array

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'my-camera-raw-render-'))
  ;({ app, page } = await launchApp('--force-color-profile=srgb'))
  preview = await cornersJpeg(app)
  // Discards the changes of a test when the next one reloads the page.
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

const decoded = () => page.locator('.decoded canvas')

async function openRaw(name: string, options: Omit<RawOptions, 'preview'>): Promise<void> {
  const path = join(folder, name)
  await writeFile(path, buildRaw({ ...options, preview }))
  await openFile(app, page, path)
}

const COLORS: Vector[] = [
  [0.02, 0.02, 0.02],
  [0.18, 0.18, 0.18],
  [0.6, 0.6, 0.6],
  [0.3, 0.12, 0.08],
  [0.1, 0.25, 0.12],
  [0.08, 0.12, 0.35]
]

/** Six patches of 60 pixels beside each other. */
const chart = {
  width: 360,
  height: 60,
  light: (x: number): Vector => COLORS[Math.floor(x / 60)] ?? [0, 0, 0]
}

const profile = cameraProfile(TEST_CAMERA)
if (!profile) throw new Error('No profile')
const { asShot } = profile

/** What the calculation says, from 0 to 255. The graphics card should show the same. */
function expected(color: Vector, settings: readonly Setting[] = []): number[] {
  const develop = prepareDevelop(lookOf(settings, asShot), profile as CameraProfile)
  return developPixel(color, develop).map((value) => value * 255)
}

/** The colors in the middle of the patches of the chart. */
async function shownPatches(): Promise<number[][]> {
  const places = COLORS.map((_, index) => [(index + 0.5) / COLORS.length, 0.5])
  return pixelsOf(page, await decoded().screenshot(), places)
}

/** The largest difference between the chart on the screen and the calculation. */
async function chartDifference(settings: readonly Setting[] = []): Promise<number> {
  const shown = await shownPatches()
  const differences = COLORS.flatMap((color, patch) =>
    expected(color, settings).map((value, i) => Math.abs((shown[patch]?.[i] ?? 0) - value))
  )
  return Math.max(...differences)
}

test('decodes a RAW photo and shows the same colors as the calculation', async () => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    // Without a graphics card, as in CI, the browser reports that reading pixels is slow.
    if (message.text().includes('GL Driver Message (OpenGL, Performance')) return
    if (['error', 'warning'].includes(message.type())) errors.push(message.text())
  })
  await openRaw('chart.arw', chart)
  await expect(decoded()).toBeVisible()
  await expect(page.getByRole('img', { name: 'chart.arw' })).toHaveCount(1)
  expect(await chartDifference()).toBeLessThanOrEqual(1.5)
  expect(errors).toEqual([])
})

/** Settings that together use every step of the calculation. */
const SETTINGS: Record<string, string>[] = [
  { Exposure2012: '+1.00' },
  { Exposure2012: '-1.35', Highlights2012: '-100', Shadows2012: '+100' },
  { Highlights2012: '+80', Shadows2012: '-60' },
  { Contrast2012: '+70', Whites2012: '-50', Blacks2012: '+60' },
  { Contrast2012: '-40', Whites2012: '+50', Blacks2012: '-60' },
  { Vibrance: '+80', Saturation: '-20' },
  { Vibrance: '-60', Saturation: '+50' },
  { WhiteBalance: 'Custom', Temperature: '3800', Tint: '-20' },
  { WhiteBalance: 'As Shot', Temperature: '3800', Tint: '-20' },
  { ParametricShadows: '+60', ParametricDarks: '-50', ParametricLights: '+70' }
]

const CURVES = `
  <crs:ToneCurvePV2012><rdf:Seq><rdf:li>0, 20</rdf:li><rdf:li>90, 60</rdf:li><rdf:li>255, 240</rdf:li></rdf:Seq></crs:ToneCurvePV2012>
  <crs:ToneCurvePV2012Blue><rdf:Seq><rdf:li>0, 0</rdf:li><rdf:li>128, 160</rdf:li><rdf:li>255, 255</rdf:li></rdf:Seq></crs:ToneCurvePV2012Blue>`

function sidecar(settings: Record<string, string>, elements = ''): string {
  const attributes = Object.entries(settings).map(([name, value]) => `crs:${name}="${value}"`)
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   ${attributes.join('\n   ')}>${elements}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>`
}

test('shows the same colors as the calculation with every kind of setting', async () => {
  const cases = [...SETTINGS.map((settings) => sidecar(settings)), sidecar({ Tint: '0' }, CURVES)]
  for (const [index, xmp] of cases.entries()) {
    const result = parseXmp(xmp)
    if (!result.ok) throw new Error(result.error)
    await writeFile(join(folder, `settings-${index}.xmp`), xmp)
    await openRaw(`settings-${index}.arw`, chart)
    const name = { name: `settings-${index}.arw` }
    await expect(page.getByRole('img', name).and(page.locator('.decoded'))).toBeVisible()
    const text = JSON.stringify(SETTINGS[index] ?? 'curves')
    expect(await chartDifference(result.settings), text).toBeLessThanOrEqual(1.6)
  }
})

test('changes the picture with a slider, and shows it without settings', async () => {
  await openRaw('edit.arw', chart)
  await expect(decoded()).toBeVisible()
  const setting = (name: string, number: number): Setting => ({
    name,
    raw: String(number),
    value: { kind: 'number', number }
  })
  const near = (settings: Setting[]) =>
    expect.poll(() => chartDifference(settings)).toBeLessThanOrEqual(1.6)
  const slider = (name: string) => page.locator(`[data-setting="${name}"] .slider`)

  await slider('Exposure2012').press('Shift+ArrowRight')
  await expectSetting(page, 'Exposure2012', '+0.50')
  await near([setting('Exposure2012', 0.5)])

  // Holding the key, and the button.
  await page.keyboard.down('b')
  await near([])
  await page.keyboard.up('b')
  await near([setting('Exposure2012', 0.5)])
  const before = page.getByRole('button', { name: 'Before' })
  await before.click()
  await expect(before).toHaveAttribute('aria-pressed', 'true')
  await near([])
  await before.click()

  await page.getByRole('button', { name: 'Undo' }).click()
  await near([])

  // The slider starts at the light of the camera, and the missing half is added.
  const start = Math.round(asShot.temperature / 50) * 50
  await slider('Temperature').press('ArrowLeft')
  await expectSetting(page, 'Temperature', String(start - 50))
  await expectSetting(page, 'Tint', `+${Math.round(asShot.tint)}`)
  await near([setting('Temperature', start - 50), setting('Tint', Math.round(asShot.tint))])
})

test('marks settings that do not change the picture, but only for a decoded photo', async () => {
  const mark = (name: string) => page.locator(`[data-setting="${name}"] .ignored`)
  await openRaw('marks.arw', chart)
  await expect(page.getByText('Settings marked ○ are not shown yet.')).toBeVisible()
  await expect(mark('Texture')).toBeVisible()
  await expect(mark('Exposure2012')).toHaveCount(0)
  const path = join(folder, 'alone.xmp')
  await writeFile(path, sidecar({ Texture: '+20' }))
  await openFile(app, page, path)
  await expectSetting(page, 'Texture', '+20')
  await expect(mark('Texture')).toHaveCount(0)
})

/** The corners for each orientation, row by row, after the photo is turned upright. */
const CORNERS = [
  'wide red green blue white',
  'wide green red white blue',
  'wide white blue green red',
  'wide blue white red green',
  'tall red blue green white',
  'tall blue red white green',
  'tall white green blue red',
  'tall green white red blue'
]

test('crops the photo and turns it upright for all 8 orientations', async () => {
  const [width, height] = [240, 120]
  // The edges outside the crop are green, and must not be seen.
  const light = (x: number, y: number): Vector => {
    if (x < 12 || y < 8 || x >= width + 12 || y >= height + 8) return [0, 0.9, 0]
    const isTop = y - 8 < height / 2
    if (x - 12 < width / 2) return isTop ? [0.9, 0, 0] : [0, 0, 0.9]
    return isTop ? [0, 0.9, 0] : [0.9, 0.9, 0.9]
  }
  for (let orientation = 1; orientation <= 8; orientation++) {
    const name = `turned-${orientation}.arw`
    await openRaw(name, {
      width: width + 24,
      height: height + 16,
      light,
      tags: { 0x112: short(orientation) },
      sensorTags: { 0xc61f: long(12, 8), 0xc620: long(width, height) }
    })
    await expect(page.getByRole('img', { name }).and(page.locator('.decoded'))).toBeVisible()
    const picture = await decoded().screenshot()
    expect(await cornersOf(page, picture, 'image/png'), name).toBe(CORNERS[orientation - 1])
    const ratio = await page.evaluate(() => window.devicePixelRatio)
    const box = await decoded().boundingBox()
    const isTurned = orientation >= 5
    expect((box?.width ?? 0) * ratio).toBeCloseTo(isTurned ? height : width, 0)
    // The corner of the stored photo, a few pixels away from the green edge outside the crop.
    const corner = [2, 3, 6, 7].includes(orientation) ? 0.97 : 0.03
    const side = [3, 4, 7, 8].includes(orientation) ? 0.97 : 0.03
    const [pixel] = await pixelsOf(page, picture, [[corner, side]])
    expect(pixel?.[0], `edge of ${name}`).toBeGreaterThan(200)
    expect(pixel?.[1], `edge of ${name}`).toBeLessThan(50)
  }
})

test('shows the right part at 100%, also after scrolling', async () => {
  // Gray steps from left to right, and a darker lower half.
  const step = (x: number) => 0.1 + 0.8 * (Math.floor(x / 200) / 9)
  await openRaw('large.arw', {
    width: 2000,
    height: 1600,
    light: (x, y) => {
      const value = step(x) * (y < 800 ? 1 : 0.2)
      return [value, value, value]
    }
  })
  await expect(decoded()).toBeVisible()
  await page.getByRole('button', { name: '100%' }).click()
  const frame = page.locator('.photo-frame')
  const gray = async () => {
    const [pixel] = await pixelsOf(page, await decoded().screenshot(), [[0.02, 0.02]])
    return pixel?.[0] ?? 0
  }
  const expectedGray = (x: number, factor: number) => {
    const value = step(x) * factor
    return expected([value, value, value])[0] ?? 0
  }
  const ratio = await page.evaluate(() => window.devicePixelRatio)
  expect(Math.abs((await gray()) - expectedGray(0, 1))).toBeLessThanOrEqual(1.5)
  for (const [x, y, factor] of [
    [850, 100, 1],
    [450, 820, 0.2]
  ] as const) {
    await frame.evaluate((element, [left, top]) => element.scrollTo(left, top), [
      x / ratio,
      y / ratio
    ] as const)
    const text = `at ${x}, ${y}`
    await expect
      .poll(async () => Math.abs((await gray()) - expectedGray(x, factor)), { message: text })
      .toBeLessThanOrEqual(1.5)
  }
})

test('keeps the preview of the camera if a photo cannot be decoded', async () => {
  const note = page.getByText('This RAW photo cannot be decoded')
  // Sensor data that is cut off. LibRaw alone would show it as a black area.
  await openRaw('cut.arw', { ...chart, sensorTags: { 0x117: long(1_000_000) } })
  await expect(note).toBeVisible()
  await expect(page.locator('.photo-stage img')).toBeVisible()
  // Something that LibRaw does not know.
  await openRaw('unknown.arw', { ...chart, sensorTags: { 0x103: short(12345) } })
  await expect(note).toBeVisible()
  await expect(page.locator('.photo-stage img')).toBeVisible()

  await openRaw('good.arw', chart)
  await expect(decoded()).toBeVisible()
})

test('keeps the decoder away from the network', async () => {
  let requests = 0
  const server = createServer((_request, response) => {
    requests++
    response.setHeader('Access-Control-Allow-Origin', '*').end()
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    const files = await readdir('out/renderer/assets')
    const script = files.find((name) => name.startsWith('decode.worker'))
    const [worker] = await Promise.all([
      page.waitForEvent('worker'),
      page.evaluate((path) => {
        const started = new Worker(new URL(path, location.href), { type: 'module' })
        Object.assign(window, { started })
      }, `assets/${script}`)
    ])
    const result = await worker.evaluate(
      (address) =>
        fetch(address).then(
          () => 'reached',
          () => 'blocked'
        ),
      url
    )
    expect(result).toBe('blocked')
    expect(requests).toBe(0)
  } finally {
    server.close()
  }
})

test('decodes the example photo', async () => {
  const start = (await readFile(EXAMPLE)).subarray(0, 7).toString()
  test.skip(start === 'version', 'The example is a Git LFS pointer here')
  await openFile(app, page, EXAMPLE)
  await expect(decoded()).toBeVisible()
  await page.getByRole('button', { name: '100%' }).click()
  const ratio = await page.evaluate(() => window.devicePixelRatio)
  await expect
    .poll(async () => ((await page.locator('.photo-stage').boundingBox())?.width ?? 0) * ratio)
    .toBeCloseTo(6000, 0)
})
