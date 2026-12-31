import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { Api } from '../../src/shared/api'
import { apply } from '../../src/shared/color/matrix'
import { convert, decodeSrgb, DISPLAY_P3, encodeSrgb, SRGB } from '../../src/shared/color/spaces'
import { iccProfile } from '../../src/shared/export/icc'
import { finishJpeg } from '../../src/shared/export/jpeg'
import { readPhoto } from '../../src/shared/photo/read'
import { sourceFromBytes } from '../../src/shared/photo/source'
import { cornersJpeg, cornersOf, launchApp, openFile, pixelsOf } from '../support/app'
import { addToJpeg, buildRaw, buildTiff, rational, short } from '../support/photo-files'
import {
  buildPng,
  changedBox,
  readTiffPixels,
  type Box,
  type Color,
  type Pixels
} from '../support/pictures'

let app: ElectronApplication
let page: Page
let root: string
let folder: string
let target: string
let preview: Uint8Array

const WIDTH = 600
const HEIGHT = 400
const ORANGE: Color = [230, 90, 20, 255]

/** Starts the app with its own settings folder, so that the logos of this computer stay. */
async function start() {
  const settings = `--user-data-dir=${join(root, 'settings')}`
  ;({ app, page } = await launchApp('--force-color-profile=srgb', settings))
  await app.evaluate(({ dialog, shell }) => {
    dialog.showMessageBoxSync = () => 0
    // Tests put nothing in the recycle bin of this computer.
    const trashed: string[] = []
    Object.assign(globalThis, { trashed })
    shell.trashItem = async (path) => {
      trashed.push(path)
      await process.getBuiltinModule('node:fs/promises').rm(path)
    }
  })
}

test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'my-camera-raw-watermark-'))
  folder = join(root, 'photos')
  target = join(root, 'exported')
  await mkdir(folder)
  await mkdir(target)
  await start()
  preview = await cornersJpeg(app, WIDTH, HEIGHT)
})

test.afterEach(async () => {
  await app.close()
  await rm(root, { recursive: true, force: true })
})

const dialog = () => page.getByRole('dialog')
const startButton = () => dialog().getByRole('button', { name: 'Choose folder and export…' })
const mark = (name: 'Logo' | 'Text') => dialog().getByRole('group', { name, exact: true })

/** A photo with a pattern, so that a pixel in the wrong place is noticed. */
const raw = () =>
  buildRaw({
    width: WIDTH,
    height: HEIGHT,
    light: (x, y) => [0.1 + x / 2000, 0.15 + y / 2000, 0.2],
    preview
  })

/** Answers the next system dialogs with a file or a folder. */
async function choose(path: string): Promise<void> {
  await app.evaluate(({ dialog }, answer) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [answer] })
  }, path)
}

async function openRaw(): Promise<void> {
  await writeFile(join(folder, 'photo.arw'), raw())
  await openFile(app, page, join(folder, 'photo.arw'))
  await expect(page.locator('.decoded canvas')).toBeVisible()
}

const openDialog = () => page.getByRole('button', { name: 'Export…' }).click()

interface Look {
  size?: number
  opacity?: number
  margin?: number
  position?: string
}

async function setLook(name: 'Logo' | 'Text', { position, ...numbers }: Look): Promise<void> {
  for (const [key, value] of Object.entries(numbers)) {
    await mark(name)
      .getByRole('slider', { name: `${name} ${key}` })
      .fill(String(value))
  }
  if (position) await mark(name).getByRole('radio', { name: position, exact: true }).check()
}

async function addLogo(file: Uint8Array, look: Look, name = 'logo.png'): Promise<void> {
  const path = join(root, name)
  await writeFile(path, file)
  await choose(path)
  await mark('Logo').getByRole('checkbox', { name: 'Logo' }).check()
  await mark('Logo').getByRole('button', { name: 'Choose logo…' }).click()
  await expect(mark('Logo').getByRole('combobox').locator('option:checked')).toHaveText('logo')
  await setLook('Logo', look)
}

async function addText(text: string, look: Look): Promise<void> {
  await mark('Text').getByRole('checkbox', { name: 'Text' }).check()
  await mark('Text').getByLabel('Text of the watermark').fill(text)
  await setLook('Text', look)
}

