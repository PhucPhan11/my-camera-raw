import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { parseXmp } from '../../src/shared/xmp/parse'
import { expectSetting, launchApp } from '../support/app'
import { sidecar as buildSidecar } from '../support/chart'
import { buildTiff, fakeJpeg, rational, short } from '../support/photo-files'

let app: ElectronApplication
let page: Page
let root: string
let folder: string

const CURVE = `<crs:ToneCurvePV2012><rdf:Seq>
  <rdf:li>0, 0</rdf:li><rdf:li>60, 46</rdf:li><rdf:li>255, 255</rdf:li>
</rdf:Seq></crs:ToneCurvePV2012>`
const SOURCE = { WhiteBalance: 'Custom', Temperature: '4300', Tint: '+7', Exposure2012: '+0.50', ToneCurveName2012: 'Custom', CameraProfile: 'Adobe Color' } // prettier-ignore

/** Every file with settings has these. The app adds them otherwise. */
const BASE = { Version: '15.0', ProcessVersion: '11.0', HasSettings: 'True' }

const sidecar = (settings: Record<string, string>, elements?: string) =>
  buildSidecar({ ...BASE, ...settings }, elements)

/** A photo that says how much light it got. */
const photoFile = (time: [number, number] = [1, 100], iso = 400) =>
  buildTiff({
    preview: fakeJpeg(),
    exif: { 0x829a: rational(time), 0x829d: rational([4, 1]), 0x8827: short(iso) }
  })

test.beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'my-camera-raw-batch-'))
  ;({ app, page } = await launchApp(`--user-data-dir=${join(root, 'settings')}`))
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
  await page.reload()
})

const photo = (name: string) => page.getByRole('option', { name, exact: true })
const button = (name: string) => page.getByRole('button', { name, exact: true })
const dialog = () => page.getByRole('dialog')
const plan = (name: string) =>
  dialog().getByRole('list', { name: 'What will change' }).locator('> li', { hasText: name })
const notice = () => page.locator('.batch-notice')

/** Writes photos, with a sidecar for those that have settings, and opens the folder. */
async function openPhotos(
  photos: Record<string, { file?: Uint8Array; xmp?: string }>
): Promise<void> {
  for (const [name, { file = photoFile(), xmp }] of Object.entries(photos)) {
    await writeFile(join(folder, name), file)
    if (xmp !== undefined) await writeFile(sidecarOf(name), xmp)
  }
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
  }, folder)
  await button('Open folder…').click()
  await expect(page.getByRole('listbox', { name: 'Photos' })).toBeVisible()
}

const sidecarOf = (name: string) => join(folder, name.replace(/\.\w+$/, '.xmp'))

/** The settings in the sidecar of a photo, by name. */
async function saved(name: string): Promise<Record<string, string>> {
  const result = parseXmp(await readFile(sidecarOf(name), 'utf8'))
  if (!result.ok) throw new Error(`Cannot read the sidecar of ${name}`)
  return Object.fromEntries(result.settings.map(({ name, raw }) => [name, raw]))
}

async function selectAll(active: string): Promise<void> {
  await photo(active).click()
  await page.keyboard.press('Control+a')
}

