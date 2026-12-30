import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { cornersJpeg, cornersOf, expectSetting, launchApp } from '../support/app'
import { addToJpeg, buildTiff, short } from '../support/photo-files'

const COUNT = 120

let app: ElectronApplication
let page: Page
let root: string
let folder: string

test.beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'my-camera-raw-folder-'))
  folder = join(root, 'Trip')
  await mkdir(join(folder, 'inside'), { recursive: true })
  await mkdir(join(root, 'empty'))
  ;({ app, page } = await launchApp())
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0
  })

  const preview = await cornersJpeg(app)
  for (let number = 1; number <= COUNT; number++) {
    // The names and the times are in opposite orders.
    const time = new Date(Date.UTC(2026, 0, 1, 0, COUNT - number))
    const text = time.toISOString().slice(0, 19).replace('T', ' ').replaceAll('-', ':')
    const photo = buildTiff({ tags: { 0x112: short(6) }, exif: { 0x9003: text }, preview })
    await writeFile(join(folder, `IMG_${number}.ARW`), photo)
  }
  await writeFile(join(folder, 'IMG_2.xmp'), await readFile('example/PP_06598.xmp'))
  await writeFile(join(folder, 'IMG_3.ARW'), 'damaged')
  await writeFile(join(folder, '._IMG_1.ARW'), 'not a photo')
  await writeFile(join(folder, 'notes.txt'), 'not a photo')
  await writeFile(join(folder, 'inside', 'deep.ARW'), 'not listed')
})

test.afterAll(async () => {
  await app?.close()
  if (root) await rm(root, { recursive: true, force: true })
})

async function openFolder(path: string) {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] })
  }, path)
  await page.getByRole('button', { name: 'Open folder…' }).click()
}

test.beforeEach(async () => {
  await page.reload()
  await openFolder(folder)
  await expect(grid()).toBeVisible()
})

const grid = () => page.getByRole('listbox', { name: 'Photos' })
const strip = () => page.getByRole('listbox', { name: 'Filmstrip' })
const photo = (name: string) => page.getByRole('option', { name, exact: true })
const selected = () =>
  page
    // Not by role, because the choices of the sort menu are options too.
    .locator('.cell[aria-selected="true"]')
    .evaluateAll((options) => options.map((option) => option.getAttribute('aria-label')))
const status = () => page.locator('.library-count')

test('lists the photos of a folder, and draws only those in view', async () => {
  await expect(status()).toHaveText(`Trip: ${COUNT} photos, 1 selected`)
  const names = await page
    .locator('.cell')
    .evaluateAll((options) => options.map((option) => option.getAttribute('aria-label')))
  expect(names.slice(0, 3)).toEqual(['IMG_1.ARW', 'IMG_2.ARW', 'IMG_3.ARW'])
  expect(names.length).toBeLessThan(70)

  await grid().press('End')
  await expect(photo(`IMG_${COUNT}.ARW`)).toBeInViewport()
  await expect(photo('IMG_1.ARW')).toHaveCount(0)
  await expect(photo('IMG_3.ARW')).toHaveCount(0)
})

