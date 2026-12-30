import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { readPhoto } from '../../src/shared/photo/read'
import { sourceFromBytes } from '../../src/shared/photo/source'
import { Tiff } from '../../src/shared/photo/tiff'
import { cornersJpeg, expectSetting, launchApp, openFile, pixelsOf } from '../support/app'
import { chart, COLORS, expected, numberSetting, sidecar } from '../support/chart'
import { buildRaw, rational, short } from '../support/photo-files'

let app: ElectronApplication
let page: Page
let root: string
let folder: string
let target: string
let preview: Uint8Array

const gps = {
  1: 'N',
  2: rational([10, 1], [20, 1], [30, 1]),
  3: 'E',
  4: rational([106, 1], [1, 1], [0, 1])
}

test.beforeAll(async () => {
  ;({ app, page } = await launchApp('--force-color-profile=srgb'))
  preview = await cornersJpeg(app)
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0
  })
})

test.afterAll(async () => {
  await app?.close()
})

test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'my-camera-raw-export-'))
  folder = join(root, 'photos')
  target = join(root, 'exported')
  await mkdir(folder)
  await mkdir(target)
  await page.reload()
})

test.afterEach(() => rm(root, { recursive: true, force: true }))

const raw = (tags = {}) => buildRaw({ ...chart, preview, gps, tags: { 0x10f: 'SONY', ...tags } })
const dialog = () => page.getByRole('dialog')

/** Answers the next system dialogs with a folder. */
async function choose(path: string): Promise<void> {
  await app.evaluate(({ dialog }, answer) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [answer] })
  }, path)
}

async function openFolder(): Promise<void> {
  await choose(folder)
  await page.getByRole('button', { name: 'Open folder…' }).click()
  await page.getByRole('option').first().click()
  await page.keyboard.press('Control+a')
}

async function openRaw(name: string): Promise<void> {
  await openFile(app, page, join(folder, name))
  await expect(page.locator('.decoded canvas')).toBeVisible()
}

/** Opens the dialog, changes the options and starts. */
async function startExport(options: Record<string, string> = {}, withLocation = false) {
  await choose(target)
  await page.getByRole('button', { name: 'Export…' }).click()
  for (const [label, value] of Object.entries(options)) {
    const field = dialog().getByLabel(label)
    if (/^\d+$/.test(value)) await field.fill(value)
    else await field.selectOption(value)
  }
  const place = dialog().getByLabel('Include the place where the photo was taken')
  if (withLocation) await place.check()
  else if (!options['Metadata']) await expect(place).not.toBeChecked()
  await dialog().getByRole('button', { name: 'Choose folder and export…' }).click()
}

async function finish(text: string): Promise<void> {
  await expect(dialog().getByRole('status')).toHaveText(text)
  await dialog().getByRole('button', { name: 'Close' }).click()
  await expect(dialog()).toHaveCount(0)
}

const PLACES = COLORS.map((_, index) => [(index + 0.5) / COLORS.length, 0.5])

/** The largest difference between two lists of colors. */
const difference = (a: number[][], b: number[][]) =>
  Math.max(...a.flatMap((color, i) => color.map((value, j) => Math.abs(value - (b[i]?.[j] ?? 0)))))