test('copies settings to other photos, and undoes all of it at once', async () => {
  const other = { WhiteBalance: 'As Shot', Temperature: '5100', Tint: '+1', Exposure2012: '-1.00', Dehaze: '+20', CropTop: '0.1' } // prettier-ignore
  const damaged = '<x:xmpmeta'
  await openPhotos({
    '1.ARW': { xmp: sidecar(SOURCE, CURVE) },
    '2.ARW': { xmp: sidecar(other) },
    '3.ARW': {},
    '4.ARW': { xmp: damaged },
    '5.JPG': { file: fakeJpeg() },
    '6.ARW': { xmp: sidecar(SOURCE, CURVE) }
  })
  const before = await saved('2.ARW')
  const sourceText = await readFile(sidecarOf('1.ARW'), 'utf8')
  await expect(button('Copy settings…')).toBeDisabled()
  await selectAll('1.ARW')
  await button('Copy settings…').click()

  // Everything is shown before anything is written.
  await expect(dialog().getByLabel('Copy from')).toHaveValue(/.+/)
  await expect(plan('2.ARW')).toContainText('7 settings')
  await plan('2.ARW').locator('summary').click()
  await expect(plan('2.ARW')).toContainText('Exposure: -1.00 → +0.50')
  await expect(plan('2.ARW')).toContainText('Dehaze: +20 → Not set')
  await expect(plan('4.ARW')).toContainText('Left out. Its .xmp file is damaged')
  await expect(plan('5.JPG')).toContainText('Left out. JPEG photos')
  await expect(plan('6.ARW')).toContainText('Nothing to change')
  await expect(plan('1.ARW')).toHaveCount(0)
  expect(await readdir(folder)).not.toContain('3.xmp')
  await dialog().getByRole('button', { name: 'Change 2 photos' }).click()

  await expect(notice()).toContainText('Settings copied to 2 photos.')
  const source = await saved('1.ARW')
  expect(await saved('2.ARW')).toEqual({ ...source, CameraProfile: undefined, CropTop: '0.1' })
  expect(await saved('3.ARW')).toMatchObject({
    Exposure2012: '+0.50',
    Temperature: '4300',
    ToneCurvePV2012: '0, 0; 60, 46; 255, 255'
  })
  expect(await saved('3.ARW')).not.toHaveProperty('CameraProfile')

  await notice().getByRole('button', { name: 'Undo all' }).click()
  await expect(notice()).toContainText('Old settings are back in 2 photos.')
  expect(await saved('2.ARW')).toEqual(before)
  expect(await saved('3.ARW')).not.toHaveProperty('Exposure2012')
  // The source and the photos that were left out were never written.
  expect(await readFile(sidecarOf('1.ARW'), 'utf8')).toBe(sourceText)
  expect(await readFile(sidecarOf('4.ARW'), 'utf8')).toBe(damaged)
  expect((await readdir(folder)).filter((name) => name.endsWith('.bak'))).toEqual(['2.xmp.bak', '3.xmp.bak']) // prettier-ignore
  await notice().getByRole('button', { name: 'Close' }).click()
  await expect(notice()).toHaveCount(0)
})

test('copies only the chosen settings, also from another photo', async () => {
  await openPhotos({
    '1.ARW': { xmp: sidecar({ Exposure2012: '+1.00', Dehaze: '+5' }) },
    '2.ARW': { xmp: sidecar({ Exposure2012: '-2.00', Dehaze: '+9' }) }
  })
  await selectAll('1.ARW')
  await button('Copy settings…').click()
  await expect(plan('2.ARW')).toContainText('2 settings')
  await dialog().getByRole('button', { name: 'None' }).click()
  await expect(plan('2.ARW')).toContainText('Nothing to change')
  await expect(dialog().getByRole('button', { name: 'Change 0 photos' })).toBeDisabled()
  await dialog().getByLabel('Tone', { exact: true }).check()
  await expect(plan('2.ARW')).toContainText('Exposure: -2.00 → +1.00')
  await dialog().getByLabel('Copy from').selectOption('2.ARW')
  await expect(plan('1.ARW')).toContainText('Exposure: +1.00 → -2.00')

  // Keys that are pressed here must not rate or hide photos.
  await page.keyboard.press('5')
  await page.keyboard.press('h')
  await dialog().getByRole('button', { name: 'Change 1 photo' }).click()
  await expect(notice()).toContainText('Settings copied to 1 photo.')
  expect(await saved('1.ARW')).toEqual({ ...BASE, Exposure2012: '-2.00', Dehaze: '+5' })
  expect(await readFile(sidecarOf('1.ARW'), 'utf8')).not.toContain('Rating')
  await expect(page.locator('.library-count')).toContainText('2 photos, 2 selected')

  // The choice is kept for the next time.
  await button('Copy settings…').click()
  await expect(dialog().getByLabel('Tone', { exact: true })).toBeChecked()
  await expect(dialog().getByLabel('White Balance', { exact: true })).not.toBeChecked()
  await dialog().getByRole('button', { name: 'Cancel' }).click()
  await expect(notice()).toBeVisible()
})