/** Exports the open photo, and returns the file. The dialog must be open, and is closed. */
async function exportAs(options: Record<string, string>, fileName: string): Promise<Uint8Array> {
  for (const [label, value] of Object.entries(options)) {
    const field = dialog().locator('.export-options').getByLabel(label)
    if (/^\d+$/.test(value)) await field.fill(value)
    else await field.selectOption(value)
  }
  const into = await mkdtemp(join(target, 'export-'))
  await choose(into)
  await startButton().click()
  await expect(dialog().getByRole('status')).toContainText('1 photo exported')
  await dialog().getByRole('button', { name: 'Close' }).click()
  return new Uint8Array(await readFile(join(into, fileName)))
}

async function exportTiff(options: Record<string, string> = {}): Promise<Pixels> {
  return readTiffPixels(await exportAs({ Format: 'tiff', ...options }, 'photo.tif'))
}

/** Where the orange logo is in the preview. */
async function boxInPreview(): Promise<Box & { width: number; height: number }> {
  return dialog()
    .getByRole('img')
    .evaluate((canvas) => {
      if (!(canvas instanceof HTMLCanvasElement)) throw new Error('No canvas')
      const { width, height } = canvas
      const { data } = canvas.getContext('2d')?.getImageData(0, 0, width, height) ?? { data: [] }
      const box = { left: width, top: height, right: 0, bottom: 0, width, height }
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const at = (y * width + x) * 4
          if ((data[at] ?? 0) < 200 || (data[at + 2] ?? 0) > 60) continue
          box.left = Math.min(box.left, x)
          box.top = Math.min(box.top, y)
          box.right = Math.max(box.right, x + 1)
          box.bottom = Math.max(box.bottom, y + 1)
        }
      }
      return box
    })
}

test('draws the same logo in all formats and colors, and changes nothing else', async () => {
  test.slow()
  await openRaw()
  const plain: Record<string, Pixels> = {}
  for (const colors of ['srgb', 'display-p3']) {
    await openDialog()
    plain[colors] = await exportTiff({ Colors: colors })
  }

  await openDialog()
  // It covers row 256, where one part of the calculation ends and the next one starts.
  const look = { size: 60, opacity: 100, position: 'middle center' }
  await addLogo(
    buildPng(40, 20, () => ORANGE),
    look
  )
  const box = { left: 180, top: 140, right: 420, bottom: 260 }

  for (const colors of ['srgb', 'display-p3']) {
    const pixels = await exportTiff({ Colors: colors })
    expect(changedBox(plain[colors] as Pixels, pixels)).toEqual(box)
    // The same color has other numbers in Display P3.
    const [red, green, blue] = ORANGE.map((value) => decodeSrgb(value / 255)) as [number, number, number] // prettier-ignore
    const light = colors === 'srgb' ? [red, green, blue] : apply(convert(SRGB, DISPLAY_P3), [red, green, blue]) // prettier-ignore
    const color = light.map((value) => encodeSrgb(value) * 255)
    let worst = 0
    for (let y = box.top; y < box.bottom; y++) {
      for (let x = box.left; x < box.right; x++) {
        color.forEach((value, index) => {
          const shown = (pixels.values[(y * WIDTH + x) * 3 + index] ?? 0) / 257
          worst = Math.max(worst, Math.abs(shown - value))
        })
      }
    }
    expect(worst, colors).toBeLessThanOrEqual(1)

    // The browser reads the profile of the JPEG, so the color is the same in both.
    await openDialog()
    const jpeg = await exportAs({ Format: 'jpeg', Quality: '100', Colors: colors }, 'photo.jpg')
    const inside = [[0.5, 0.5], [0.32, 0.37], [0.68, 0.64], [0.5, 0.638], [0.5, 0.642]] // prettier-ignore
    for (const shown of await pixelsOf(page, jpeg, inside)) {
      shown.forEach((value, index) => {
        expect(Math.abs(value - (ORANGE[index] ?? 0)), `${colors} ${shown}`).toBeLessThanOrEqual(3)
      })
    }
    await openDialog()
  }
})