/** What an `img` element shows, as a PNG. */
async function pictureOf(image: Locator): Promise<Uint8Array> {
  const bytes = await image.evaluate(async (element: HTMLImageElement) => {
    const canvas = new OffscreenCanvas(element.naturalWidth, element.naturalHeight)
    canvas.getContext('2d')?.drawImage(element, 0, 0)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  return new Uint8Array(bytes)
}

test('makes upright thumbnails, and explains when there is none', async () => {
  const image = photo('IMG_1.ARW').locator('img')
  await expect(image).toBeVisible()
  await expect(photo('IMG_3.ARW')).toContainText('No preview')
  // Turned by 90 degrees, as the orientation says.
  expect(await cornersOf(page, await pictureOf(image), 'image/png')).toBe(
    'tall blue red white green'
  )
})

test('turns the thumbnails of JPEG photos only once', async () => {
  // The browser would turn them too, see docs/failures/jpeg-turned-twice.md.
  const upright = join(root, 'Upright')
  await mkdir(upright)
  const exif = buildTiff({ tags: { 0x112: short(6) } })
  await writeFile(join(upright, 'phone.jpg'), addToJpeg(await cornersJpeg(app), { exif }))
  await openFolder(upright)
  const image = photo('phone.jpg').locator('img')
  await expect(image).toBeVisible()
  expect(await cornersOf(page, await pictureOf(image), 'image/png')).toBe(
    'tall blue red white green'
  )
})

test('selects with the mouse and the keyboard', async () => {
  await photo('IMG_2.ARW').click()
  await photo('IMG_5.ARW').click({ modifiers: ['Shift'] })
  expect(await selected()).toEqual(['IMG_2.ARW', 'IMG_3.ARW', 'IMG_4.ARW', 'IMG_5.ARW'])
  await photo('IMG_3.ARW').click({ modifiers: ['ControlOrMeta'] })
  await expect(status()).toContainText('3 selected')

  await grid().press('Home')
  expect(await selected()).toEqual(['IMG_1.ARW'])
  await grid().press('ArrowRight')
  await grid().press('Shift+ArrowRight')
  expect(await selected()).toEqual(['IMG_2.ARW', 'IMG_3.ARW'])
  await grid().press('ArrowDown')
  await grid().press('ArrowUp')
  expect(await selected()).toEqual(['IMG_3.ARW'])
  await grid().press('ControlOrMeta+a')
  await expect(status()).toContainText(`${COUNT} selected`)
})

test('sorts by capture time', async () => {
  await page.getByLabel('Sort by').selectOption('Capture time')
  // Sorting waits until all times are read. The active photo then stays in view at its new place.
  await expect(photo('IMG_1.ARW')).toHaveAttribute('aria-posinset', String(COUNT - 1))
  await grid().press('Home')
  await expect(page.locator('.cell').first()).toHaveAccessibleName(`IMG_${COUNT}.ARW`)
  // The damaged photo has no time, so it comes last.
  await grid().press('End')
  expect(await selected()).toEqual(['IMG_3.ARW'])
})

test('hides photos until they are shown again', async () => {
  await photo('IMG_2.ARW').click()
  await page.keyboard.press('h')
  await page.keyboard.press('h')
  await expect(status()).toHaveText(`Trip: ${COUNT - 2} photos, 1 selected`)
  expect(await selected()).toEqual(['IMG_4.ARW'])
  await page.getByRole('button', { name: 'Show 2 hidden' }).click()
  await expect(photo('IMG_2.ARW')).toBeVisible()
  await expect(status()).toContainText(`${COUNT} photos`)
})

test('opens a photo, and moves through the folder with the filmstrip', async () => {
  await photo('IMG_1.ARW').dblclick()
  await expect(page.locator('.file-name')).toHaveText('IMG_1.ARW')
  await strip().press('ArrowRight')
  await expect(page.locator('.file-name')).toHaveText('IMG_2.ARW')
  await expectSetting(page, 'Tint', '+40')

  // A damaged photo explains itself, and the way to the others stays open.
  await strip().press('ArrowRight')
  await expect(page.locator('.failure')).toContainText("Can't open IMG_3.ARW")
  await strip().press('ArrowRight')
  await expect(page.locator('.file-name')).toHaveText('IMG_4.ARW')
  await expect(page.locator('.failure')).toHaveCount(0)

  // Moving quickly ends at the right photo.
  for (let step = 0; step < 6; step++) await page.keyboard.press('ArrowRight')
  await expect(page.locator('.file-name')).toHaveText('IMG_10.ARW')
  await page.getByRole('button', { name: 'Grid' }).click()
  await expect(photo('IMG_10.ARW')).toHaveAttribute('aria-selected', 'true')
})

test('asks before changes are lost by moving to another photo', async () => {
  await photo('IMG_2.ARW').dblclick()
  await page.locator('[data-setting="Tint"]').getByRole('slider').press('ArrowRight')
  await photo('IMG_1.ARW').click()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(page.locator('.file-name')).toHaveText('IMG_2.ARW')
  await expect(photo('IMG_2.ARW')).toHaveAttribute('aria-selected', 'true')

  await photo('IMG_1.ARW').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.file-name')).toHaveText('IMG_1.ARW')
  expect(await readFile(join(folder, 'IMG_2.xmp'), 'utf8')).toContain('crs:Tint="+41"')

  // Looking at the grid does not close the photo, so nothing is lost and nothing is asked.
  await page.locator('[data-setting="Tint"]').getByRole('slider').press('ArrowRight')
  await page.getByRole('button', { name: 'Grid' }).click()
  await expect(page.getByText('Not saved')).toBeVisible()
  await page.getByRole('button', { name: 'Photo', exact: true }).click()
  await expectSetting(page, 'Tint', '+1')
})

test('explains a folder without photos, and keeps the open one', async () => {
  await openFolder(join(root, 'empty'))
  await expect(page.locator('.failure')).toContainText('no ARW or JPEG photos')
  await expect(status()).toContainText('Trip')
})