test('exports the open photo with changes that are not saved', async () => {
  await writeFile(join(folder, 'chart.arw'), raw())
  await openRaw('chart.arw')
  await page.locator('[data-setting="Exposure2012"] .slider').press('Shift+ArrowRight')
  await expectSetting(page, 'Exposure2012', '+0.50')
  const colors = COLORS.map((color) => expected(color, [numberSetting('Exposure2012', 0.5)]))

  await startExport({ Quality: '100' })
  await finish('1 photo exported to “exported”.')
  const jpeg = new Uint8Array(await readFile(join(target, 'chart.jpg')))
  expect(difference(await pixelsOf(page, jpeg, PLACES), colors)).toBeLessThanOrEqual(3)
  const photo = await readPhoto(sourceFromBytes(jpeg))
  expect(photo.previewSize).toEqual({ width: chart.width, height: chart.height })
  expect(photo.info).toMatchObject({ camera: 'SONY Test Camera', hasLocation: false })

  // The photo and its settings are still as they were.
  expect(await readdir(folder)).toEqual(['chart.arw'])
  await expect(page.getByText('Not saved')).toBeVisible()

  await startExport({ Format: 'tiff' }, true)
  await finish('1 photo exported to “exported”.')
  const file = new Uint8Array(await readFile(join(target, 'chart.tif')))
  const tiff = await Tiff.open(sourceFromBytes(file))
  const [main = new Map()] = await tiff.directories()
  // This time the location was chosen.
  expect(main.has(0x8825)).toBe(true)
  const start = (await tiff.number(main, 0x111)) ?? 0
  const pixels = new Uint16Array(file.slice(start).buffer)
  const row = (chart.height / 2) * chart.width
  const shown = COLORS.map((_, patch) => {
    const at = (row + patch * 60 + 30) * 3
    return [...pixels.subarray(at, at + 3)].map((value) => value / 257)
  })
  expect(difference(shown, colors)).toBeLessThanOrEqual(0.3)
})

test('exports a folder, and says what is left out', async () => {
  await writeFile(join(folder, 'a.arw'), raw({ 0x112: short(6) }))
  await writeFile(join(folder, 'a.xmp'), sidecar({ Exposure2012: '-1.00', Dehaze: '+20' }))
  await writeFile(join(folder, 'b.arw'), raw())
  await writeFile(join(folder, 'broken.arw'), buildRaw({ ...chart, preview, sensorTags: { 0x103: short(12345) } })) // prettier-ignore
  await writeFile(join(folder, 'c.jpg'), preview)
  await writeFile(join(target, 'b.jpg'), 'old')
  await openFolder()

  await choose(target)
  await page.getByRole('button', { name: 'Export…' }).click()
  await expect(dialog().getByRole('note').first()).toContainText('1 photo will be left out: c.jpg')
  await expect(dialog().getByRole('note').last()).toContainText('without them: Dehaze (1).')
  await dialog().getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog()).toHaveCount(0)

  await startExport({ Colors: 'display-p3', Size: 'limited', 'Longer side in pixels': '180' })
  await expect(dialog().getByRole('listitem')).toHaveText([
    /^broken\.arw: It cannot be decoded/,
    /^c\.jpg: JPEG photos are not exported/
  ])
  await finish('2 photos exported to “exported”.')
  // The old file is still there.
  expect(await readdir(target)).toEqual(['a.jpg', 'b-2.jpg', 'b.jpg'])
  expect(await readFile(join(target, 'b.jpg'), 'utf8')).toBe('old')

  // Turned upright and smaller. The browser reads the profile, so the colors are the same.
  const jpeg = new Uint8Array(await readFile(join(target, 'a.jpg')))
  const { previewSize, orientation } = await readPhoto(sourceFromBytes(jpeg))
  expect([previewSize, orientation]).toEqual([{ width: 30, height: 180 }, 1])
  const shown = await pixelsOf(
    page,
    jpeg,
    PLACES.map(([along]) => [0.5, along ?? 0])
  )
  const settings = [numberSetting('Exposure2012', -1)]
  const colors = COLORS.map((color) => expected(color, settings))
  expect(difference(shown, colors)).toBeLessThanOrEqual(6)

  await startExport({ 'If a file already exists': 'skip', Metadata: 'none' })
  await expect(dialog().getByRole('listitem').first()).toHaveText(/^a\.arw: Skipped/)
  await finish('0 photos exported to “exported”.')
})