test('shows in the preview what is exported, in every size', async () => {
  await openRaw()
  await openDialog()
  await addLogo(
    buildPng(30, 40, () => ORANGE),
    { size: 40, opacity: 100, margin: 10, position: 'top right' }
  )
  await expect.poll(async () => (await boxInPreview()).right).toBeGreaterThan(0)
  const { width, height, ...shown } = await boxInPreview()

  for (const longSide of [undefined, '240']) {
    const size: Record<string, string> = longSide
      ? { Size: 'limited', 'Longer side in pixels': longSide }
      : { Size: 'full' }
    const marked = await exportTiff(size)
    await openDialog()
    await mark('Logo').getByRole('checkbox').uncheck()
    const plain = await exportTiff(size)
    const box = changedBox(plain, marked)
    // As parts of the picture. One pixel of the small picture is allowed.
    const allowed = 1 / Math.min(marked.width, width)
    for (const side of ['left', 'right'] as const) {
      const difference = (box?.[side] ?? 0) / marked.width - shown[side] / width
      expect(Math.abs(difference), side).toBeLessThanOrEqual(allowed)
    }
    for (const side of ['top', 'bottom'] as const) {
      const difference = (box?.[side] ?? 0) / marked.height - shown[side] / height
      expect(Math.abs(difference), side).toBeLessThanOrEqual(allowed * 1.5)
    }
    await openDialog()
    await mark('Logo').getByRole('checkbox').check()
  }
})

test('draws text with accents, at its own place and with its own opacity', async () => {
  await openRaw()
  await openDialog()
  const plain = await exportTiff()
  const boxOf = async (text: string, look: Look = {}) => {
    await openDialog()
    await addText(text, look)
    return changedBox(plain, await exportTiff())
  }
  // The margin of 5% is 20 pixels, up to the letters themselves.
  const look = { size: 10, margin: 5, opacity: 100, position: 'bottom right' }
  const box = await boxOf('HH', look)
  expect(box).toMatchObject({ bottom: HEIGHT - 20 })
  // Every letter has a small space after it.
  expect(WIDTH - 20 - (box?.right ?? 0)).toBeGreaterThanOrEqual(0)
  expect(WIDTH - 20 - (box?.right ?? 0)).toBeLessThanOrEqual(4)
  const letters = (box?.bottom ?? 0) - (box?.top ?? 0)
  expect(letters).toBeGreaterThan(24)
  expect(letters).toBeLessThan(34)
  // Accents above and below the letters make it higher. A missing letter would be an empty box.
  const accents = await boxOf('HỘ')
  expect((accents?.bottom ?? 0) - (accents?.top ?? 0)).toBeGreaterThan(letters * 1.2)
  await boxOf('© Giáng sinh 2026')

  // A text that is too long is cut off at both sides.
  expect(await boxOf('W'.repeat(200), { position: 'middle center' })).toMatchObject({
    left: 0,
    right: WIDTH
  })
})

test('keeps the logo when the original is deleted and the app starts again', async () => {
  await openRaw()
  await openDialog()
  const half = buildPng(20, 20, (x) => (x < 10 ? ORANGE : [0, 0, 0, 0]))
  await addLogo(half, { size: 50, opacity: 55, position: 'top left' })
  await addText('©\tAnn', { position: 'top center' })
  await mark('Text').getByLabel('Color of the text').fill('#3366ff')
  // Closing the dialog is enough to remember them.
  await dialog().getByRole('button', { name: 'Cancel' }).click()
  await rm(join(root, 'logo.png'))
  await expect
    .poll(() => readFile(join(root, 'settings', 'watermark.json'), 'utf8').catch(() => ''))
    .toContain('#3366ff')
  await app.close()

  await start()
  await openFile(app, page, join(folder, 'photo.arw'))
  await expect(page.locator('.decoded canvas')).toBeVisible()
  await openDialog()
  await expect(mark('Logo').getByRole('combobox').locator('option')).toHaveText(['Logo HT', 'logo'])
  await expect(mark('Logo').getByRole('slider', { name: 'Logo opacity' })).toHaveValue('55')
  await expect(mark('Logo').getByRole('radio', { name: 'top left' })).toBeChecked()
  await expect(mark('Text').getByLabel('Text of the watermark')).toHaveValue('© Ann')
  await expect(mark('Text').getByLabel('Color of the text')).toHaveValue('#3366ff')
  await setLook('Logo', { opacity: 100 })
  await expect.poll(async () => (await boxInPreview()).right).toBeGreaterThan(0)
  await expect(startButton()).toBeEnabled()

  await mark('Logo').getByRole('button', { name: 'Remove' }).click()
  await expect(dialog().getByRole('alert')).toHaveText('Choose a logo, or turn it off.')
  await expect(startButton()).toBeDisabled()
  expect(await readdir(join(root, 'settings', 'logos'))).toEqual([])
  expect(await app.evaluate(() => (globalThis as unknown as { trashed: string[] }).trashed)).toEqual([join(root, 'settings', 'logos', 'logo.png')]) // prettier-ignore

  // The one that comes with the app cannot be removed.
  await mark('Logo').getByRole('combobox').selectOption('Logo HT')
  await expect(startButton()).toBeEnabled()
  await expect(mark('Logo').getByRole('button', { name: 'Remove' })).toHaveCount(0)
})