test('uses changes of the open photo that are not saved', async () => {
  await openPhotos({
    '1.ARW': { xmp: sidecar({ Exposure2012: '+1.00' }) },
    '2.ARW': { xmp: sidecar({ Exposure2012: '-2.00' }) }
  })
  await photo('1.ARW').dblclick()
  const field = page.locator('[data-setting="Exposure2012"]').getByRole('textbox')
  await field.fill('3')
  await field.press('Enter')
  await photo('2.ARW').click({ modifiers: ['Control'] })
  // Another photo becomes active, so the app asks about the changes of the open one.
  await dialog().getByRole('button', { name: 'Keep editing' }).click()

  await button('Grid').click()
  await selectAll('1.ARW')
  await button('Copy settings…').click()
  await expect(plan('2.ARW')).toContainText('Exposure: -2.00 → +3.00')
  // As the target, its changes would be in the way.
  await dialog().getByLabel('Copy from').selectOption('2.ARW')
  await expect(plan('1.ARW')).toContainText('Left out. It is open and has changes')
  await dialog().getByLabel('Copy from').selectOption('1.ARW')
  await dialog().getByRole('button', { name: 'Change 1 photo' }).click()
  await expect(notice()).toContainText('Settings copied to 1 photo.')
  expect(await saved('2.ARW')).toEqual({ ...BASE, Exposure2012: '+3.00' })
  expect(await saved('1.ARW')).toEqual({ ...BASE, Exposure2012: '+1.00' })

  // Copying to the open photo asks first, and then shows its new settings.
  await selectAll('2.ARW')
  await button('Copy settings…').click()
  await expect(dialog()).toContainText('1.ARW has changes that are not saved')
  await dialog().getByRole('button', { name: 'Discard changes' }).click()
  await expect(plan('1.ARW')).toContainText('Exposure: +1.00 → +3.00')
  await dialog().getByRole('button', { name: 'Change 1 photo' }).click()
  await expect(notice()).toContainText('Settings copied to 1 photo.')
  await photo('1.ARW').dblclick()
  await expectSetting(page, 'Exposure2012', '+3.00')
  await notice().getByRole('button', { name: 'Undo all' }).click()
  await expectSetting(page, 'Exposure2012', '+1.00')
})

test('never overwrites what changed in the meantime', async () => {
  const xmp = sidecar({ Exposure2012: '-2.00' })
  await openPhotos({
    '1.ARW': { xmp: sidecar({ Exposure2012: '+1.00' }) },
    '2.ARW': { xmp },
    '3.ARW': { xmp },
    '4.ARW': { xmp }
  })
  await selectAll('1.ARW')
  await button('Copy settings…').click()
  await expect(plan('2.ARW')).toContainText('-2.00 → +1.00')
  const outside = sidecar({ Exposure2012: '-3.00' })
  await writeFile(sidecarOf('2.ARW'), outside)
  await dialog().getByRole('button', { name: 'Change 3 photos' }).click()
  await expect(notice()).toContainText('Settings copied to 2 photos.')
  await expect(notice()).toContainText('2.ARW: Not changed. Another program changed its settings')
  expect(await readFile(sidecarOf('2.ARW'), 'utf8')).toBe(outside)

  await writeFile(sidecarOf('3.ARW'), sidecar({ Exposure2012: '+4.00' }))
  await notice().getByRole('button', { name: 'Undo all' }).click()
  await expect(notice()).toContainText('Old settings are back in 1 photo.')
  await expect(notice()).toContainText('3.ARW: Not changed. Its settings were changed again.')
  expect(await saved('3.ARW')).toEqual({ ...BASE, Exposure2012: '+4.00' })
  expect(await saved('4.ARW')).toEqual({ ...BASE, Exposure2012: '-2.00' })
})

