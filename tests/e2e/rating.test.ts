import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp } from '../support/app'
import { addToJpeg, buildTiff, fakeJpeg } from '../support/photo-files'

let app: ElectronApplication
let page: Page
let root: string
let folder: string

/** Starts the app with its own settings folder, so that labels of this computer stay as they are. */
async function start() {
  ;({ app, page } = await launchApp(`--user-data-dir=${join(root, 'settings')}`))
  await app.evaluate(({ dialog }, path) => {
    dialog.showMessageBoxSync = () => 0
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
  }, folder)
  await page.getByRole('button', { name: 'Open folder…' }).click()
  await expect(grid()).toBeVisible()
}

test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'my-camera-raw-rating-'))
  folder = await mkdtemp(join(root, 'photos-'))
  const raw = buildTiff({ preview: fakeJpeg() })
  for (let number = 1; number <= 6; number++) {
    await writeFile(join(folder, `IMG_${number}.ARW`), raw)
  }
  await writeFile(join(folder, 'IMG_1.xmp'), await readFile('example/PP_06598.xmp'))
  const xmp = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description
    xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:Rating="2" xmp:Label="To Do"/></rdf:RDF>`
  await writeFile(join(folder, 'IMG_7.JPG'), addToJpeg(fakeJpeg(), { xmp }))
  await start()
})

test.afterEach(async () => {
  await app.close()
  await rm(root, { recursive: true, force: true })
})

const grid = () => page.getByRole('listbox', { name: 'Photos' })
const photo = (name: string) => page.getByRole('option', { name, exact: true })
const status = () => page.locator('.library-count')
const isRated = (name: string, description: string) =>
  expect(photo(name)).toHaveAccessibleDescription(description)

test('rates and labels several photos, also after a restart', async () => {
  await isRated('IMG_7.JPG', 'rating 2 of 5, label To Do')
  await photo('IMG_1.ARW').click()
  await photo('IMG_3.ARW').click({ modifiers: ['Shift'] })
  await page.keyboard.press('4')
  await isRated('IMG_3.ARW', 'rating 4 of 5')
  await page.keyboard.press('6')
  await isRated('IMG_1.ARW', 'rating 4 of 5, label Red')
  await expect(page.getByRole('button', { name: '4 stars' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )

  // The same key takes the label away again. The same star does this for the rating.
  await photo('IMG_2.ARW').click()
  await page.keyboard.press('6')
  await isRated('IMG_2.ARW', 'rating 4 of 5')
  await page.getByRole('button', { name: '4 stars' }).click()
  await isRated('IMG_2.ARW', 'not rated')
  await page.getByLabel('Label', { exact: true }).selectOption('Green')
  await isRated('IMG_2.ARW', 'not rated, label Green')

  await app.close()
  await start()
  await isRated('IMG_1.ARW', 'rating 4 of 5, label Red')
  await isRated('IMG_2.ARW', 'not rated, label Green')
  await isRated('IMG_3.ARW', 'rating 4 of 5, label Red')
  await isRated('IMG_4.ARW', 'not rated')
  expect(await readFile(join(folder, 'IMG_1.xmp'), 'utf8')).toContain('crs:Exposure2012="+0.63"')
})

test('filters, and selects only what is shown', async () => {
  await photo('IMG_1.ARW').click()
  await photo('IMG_4.ARW').click({ modifiers: ['Shift'] })
  await page.keyboard.press('3')
  await isRated('IMG_4.ARW', 'rating 3 of 5')
  await page.getByLabel('Show').selectOption('★★★ or more')
  await expect(status()).toContainText('4 photos, 4 selected')
  await grid().press('ControlOrMeta+a')
  await page.keyboard.press('7')
  await page.getByRole('button', { name: 'Show all' }).click()
  await isRated('IMG_4.ARW', 'rating 3 of 5, label Yellow')
  await isRated('IMG_5.ARW', 'not rated')

  await page.getByLabel('with').selectOption('other labels')
  await expect(status()).toContainText('1 photo,')
  await page.getByLabel('with').selectOption('Purple')
  await expect(page.getByText('No photo to show')).toBeVisible()
  await page.getByRole('button', { name: 'Show all' }).click()
  await expect(status()).toContainText('7 photos')

  // A photo that stops matching disappears, and the next one is selected.
  await page.getByLabel('Show').selectOption('★★★ or more')
  await photo('IMG_2.ARW').click()
  await page.keyboard.press('1')
  await expect(photo('IMG_2.ARW')).toHaveCount(0)
  await expect(photo('IMG_3.ARW')).toHaveAttribute('aria-selected', 'true')
})

test('explains that JPEG photos cannot be rated', async () => {
  const before = await readFile(join(folder, 'IMG_7.JPG'))
  await grid().press('ControlOrMeta+a')
  await page.keyboard.press('5')
  await expect(page.locator('.failure')).toContainText('1 of 7 photos could not be rated')
  await isRated('IMG_6.ARW', 'rating 5 of 5')
  await isRated('IMG_7.JPG', 'rating 2 of 5, label To Do')
  expect(await readFile(join(folder, 'IMG_7.JPG'))).toEqual(before)
})

test('renames and adds labels, and keeps them after a restart', async () => {
  const dialog = page.getByRole('dialog', { name: 'Labels' })
  await page.getByRole('button', { name: 'Edit labels…' }).click()
  await dialog.getByLabel('Name of label 1').fill('Khách chọn')
  await dialog.getByRole('button', { name: 'Add label' }).click()
  await expect(dialog.getByRole('alert')).toContainText('needs a name')
  await dialog.getByLabel('Name of label 6').fill('To Do')
  // Keys that are typed here must not rate photos.
  await dialog.getByLabel('Name of label 2').fill('')
  await dialog.getByLabel('Name of label 2').pressSequentially('Top 5')
  // The new names count at once, even if writing them takes a while.
  await app.evaluate(({ ipcMain }) => {
    const slow = ipcMain as unknown as {
      _invokeHandlers: Map<string, (...values: unknown[]) => Promise<unknown>>
    }
    const save = slow._invokeHandlers.get('labels:set')
    if (!save) throw new Error('No handler')
    slow._invokeHandlers.set('labels:set', async (...values) => {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      return save(...values)
    })
  })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await isRated('IMG_1.ARW', 'not rated')

  await photo('IMG_1.ARW').click()
  await page.keyboard.press('6')
  await isRated('IMG_1.ARW', 'not rated, label Khách chọn')
  expect(await readFile(join(folder, 'IMG_1.xmp'), 'utf8')).toContain('xmp:Label="Khách chọn"')

  const saved = join(root, 'settings', 'labels.json')
  await expect.poll(() => readFile(saved, 'utf8').catch(() => '')).toContain('Khách chọn')
  await app.close()
  await start()
  await page.getByLabel('with').selectOption('Khách chọn')
  await expect(status()).toContainText('1 photo')
  await page.getByLabel('with').selectOption('To Do')
  await expect(photo('IMG_7.JPG')).toBeVisible()
})

test('rates the open photo without losing changes to its settings', async () => {
  await photo('IMG_1.ARW').dblclick()
  await page.locator('[data-setting="Tint"]').getByRole('slider').press('ArrowRight')
  await page.keyboard.press('5')
  await isRated('IMG_1.ARW', 'rating 5 of 5')
  await expect(page.getByText('Not saved')).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  const saved = await readFile(join(folder, 'IMG_1.xmp'), 'utf8')
  expect(saved).toContain('xmp:Rating="5"')
  expect(saved).toContain('crs:Tint="+41"')

  // Typing a number into a setting is not a rating.
  await page.locator('[data-setting="Tint"]').getByRole('textbox').fill('')
  await page.keyboard.type('3')
  await page.keyboard.press('Enter')
  await isRated('IMG_1.ARW', 'rating 5 of 5')
})