const read = async (...path: string[]) => new Uint8Array(await readFile(join(...path)))

test('exports RAW and JPEG photos together, and loses none of them', async () => {
  test.slow()
  const gps = { 2: rational([10, 1], [20, 1], [30, 1]), 4: rational([106, 1], [1, 1], [0, 1]) }
  const turned = buildTiff({ tags: { 0x10f: 'PHONE', 0x112: short(6) }, gps })
  const files: Record<string, Uint8Array> = {
    'a.arw': raw(),
    'a.jpg': addToJpeg(preview, { exif: turned }),
    'b.jpg': preview,
    // The start is good, so it can be listed, but the picture is missing.
    'half.jpg': preview.slice(0, 700),
    'not.jpg': new Uint8Array(1000).fill(65)
  }
  for (const [name, bytes] of Object.entries(files)) await writeFile(join(folder, name), bytes)
  await choose(folder)
  await page.getByRole('button', { name: 'Open folder…' }).click()
  await page.getByRole('option').first().click()
  await page.keyboard.press('Control+a')

  await openDialog()
  const note = dialog().getByRole('note')
  await expect(note).toContainText('3 photos will be left out: a.jpg, b.jpg, half.jpg.')
  await addLogo(
    buildPng(20, 20, () => ORANGE),
    { size: 10, opacity: 100, position: 'middle center' }
  )
  await expect(note).toContainText('3 JPEG photos will be exported without Camera Raw settings')

  const exportAll = async (into: string, existing: string, withLocation = false) => {
    await dialog().getByLabel('If a file already exists').selectOption(existing)
    if (withLocation) {
      await dialog().getByLabel('Include the place where the photo was taken').check()
    }
    await choose(into)
    await startButton().click()
    await expect(dialog().getByRole('status')).toContainText('exported to')
    const text = await dialog().getByRole('status').textContent()
    const problems = await dialog().getByRole('listitem').allTextContents()
    await dialog().getByRole('button', { name: 'Close' }).click()
    await openDialog()
    return { text, problems }
  }
  const failed = [
    expect.stringMatching(/^half\.jpg: It cannot be decoded/),
    expect.stringMatching(/^not\.jpg: It cannot be read/)
  ]
  /** The shape and corners of the exported files, and that they have the logo. */
  const looksOf = async (into: string) => {
    const looks: Record<string, string> = {}
    for (const name of (await readdir(into)).filter(
      (name) => !(name in files) || into !== folder
    )) {
      const file = await read(into, name)
      const [center = []] = await pixelsOf(page, file, [[0.5, 0.5]])
      center.forEach((value, i) => expect(Math.abs(value - (ORANGE[i] ?? 0))).toBeLessThan(8))
      const { info, orientation } = await readPhoto(sourceFromBytes(file))
      expect(orientation).toBe(1)
      const corners = await cornersOf(page, file, 'image/jpeg')
      looks[name] = `${info.camera ?? '-'} ${corners.replace(/ 000.*/, '')}${info.hasLocation ? ' with place' : ''}` // prettier-ignore
    }
    return looks
  }
  const TURNED = 'PHONE tall blue red white green'
  const PLAIN = '- wide red green blue white'
  const RAW = expect.stringMatching(/^Test Camera wide/)

  for (const existing of ['number', 'skip', 'replace']) {
    const into = join(target, existing)
    await mkdir(into)
    expect(await exportAll(into, existing), existing).toEqual({
      text: `3 photos exported to “${existing}”.`,
      problems: failed
    })
    expect(await looksOf(into)).toEqual({ 'a.jpg': RAW, 'a-2.jpg': TURNED, 'b.jpg': PLAIN })
  }
  // The files are from an earlier export now, so they can be skipped and replaced.
  const again = await exportAll(join(target, 'skip'), 'skip')
  expect(again.text).toBe('0 photos exported to “skip”.')
  expect(again.problems.filter((text) => text.includes('Skipped'))).toHaveLength(3)

  // In the folder of the photos, where replacing would destroy them.
  await exportAll(folder, 'replace', true)
  expect(await looksOf(folder)).toEqual({
    'a-2.jpg': RAW,
    'a-3.jpg': `${TURNED} with place`,
    'b-2.jpg': PLAIN
  })
  for (const [name, bytes] of Object.entries(files)) {
    expect(Buffer.compare(await read(folder, name), bytes), name).toBe(0)
  }
})

