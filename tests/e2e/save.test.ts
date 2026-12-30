import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import type { Api } from '../../src/shared/api'
import { expectSetting, openFile } from '../support/app'
import { buildTiff, fakeJpeg } from '../support/photo-files'

let app: ElectronApplication
let page: Page
let folder: string
let original: string

test.beforeAll(async () => {
  original = await readFile('example/PP_06598.xmp', 'utf8')
  app = await electron.launch({ args: ['.'] })
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0
  })
  page = await app.firstWindow()
})

test.afterAll(async () => {
  await app?.close()
})

test.beforeEach(async () => {
  await page.reload()
  folder = await mkdtemp(join(tmpdir(), 'my-camera-raw-save-'))
  await writeFile(join(folder, 'photo.xmp'), original)
  await writeFile(join(folder, 'photo.arw'), buildTiff({ preview: fakeJpeg() }))
})

test.afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

const row = (name: string) => page.locator(`[data-setting="${name}"]`)
const button = (name: string) => page.getByRole('button', { name, exact: true })
const saved = () => readFile(join(folder, 'photo.xmp'), 'utf8')
const withoutDate = (text: string) => text.replace(/MetadataDate="[^"]*"/, '')

test('saves a change, and only that', async () => {
  await openFile(app, page, join(folder, 'photo.arw'))
  await expect(button('Save')).toBeDisabled()
  await row('Exposure2012').getByRole('textbox').fill('1.2')
  // Without leaving the field first.
  await page.keyboard.press('Control+s')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  expect(withoutDate(await saved())).toBe(withoutDate(original).replace('"+0.63"', '"+1.20"'))
  expect((await readdir(folder)).toSorted()).toEqual(['photo.arw', 'photo.xmp', 'photo.xmp.bak'])

  // Undo still works after saving, and saving again brings the old value back.
  await button('Undo').click()
  await expect(page.getByText('Not saved')).toBeVisible()
  await button('Save').click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  expect(withoutDate(await saved())).toBe(withoutDate(original))
})

test('creates a sidecar, and shows it after opening the photo again', async () => {
  const photo = join(folder, 'new.arw')
  await writeFile(photo, buildTiff({ preview: fakeJpeg() }))
  await openFile(app, page, photo)
  await expect(page.getByText('Change one to add it')).toBeVisible()
  await row('Vibrance').getByRole('slider').press('ArrowRight')
  await button('Save').click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await expect(page.getByText('Change one to add it')).toHaveCount(0)
  await expectSetting(page, 'ProcessVersion', '11.0')

  await openFile(app, page, photo)
  await expectSetting(page, 'Vibrance', '+1')
  await expect(button('Undo')).toBeDisabled()
})

test('asks when another program changed the file', async () => {
  await openFile(app, page, join(folder, 'photo.arw'))
  await row('Tint').getByRole('slider').press('ArrowRight')
  const outside = original.replace('crs:Dehaze="0"', 'crs:Dehaze="+33"')
  await writeFile(join(folder, 'photo.xmp'), outside)

  await button('Save').click()
  await button('Cancel').click()
  expect(await saved()).toBe(outside)
  await expectSetting(page, 'Tint', '+41')

  await button('Save').click()
  await button('Add my changes').click()
  await expectSetting(page, 'Dehaze', '+33')
  await expectSetting(page, 'Tint', '+41')
  await expect(page.getByText('Not saved')).toHaveCount(0)
  expect(await saved()).toContain('crs:Dehaze="+33"')
  expect(await saved()).toContain('crs:Tint="+41"')
})

test('saves before opening another file, and explains failures', async () => {
  const other = join(folder, 'other.arw')
  await writeFile(other, buildTiff({ preview: fakeJpeg() }))
  await openFile(app, page, join(folder, 'photo.arw'))
  await row('Tint').getByRole('slider').press('ArrowRight')
  await rm(join(folder, 'photo.xmp'))
  await button('Save').click()
  await expect(page.locator('.failure')).toContainText('moved or deleted')
  await expectSetting(page, 'Tint', '+41')

  await writeFile(join(folder, 'photo.xmp'), original)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
  }, other)
  await button('Open…').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.file-name')).toHaveText('other.arw')
  expect(await saved()).toContain('crs:Tint="+41"')
})

test('refuses changes that the app itself would never make', async () => {
  await openFile(app, page, join(folder, 'photo.xmp'))
  const attempts = await page.evaluate(async () => {
    const { api } = globalThis as unknown as { api: Api }
    const opened = await api.openFile()
    if (opened.status !== 'opened') return []
    const { id } = opened.file
    const attempt = (file: string, changes: object) =>
      api.saveSettings(file, changes as Record<string, string>, true).then(
        () => 'saved',
        () => 'refused'
      )
    return Promise.all([
      attempt(id, { RawFileName: 'x' }),
      attempt(id, { Tint: 'a\u0000b' }),
      attempt('../photo.xmp', { Tint: '0' })
    ])
  })
  expect(attempts).toEqual(['refused', 'refused', 'refused'])
  expect(await saved()).toBe(original)
})
