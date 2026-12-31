import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { Vector } from '../../src/shared/color/matrix'
import { toStored, type Orientation } from '../../src/shared/photo/orientation'
import { GLOW, NS } from '../../src/shared/xmp/names'
import { convertText, type Setting } from '../../src/shared/xmp/values'
import { newSidecar, settingChanges, updateXmp } from '../../src/shared/xmp/write'
import { cornersJpeg, expectSetting, launchApp, openFile, pixelsOf } from '../support/app'
import { expectedScene, type Scene } from '../support/glow'
import { buildRaw, fakeJpeg, short } from '../support/photo-files'
import { readTiffPixels, type Pixels } from '../support/pictures'

let app: ElectronApplication
let page: Page
let root: string
let folder: string
let target: string
let preview: Uint8Array

test.beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'my-camera-raw-glow-'))
  const settings = `--user-data-dir=${join(root, 'settings')}`
  ;({ app, page } = await launchApp('--force-color-profile=srgb', settings))
  preview = await cornersJpeg(app)
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0
  })
})

test.afterAll(async () => {
  await app?.close()
  if (root) await rm(root, { recursive: true, force: true })
})

test.beforeEach(async () => {
  folder = await mkdtemp(join(root, 'photos-'))
  target = join(folder, 'exported')
  await mkdir(target)
  await page.reload()
})

const canvas = () => page.locator('.decoded canvas')
const row = (name: string) => page.locator(`[data-setting="${name}"]`)
const button = (name: string) => page.getByRole('button', { name, exact: true })

/** A dark room with a lamp that is not in the middle, and a blue wall on the right. */
const room = (width: number, height: number): Scene => ({
  width,
  height,
  light: (x, y): Vector => {
    const [across, down] = [x / width, y / height]
    if (across >= 0.2 && across < 0.4 && down >= 0.25 && down < 0.5) return [0.9, 0.9, 0.9]
    return across < 0.75 ? [0.02, 0.02, 0.02] : [0.05, 0.08, 0.2]
  }
})
const SMALL = room(480, 320)

/** In the lamp, close to it, further away, and on the wall. As parts of the width and height. */
const PLACES = [[0.3, 0.37], [0.42, 0.37], [0.46, 0.37], [0.3, 0.55], [0.17, 0.2], [0.6, 0.8], [0.8, 0.37]] // prettier-ignore

type Values = Partial<Record<keyof typeof GLOW, string>>

const toSettings = (values: Values): Setting[] =>
  Object.entries(values).map(([key, raw]) => {
    return { name: GLOW[key as keyof typeof GLOW], raw, value: convertText(raw) }
  })

/** Opens a photo with these settings in its sidecar. */
async function openRoom(name: string, scene: Scene, values: Values, tags = {}): Promise<void> {
  const changes = Object.fromEntries(toSettings(values).map(({ name, raw }) => [name, raw]))
  const xmp = updateXmp(newSidecar('arw', new Date()), settingChanges(changes), new Date())
  await writeFile(join(folder, `${name}.xmp`), xmp)
  await writeFile(join(folder, `${name}.arw`), buildRaw({ ...scene, preview, tags }))
  await openFile(app, page, join(folder, `${name}.arw`))
  await expect(page.getByRole('img', { name: `${name}.arw` }).and(page.locator('.decoded'))).toBeVisible() // prettier-ignore
}

const shownAt = async (places: readonly (readonly number[])[]) =>
  pixelsOf(page, await canvas().screenshot(), places)

const difference = (a: readonly number[][], b: readonly number[][]) =>
  Math.max(...a.flatMap((color, i) => color.map((value, j) => Math.abs(value - (b[i]?.[j] ?? 0)))))

/**
 * How far the screen is from the calculation. The photo can lie at half a pixel, which moves a
 * screenshot by a row, so each color has to be between those of the pixels around its place.
 */