test('turns JPEG photos upright for all 8 orientations', async () => {
  const originals: Uint8Array[] = []
  for (let orientation = 1; orientation <= 8; orientation++) {
    const exif = buildTiff({ tags: { 0x112: short(orientation) } })
    originals.push(addToJpeg(preview, { exif }))
    await writeFile(join(folder, `${orientation}.jpg`), originals.at(-1) as Uint8Array)
  }
  await choose(folder)
  await page.getByRole('button', { name: 'Open folder…' }).click()
  // The preview shows the first selected photo, which is stored on its side.
  await page.getByRole('option', { name: '6.jpg' }).click()
  await openDialog()
  const look = { size: 10, opacity: 100, margin: 0, position: 'top left' }
  await addLogo(
    buildPng(20, 20, () => ORANGE),
    look
  )
  await expect.poll(async () => (await boxInPreview()).right).toBeGreaterThan(0)
  const { width, height, left, top } = await boxInPreview()
  expect([height > width, left, top]).toEqual([true, 0, 0])
  await dialog().getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('option').first().click()
  await page.keyboard.press('Control+a')
  await openDialog()
  await choose(target)
  await startButton().click()
  await expect(dialog().getByRole('status')).toContainText('8 photos exported')
  for (const [index, original] of originals.entries()) {
    const exported = await read(target, `${index + 1}.jpg`)
    const name = `Orientation ${index + 1}`
    // The browser turns the original by itself, so it shows what is correct.
    const expected = await cornersOf(page, original, 'image/jpeg')
    expect(await cornersOf(page, exported, 'image/jpeg'), name).toBe(expected)
    const [corner = []] = await pixelsOf(page, exported, [[0.02, 0.02]])
    corner.forEach((value, i) => expect(Math.abs(value - (ORANGE[i] ?? 0)), name).toBeLessThan(8))
  }
})

test('keeps the colors of JPEG photos with other color profiles', async () => {
  // The colors of the corners are the strongest ones of Display P3, which sRGB does not have.
  const strong = finishJpeg(preview, {
    profile: iccProfile('display-p3'),
    metadata: { main: new Map() }
  })
  await writeFile(join(folder, 'photo.jpg'), strong)
  await openFile(app, page, join(folder, 'photo.jpg'))
  await openDialog()
  await expect(dialog().getByRole('note')).toContainText('1 photo will be left out')
  await expect(startButton()).toBeDisabled()
  await addLogo(
    buildPng(20, 20, () => ORANGE),
    { size: 10, opacity: 100, position: 'middle center' }
  )
  await expect.poll(async () => (await boxInPreview()).right).toBeGreaterThan(0)

  const cornersIn = ({ width, height, values }: Pixels) =>
    [
      [0.2, 0.2],
      [0.8, 0.2],
      [0.2, 0.8],
      [0.8, 0.8]
    ].map(([x = 0, y = 0]) => {
      // prettier-ignore
      const at = (Math.floor(y * height) * width + Math.floor(x * width)) * 3
      return [...values.subarray(at, at + 3)].map((value) => value / 257)
    })
  const expectNear = (shown: number[][], colors: number[][]) =>
    shown.flat().forEach((value, index) => {
      const difference = Math.abs(value - (colors.flat()[index] ?? 0))
      expect(difference, JSON.stringify(shown)).toBeLessThanOrEqual(4)
    })
  const pure = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]] // prettier-ignore
  const wide = await exportTiff({ Colors: 'display-p3' })
  expect([wide.width, wide.height]).toEqual([WIDTH, HEIGHT])
  expectNear(cornersIn(wide), pure)

  // A photo without a profile has the colors of sRGB, which have other numbers in Display P3.
  await writeFile(join(folder, 'photo.jpg'), preview)
  await openFile(app, page, join(folder, 'photo.jpg'))
  await openDialog()
  const converted = pure.map((color) => {
    const light = color.map((value) => decodeSrgb(value / 255)) as [number, number, number]
    return apply(convert(SRGB, DISPLAY_P3), light).map((value) => encodeSrgb(value) * 255)
  })
  const small = { Colors: 'display-p3', Size: 'limited', 'Longer side in pixels': '300' }
  const limited = await exportTiff(small)
  expect([limited.width, limited.height]).toEqual([300, 200])
  expectNear(cornersIn(limited), converted)
  await openDialog()
  expectNear(cornersIn(await exportTiff({ Colors: 'srgb' })), pure)
})