test('names the files as the user chose', async () => {
  const exif = { 0x9003: '2026:12:27 14:23:17' }
  await writeFile(join(folder, 'a.arw'), buildRaw({ ...chart, preview, exif }))
  await writeFile(join(folder, 'b.arw'), buildRaw({ ...chart, preview, sensorTags: { 0x103: short(12345) } })) // prettier-ignore
  await writeFile(join(folder, 'c.arw'), buildRaw({ ...chart, preview, exif }))
  await openFolder()
  await choose(target)
  await page.getByRole('button', { name: 'Export…' }).click()
  const pattern = dialog().getByLabel('File name')
  const start = dialog().getByRole('button', { name: 'Choose folder and export…' })
  const example = dialog().locator('.export-example output')
  await expect(pattern).toHaveValue('{name}')
  await expect(example).toHaveText('a.jpg')
  await expect(dialog().getByLabel('First number')).toHaveCount(0)

  await pattern.fill('{place}')
  await expect(dialog().getByRole('alert')).toContainText('The file name cannot have {place}.')
  await expect(example).toHaveCount(0)
  await expect(start).toBeDisabled()

  await pattern.fill('Giáng sinh: {folder} {date} {time} {n}')
  await dialog().getByLabel('First number').fill('998')
  await expect(example).toHaveText('Giáng sinh_ photos 2026-12-27 142317 0998.jpg')
  await start.click()
  // The photo that failed keeps its number, so the others have the number that was expected.
  await expect(dialog().getByRole('listitem')).toHaveText([/^b\.arw: It cannot be decoded/])
  await finish('2 photos exported to “exported”.')
  const names = ['0998', '1000'].map((n) => `Giáng sinh_ photos 2026-12-27 142317 ${n}.jpg`)
  expect((await readdir(target)).sort()).toEqual(names)

  // The dialog remembers the pattern. A new one gives both photos the same name.
  await page.getByRole('button', { name: 'Export…' }).click()
  await expect(pattern).toHaveValue('Giáng sinh: {folder} {date} {time} {n}')
  await pattern.fill('Same')
  await dialog().getByLabel('If a file already exists').selectOption('replace')
  await start.click()
  await finish('2 photos exported to “exported”.')
  expect((await readdir(target)).sort()).toEqual([...names, 'Same-2.jpg', 'Same.jpg'])
})

test('saves no black picture when the graphics card fails', async () => {
  await writeFile(join(folder, 'chart.arw'), raw())
  await openRaw('chart.arw')
  // The context of the export is lost while its picture is read, as it can be after sleep.
  await page.evaluate(() => {
    const { prototype } = WebGL2RenderingContext
    const read = prototype.readPixels as (...values: unknown[]) => void
    prototype.readPixels = function (this: WebGL2RenderingContext, ...values: unknown[]) {
      if (this.canvas instanceof HTMLCanvasElement && !this.canvas.isConnected) {
        this.getExtension('WEBGL_lose_context')?.loseContext()
      }
      read.apply(this, values)
    } as typeof prototype.readPixels
  })
  await startExport()
  await expect(dialog().getByRole('listitem')).toHaveText(/^chart\.arw: .*graphics card failed/)
  await finish('0 photos exported to “exported”.')
  expect(await readdir(target)).toEqual([])
})

test('stops when it is cancelled, and never replaces an open photo', async () => {
  for (const name of ['a', 'b', 'c']) await writeFile(join(folder, `${name}.arw`), raw())
  await writeFile(join(folder, 'a.JPG'), preview)
  await openFolder()
  // Each photo takes a moment, so that there is time to cancel.
  await app.evaluate(({ ipcMain }) => {
    const handlers = (
      ipcMain as unknown as {
        _invokeHandlers: Map<string, (...values: unknown[]) => Promise<unknown>>
      }
    )._invokeHandlers
    const read = handlers.get('photo:get-raw')
    if (!read) throw new Error('No handler')
    handlers.set('photo:get-raw', async (...values) => {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      return read(...values)
    })
  })
  target = folder
  const before = await stat(join(folder, 'a.JPG'))
  await startExport({ 'If a file already exists': 'replace' })
  await expect(dialog().getByRole('status')).toHaveText('Photo 2 of 3: b.arw')
  // Keys for the photos do nothing while the dialog is open.
  await page.keyboard.press('h')
  await dialog().getByRole('button', { name: 'Cancel' }).click()
  await finish('Stopped. 1 photo exported to “photos”.')

  const names = await readdir(folder)
  expect(names).not.toContain('c.jpg')
  expect(names.filter((name) => name.includes('.tmp'))).toEqual([])
  expect((await stat(join(folder, 'a.JPG'))).mtimeMs).toBe(before.mtimeMs)
  expect(Buffer.compare(await readFile(join(folder, 'a.JPG')), preview)).toBe(0)
})