async function screenDifference(
  at: (x: number, y: number) => number[],
  width: number,
  height: number
) {
  const shown = await shownAt(PLACES)
  const differences = PLACES.flatMap(([a = 0, b = 0], index) => {
    const [x, y] = [Math.floor(a * width), Math.floor(b * height)]
    const near = [-1, 0, 1].flatMap((down) => [-1, 0, 1].map((across) => at(x + across, y + down)))
    return (shown[index] ?? []).map((value, color) => {
      const values = near.map((pixel) => pixel[color] ?? 0)
      return Math.max(0, value - Math.max(...values), Math.min(...values) - value)
    })
  })
  return Math.max(...differences)
}

async function exportTiff(name: string): Promise<Pixels> {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
  }, target)
  await button('Export…').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Format').selectOption('tiff')
  await dialog.getByRole('button', { name: 'Choose folder and export…' }).click()
  await expect(dialog.getByRole('status')).toContainText('1 photo exported')
  await dialog.getByRole('button', { name: 'Close' }).click()
  return readTiffPixels(new Uint8Array(await readFile(join(target, `${name}.tif`))))
}

/** The colors of an exported picture, from 0 to 255. */
const exportedAt = ({ width, height, values }: Pixels, places: readonly (readonly number[])[]) =>
  places.map(([x = 0, y = 0]) => {
    const at = (Math.floor(y * height) * width + Math.floor(x * width)) * 3
    return [...values.subarray(at, at + 3)].map((value) => value / 257)
  })

const STYLES: Values[] = [
  {},
  { style: 'Diffusion', amount: '80' },
  { style: 'Bloom', amount: '80', spread: '70', warmth: '-60' },
  { style: 'Halation', amount: '100', range: '20', spread: '50', warmth: '40' },
  { style: 'Motion', amount: '100', direction: '20', softness: '30' },
  { style: 'Streak', amount: '100', spread: '70', direction: '-90', softness: '80' }
]

for (const values of STYLES) {
  const style = values.style ?? 'no glow'
  test(`shows ${style} like the calculation, also in an export`, async () => {
    await openRoom('photo', SMALL, values)
    const at = expectedScene(SMALL, toSettings(values))
    const colors = PLACES.map(([x = 0, y = 0]) =>
      at(Math.floor(x * SMALL.width), Math.floor(y * SMALL.height))
    )
    expect(await screenDifference(at, SMALL.width, SMALL.height)).toBeLessThan(1.5)
    expect(difference(exportedAt(await exportTiff('photo'), PLACES), colors)).toBeLessThan(1.5)
  })
}

test('makes every style look different', async () => {
  const shown: { style: string; colors: number[][] }[] = []
  for (const [index, values] of STYLES.entries()) {
    await openRoom(`style-${index}`, SMALL, values)
    const style = values.style ?? 'no glow'
    const colors = await shownAt(PLACES)
    for (const other of shown) {
      expect(difference(colors, other.colors), `${style}, ${other.style}`).toBeGreaterThan(15)
    }
    shown.push({ style, colors })
  }
})

test('is the same for turned photos', async () => {
  // The direction belongs to the upright photo, and the lamp is not in the middle.
  const values: Values = { style: 'Motion', amount: '100', direction: '-30', softness: '60' }
  for (const orientation of [1, 3, 6, 7] as Orientation[]) {
    const name = `turned-${orientation}`
    await openRoom(name, SMALL, values, { 0x112: short(orientation) })
    const [width, height] =
      orientation >= 5 ? [SMALL.height, SMALL.width] : [SMALL.width, SMALL.height]
    // What the photo shows when it is upright. Only the app has to know how it is stored.
    const upright: Scene = {
      width,
      height,
      light: (x, y) => {
        const place = toStored(orientation, SMALL, { x: x + 0.5, y: y + 0.5 })
        return SMALL.light(Math.floor(place.x), Math.floor(place.y))
      }
    }
    const at = expectedScene(upright, toSettings(values))
    const colors = PLACES.map(([x = 0, y = 0]) => at(Math.floor(x * width), Math.floor(y * height)))
    expect(await screenDifference(at, width, height), name).toBeLessThan(1.5)
    expect(difference(exportedAt(await exportTiff(name), PLACES), colors), name).toBeLessThan(1.5)
  }
})