test('explains what is missing or wrong before it starts', async () => {
  await openRaw()
  await openDialog()
  const alert = dialog().getByRole('alert')
  await expect(alert).toHaveCount(0)
  await mark('Text').getByRole('checkbox').check()
  await expect(alert).toHaveText('Type the text of the watermark, or turn it off.')
  await expect(startButton()).toBeDisabled()
  await mark('Text').getByLabel('Text of the watermark').fill('Ann')
  await expect(alert).toHaveCount(0)
  await expect(startButton()).toBeEnabled()

  await mark('Logo').getByRole('checkbox').check()
  await writeFile(join(root, 'text.png'), 'This is not a picture.')
  await choose(join(root, 'text.png'))
  await mark('Logo').getByRole('button', { name: 'Choose logo…' }).click()
  await expect(alert.first()).toHaveText('This file is not a PNG, WebP, JPEG, BMP or GIF picture.')
  // It starts like a picture, but the rest is missing.
  await writeFile(join(root, 'half.png'), buildPng(50, 50, (x, y) => [x, y, 0, 255]).slice(0, 60))
  await choose(join(root, 'half.png'))
  await mark('Logo').getByRole('button', { name: 'Choose logo…' }).click()
  await expect(alert).toHaveText('This logo is damaged or was deleted. Choose another one.')
  await expect(startButton()).toBeDisabled()
  await mark('Logo').getByRole('checkbox').uncheck()
  await expect(startButton()).toBeEnabled()
})

test('keeps what is chosen when saved data arrives late', async () => {
  // Both answers wait for the test. See docs/failures/late-answers.md.
  await app.evaluate(({ ipcMain }) => {
    const slow = ipcMain as unknown as {
      _invokeHandlers: Map<string, (...values: unknown[]) => Promise<unknown>>
    }
    for (const channel of ['watermark:get', 'logo:list']) {
      const answer = slow._invokeHandlers.get(channel)
      if (!answer) throw new Error('No handler')
      const waiting = new Promise<void>((resolve) =>
        ipcMain.once(`test:${channel}`, () => resolve())
      )
      slow._invokeHandlers.set(channel, async (...values) => {
        const result = await answer(...values)
        await waiting
        return result
      })
    }
  })
  const release = async (channel: string) => {
    await app.evaluate(({ ipcMain }, name) => ipcMain.emit(`test:${name}`), channel)
    // Another answer and two frames later, the page has shown the late one.
    await page.evaluate(async () => {
      await (window as unknown as { api: Api }).api.getAppInfo()
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    })
  }
  await page.reload()
  await openRaw()
  await expect(page.getByRole('button', { name: 'Export…' })).toBeDisabled()
  await release('watermark:get')
  await openDialog()
  await addLogo(
    buildPng(20, 20, () => ORANGE),
    { size: 10 }
  )
  await release('logo:list')
  await expect(mark('Logo').getByRole('combobox').locator('option:checked')).toHaveText('logo')
})

test('fits into small and large windows', async () => {
  await openRaw()
  await openDialog()
  await addText('© Ann', {})
  await mark('Logo').getByRole('checkbox').check()
  for (const [width, height] of [
    [720, 480],
    [1000, 600],
    [1600, 1000]
  ]) {
    // prettier-ignore
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(...size),
      [width, height] as [number, number]
    )
    await expect.poll(() => page.evaluate(() => window.outerWidth)).toBe(width)
    const problems = await page.evaluate(() => {
      const found: string[] = []
      const root = document.documentElement
      if (root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth) {
        found.push('The page scrolls')
      }
      const dialog = document.querySelector('dialog')
      for (const element of dialog?.querySelectorAll('*') ?? []) {
        const style = getComputedStyle(element)
        const isScrolling = /auto|scroll/.test(style.overflowY)
        if (isScrolling && !element.matches('.export-body')) found.push(`${element.className} scrolls`) // prettier-ignore
        if (element.matches('.export-body') && element.scrollWidth > element.clientWidth) {
          found.push('Sideways')
        }
      }
      const box = dialog?.getBoundingClientRect()
      if (!box || box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth)
        found.push('The dialog is cut off')
      return found
    })
    expect(problems, `${width} × ${height}`).toEqual([])
    await expect(startButton()).toBeInViewport({ ratio: 1 })
    // The preview stays in view at the last option.
    await mark('Text').getByRole('slider', { name: 'Text margin' }).scrollIntoViewIfNeeded()
    await expect(dialog().getByRole('img')).toBeInViewport({ ratio: 0.99 })
  }
})
