import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { cornersJpeg, cornersOf, openFile } from '../support/app'
import { addToJpeg, buildTiff, fakeJpeg, rational, short } from '../support/photo-files'

const EXAMPLE = resolve('example/PP_06598.ARW')

let app: ElectronApplication
let page: Page
let folder: string
let corners: Uint8Array

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'my-camera-raw-photo-'))
  app = await electron.launch({ args: ['.'] })
  page = await app.firstWindow()
  corners = await cornersJpeg(app)
})

test.afterAll(async () => {
  await app?.close()
  if (folder) await rm(folder, { recursive: true, force: true })
})

test.beforeEach(async () => {
  await page.reload()
})

async function open(name: string, bytes: Uint8Array): Promise<void> {
  const path = join(folder, name)
  await writeFile(path, bytes)
  await openFile(app, page, path)
}

const stage = () => page.locator('.photo-stage')

async function waitForPhoto(): Promise<void> {
  await expect
    .poll(async () => (await stage().boundingBox())?.width ?? 0, { message: 'photo is shown' })
    .toBeGreaterThan(10)
}

test('shows a RAW photo with the settings beside it', async () => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await copyFile('example/PP_06598.xmp', join(folder, 'photo.xmp'))
  await open('photo.arw', buildTiff({ preview: corners }))
  await waitForPhoto()

  await expect(page.getByRole('img', { name: 'photo.arw' })).toBeVisible()
  await expect(page.locator('[data-setting="Exposure2012"] dd')).toHaveText('+0.63')
  await expect(page.getByText('Settings are not applied')).toBeVisible()

  const photo = await page.locator('.photo').boundingBox()
  const sidebar = await page.locator('.sidebar').boundingBox()
  expect((photo?.x ?? 0) + (photo?.width ?? 0)).toBeLessThanOrEqual((sidebar?.x ?? 0) + 1)
  expect(errors).toEqual([])
})

test('turns photos upright for all 8 orientations', async () => {
  for (let orientation = 1; orientation <= 8; orientation++) {
    const exif = buildTiff({ tags: { 0x112: short(orientation) } })
    const jpeg = addToJpeg(corners, { exif })
    // The browser can do this for JPEG files, so it shows what is correct.
    const expected = await cornersOf(page, jpeg, 'image/jpeg')

    await open(`turned-${orientation}.jpg`, jpeg)
    await waitForPhoto()
    const shownJpeg = await cornersOf(page, await stage().screenshot(), 'image/png')
    expect(shownJpeg, `JPEG with orientation ${orientation}`).toBe(expected)

    const raw = buildTiff({ tags: { 0x112: short(orientation) }, preview: corners })
    await open(`turned-${orientation}.arw`, raw)
    await waitForPhoto()
    const shownRaw = await cornersOf(page, await stage().screenshot(), 'image/png')
    expect(shownRaw, `RAW with orientation ${orientation}`).toBe(expected)
  }
})

test('fits the photo to the window, and shows and moves it at 100%', async () => {
  const big = await cornersJpeg(app, 3000, 2000)
  await open('big.jpg', big)
  await waitForPhoto()
  const frame = page.locator('.photo-frame')
  const overflow = () =>
    frame.evaluate((element) => [
      element.scrollWidth > element.clientWidth,
      element.scrollHeight > element.clientHeight
    ])
  expect(await overflow()).toEqual([false, false])

  await page.getByRole('button', { name: '100%' }).click()
  const ratio = await page.evaluate(() => window.devicePixelRatio)
  await expect.poll(async () => (await stage().boundingBox())?.width).toBeCloseTo(3000 / ratio, 0)
  expect(await overflow()).toEqual([true, true])

  const box = await frame.boundingBox()
  if (!box) throw new Error('No frame')
  await page.mouse.move(box.x + 300, box.y + 300)
  await page.mouse.down()
  await page.mouse.move(box.x + 100, box.y + 150)
  await page.mouse.up()
  expect(await frame.evaluate((element) => [element.scrollLeft, element.scrollTop])).toEqual([
    200, 150
  ])

  await frame.dblclick()
  await expect(page.getByRole('button', { name: 'Fit' })).toHaveAttribute('aria-pressed', 'true')
  expect(await overflow()).toEqual([false, false])
})

test('shows the info of a photo and warns about its location', async () => {
  const coordinates = rational([10, 1], [20, 1], [30, 1])
  const tags = { 0x10f: 'SONY', 0x110: 'ILCE-6400', 0x112: short(6) }
  const exif = {
    0x829a: rational([1, 160]),
    0x829d: rational([4, 1]),
    0x8827: short(2500),
    0xa002: short(6000),
    0xa003: short(4000)
  }
  await open('info.arw', buildTiff({ tags, exif, gps: { 2: coordinates }, preview: corners }))
  const row = (label: string) => page.locator(`[data-info="${label}"] dd`)
  await expect(row('Camera')).toHaveText('SONY ILCE-6400')
  await expect(row('Shutter speed')).toHaveText('1/160 s')
  await expect(row('Aperture')).toHaveText('f/4')
  await expect(row('ISO')).toHaveText('2500')
  // The photo is shown upright, so its size is given that way too.
  await expect(row('Dimensions')).toHaveText('4000 × 6000')
  await expect(row('Lens')).toHaveText('Not available')
  await expect(page.getByRole('note')).toContainText('contains the place where it was taken')

  await open('no-location.arw', buildTiff({ preview: corners }))
  await expect(row('File')).toHaveText('no-location.arw')
  await expect(page.getByRole('note')).toHaveCount(0)
})

test('explains missing settings, unreadable previews and damaged files', async () => {
  await open('no-settings.jpg', corners)
  await expect(page.getByRole('status')).toHaveText('This photo has no Camera Raw settings yet.')

  await open('bad-preview.arw', buildTiff({ preview: fakeJpeg(200) }))
  await expect(page.locator('.photo').getByRole('alert')).toContainText("can't be shown")

  await writeFile(join(folder, 'bad-sidecar.xmp'), '<x')
  await open('bad-sidecar.arw', buildTiff({ preview: corners }))
  await waitForPhoto()
  await expect(page.getByRole('status')).toContainText("Can't read the settings in bad-sidecar.xmp")

  await open('damaged.arw', new Uint8Array(100))
  await expect(page.locator('.failure')).toContainText("Can't open damaged.arw")
  // The photo that was open stays.
  await expect(page.getByRole('img', { name: 'bad-sidecar.arw' })).toBeVisible()
})

test('opens the example photo', async () => {
  const start = (await readFile(EXAMPLE)).subarray(0, 7).toString()
  test.skip(start === 'version', 'The example is a Git LFS pointer here')
  await openFile(app, page, EXAMPLE)
  await waitForPhoto()
  const size = await page
    .getByRole('img', { name: 'PP_06598.ARW' })
    .evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])
  expect(size).toEqual([1616, 1080])
  await expect(page.locator('[data-setting] .value')).toHaveCount(86)
})