test('is the same at every zoom, and in an export', async () => {
  // Larger than the image that the glow is made from, and exported in several strips.
  const large = room(1920, 1280)
  const values: Values = { style: 'Bloom', amount: '100', spread: '80', warmth: '50' }
  await openRoom('large', large, values)
  const exported = await exportTiff('large')
  expect([exported.width, exported.height]).toEqual([1920, 1280])
  expect(difference(await shownAt(PLACES), exportedAt(exported, PLACES))).toBeLessThanOrEqual(2.5)

  await button('100%').click()
  const frame = page.locator('.photo-frame')
  for (const [left, top] of [
    [0, 0],
    [700, 300]
  ] as const) {
    await frame.evaluate((element, place) => element.scrollTo(...place), [left, top] as const)
    // Where the visible part is in the photo.
    const part = async () =>
      page.evaluate(() => {
        const box = document.querySelector('.decoded canvas')?.getBoundingClientRect()
        const stage = document.querySelector('.photo-stage')?.getBoundingClientRect()
        if (!box || !stage) throw new Error('No photo')
        const { x, y, width, height } = stage
        return [(box.x - x) / width, (box.y - y) / height, box.width / width, box.height / height]
      })
    const compare = async () => {
      const [x = 0, y = 0, width = 0, height = 0] = await part()
      const inView = [[0.1, 0.2], [0.5, 0.5], [0.9, 0.3], [0.3, 0.9]] // prettier-ignore
      const places = inView.map(([a = 0, b = 0]) => [x + a * width, y + b * height])
      return difference(await shownAt(inView), exportedAt(exported, places))
    }
    await expect.poll(compare, { message: `at ${left}, ${top}` }).toBeLessThanOrEqual(2.5)
  }
})

test('is saved for this app only, and says so', async () => {
  await openRoom('edit', SMALL, {})
  const group = page.getByRole('region', { name: 'Glow' })
  await expect(group).toContainText('Camera Raw and Lightroom ignore them.')
  await expect(group.locator('.ignored')).toHaveCount(0)
  const before = await shownAt(PLACES)

  // These do something only for two of the styles.
  const style = row(GLOW.style).getByRole('combobox')
  for (const [name, count] of [
    ['Streak', 1],
    ['Bloom', 0],
    ['Motion', 1],
    ['Diffusion', 0]
  ] as const) {
    await style.selectOption(name)
    await expect(row(GLOW.direction), name).toHaveCount(count)
    await expect(row(GLOW.softness), name).toHaveCount(count)
  }

  // Choosing a style shows something at once.
  await style.selectOption('Bloom')
  await expectSetting(page, GLOW.amount, '50')
  await expect.poll(async () => difference(await shownAt(PLACES), before)).toBeGreaterThan(15)
  await page.getByRole('button', { name: 'Before' }).click()
  await expect.poll(async () => difference(await shownAt(PLACES), before)).toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: 'Before' }).click()
  await row(GLOW.warmth).locator('.slider').press('Shift+ArrowRight')
  await button('Save').click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  const xmp = await readFile(join(folder, 'edit.xmp'), 'utf8')
  expect(xmp).toContain(`"${NS.mcr}"`)
  expect(xmp).toContain('mcr:GlowStyle="Bloom"')
  expect(xmp).not.toContain('crs:Glow')
  const shown = await shownAt(PLACES)
  await openFile(app, page, join(folder, 'edit.arw'))
  await expect(canvas()).toBeVisible()
  await expectSetting(page, GLOW.style, 'Bloom')
  await expect.poll(async () => difference(await shownAt(PLACES), shown)).toBeLessThanOrEqual(1)

  // JPEG photos cannot be changed, so there is nothing to choose.
  await writeFile(join(folder, 'photo.jpg'), fakeJpeg())
  await openFile(app, page, join(folder, 'photo.jpg'))
  await expect(group).toHaveCount(0)
})