test('makes photos as bright as another one', async () => {
  const xmp = sidecar({ Exposure2012: '+0.50', Contrast2012: '+9' })
  await openPhotos({
    '1.ARW': { xmp },
    '2.ARW': { file: photoFile([1, 200]), xmp },
    '3.ARW': { file: photoFile([1, 50]) },
    '4.ARW': { file: photoFile([1, 200], 800), xmp },
    '5.ARW': { file: photoFile([1, 8000], 100) },
    '6.ARW': { file: buildTiff({ preview: fakeJpeg() }) }
  })
  await selectAll('1.ARW')
  await button('Match exposure…').click()
  await expect(plan('2.ARW')).toContainText('Exposure: +0.50 → +1.50')
  await expect(plan('3.ARW')).toContainText('Exposure: Not set → -0.50')
  await expect(plan('4.ARW')).toContainText('Nothing to change')
  await expect(plan('5.ARW')).toContainText('→ +5.00 (the most that is possible)')
  await expect(plan('6.ARW')).toContainText('It does not say its shutter speed, aperture, ISO.')
  await dialog().getByLabel('Make as bright as').selectOption('6.ARW')
  await expect(dialog().getByRole('alert')).toContainText('This photo cannot be used here.')
  await expect(dialog().getByRole('button', { name: 'Change 0 photos' })).toBeDisabled()
  await dialog().getByLabel('Make as bright as').selectOption('1.ARW')
  await dialog().getByRole('button', { name: 'Change 3 photos' }).click()
  await expect(notice()).toContainText('Exposure matched in 3 photos.')
  expect(await saved('2.ARW')).toEqual({ ...BASE, Exposure2012: '+1.50', Contrast2012: '+9' })
  expect(await saved('3.ARW')).toMatchObject({ Exposure2012: '-0.50' })
  expect(await saved('4.ARW')).toEqual({ ...BASE, Exposure2012: '+0.50', Contrast2012: '+9' })
})

test('stops between two photos, and fits into small windows', async () => {
  const photos: Record<string, { file?: Uint8Array; xmp?: string }> = {}
  for (let number = 10; number < 50; number++) photos[`${number}.ARW`] = {}
  await openPhotos({ ...photos, '10.ARW': { xmp: sidecar(SOURCE, CURVE) } })
  await selectAll('10.ARW')
  await button('Copy settings…').click()
  await expect(plan('49.ARW')).toContainText('6 settings')
  for (const size of [
    [720, 480],
    [1600, 1000]
  ] as [number, number][]) {
    // prettier-ignore
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(...size),
      size
    )
    await expect.poll(() => page.evaluate(() => window.outerWidth)).toBe(size[0])
    const sizes = await page.evaluate(() => {
      const box = document.querySelector('dialog')?.getBoundingClientRect()
      const body = document.querySelector('.batch-body')
      const root = document.documentElement
      return {
        isInside: box && box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth, // prettier-ignore
        sideways: (body?.scrollWidth ?? 0) - (body?.clientWidth ?? 0),
        page: root.scrollHeight - root.clientHeight + root.scrollWidth - root.clientWidth
      }
    })
    expect(sizes, String(size)).toEqual({ isInside: true, sideways: 0, page: 0 })
    await expect(dialog().getByRole('button', { name: 'Change 39 photos' })).toBeInViewport({
      ratio: 1
    })
  }

  // The third save waits for the test, so that the button is pressed at a known moment.
  await app.evaluate(({ ipcMain }) => {
    const slow = ipcMain as unknown as {
      _invokeHandlers: Map<string, (...values: unknown[]) => Promise<unknown>>
    }
    const save = slow._invokeHandlers.get('file:save-settings')
    if (!save) throw new Error('No handler')
    let count = 0
    const waiting = new Promise<void>((resolve) => ipcMain.once('test:continue', () => resolve()))
    slow._invokeHandlers.set('file:save-settings', async (...values) => {
      if (++count === 3) await waiting
      return save(...values)
    })
  })
  await dialog().getByRole('button', { name: 'Change 39 photos' }).click()
  await expect(dialog()).toContainText('Photo 3 of 39')
  await dialog().getByRole('button', { name: 'Stop' }).click()
  await app.evaluate(({ ipcMain }) => ipcMain.emit('test:continue'))
  // The photo that is being saved is finished, and no other one is started.
  await expect(notice()).toContainText('Stopped. Settings copied to 3 photos.')
  expect((await readdir(folder)).filter((name) => name.endsWith('.xmp'))).toHaveLength(4)
})
