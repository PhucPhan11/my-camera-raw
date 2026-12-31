import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { GLOW } from '../../src/shared/xmp/names'
import { PANELS } from '../../src/shared/xmp/panels'
import { settingChanges, updateXmp } from '../../src/shared/xmp/write'
import { expectSetting, openFile, launchApp } from '../support/app'
import { addToJpeg, buildTiff, fakeJpeg } from '../support/photo-files'

let app: ElectronApplication
let page: Page
let folder: string

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'my-camera-raw-edit-'))
  ;({ app, page } = await launchApp())
})

test.afterAll(async () => {
  await answerCloseWarning('discard')
  await app?.close()
  if (folder) await rm(folder, { recursive: true, force: true })
})

/** Answers the system dialog that appears when a window with unsaved changes closes. */
async function answerCloseWarning(answer: 'discard' | 'keep') {
  await app.evaluate(
    ({ dialog }, choice) => {
      dialog.showMessageBoxSync = () => {
        const counter = globalThis as { closeWarnings?: number }
        counter.closeWarnings = (counter.closeWarnings ?? 0) + 1
        return choice
      }
    },
    answer === 'discard' ? 0 : 1
  )
}

const closeWarnings = () =>
  app.evaluate(() => (globalThis as { closeWarnings?: number }).closeWarnings ?? 0)

test.beforeEach(async () => {
  await answerCloseWarning('discard')
  await page.reload()
  const path = join(folder, 'copy.xmp')
  await writeFile(path, await readFile('example/PP_06598.xmp'))
  await openFile(app, page, path)
})

const row = (name: string) => page.locator(`[data-setting="${name}"]`)
const slider = (name: string) => row(name).getByRole('slider')
const field = (name: string) => row(name).getByRole('textbox')
const undo = () => page.getByRole('button', { name: 'Undo' })
const redo = () => page.getByRole('button', { name: 'Redo' })

test('changes, resets and undoes every slider', async () => {
  test.setTimeout(180_000)
  const sliders = PANELS.flatMap(({ groups }) => groups.flatMap(({ settings }) => settings)).filter(
    ({ range }) => range
  )
  const always = sliders.filter(({ onlyWith }) => !onlyWith)
  expect(always.length).toBeGreaterThan(80)
  await expect(page.locator('.slider')).toHaveCount(always.length)
  await changeEach(always.map(({ name }) => name))

  // The others are only listed if another setting makes them useful.
  const others = sliders.filter(({ onlyWith }) => onlyWith)
  const path = join(folder, 'streak.xmp')
  const changes = settingChanges({ [GLOW.style]: 'Streak' })
  await writeFile(path, updateXmp(await readFile('example/PP_06598.xmp', 'utf8'), changes, new Date())) // prettier-ignore
  await openFile(app, page, path)
  await expect(page.locator('.slider')).toHaveCount(sliders.length)
  await changeEach(others.map(({ name }) => name))
})

/** Changes each slider with a key, resets it, and undoes both. */
async function changeEach(names: readonly string[]): Promise<void> {
  for (const name of names) {
    const before = await field(name).inputValue()
    // Away from the end of the range, so that the key always changes something.
    const isAtEnd = await slider(name).evaluate(
      (input: HTMLInputElement) => input.value === input.max
    )
    await slider(name).press(isAtEnd ? 'ArrowLeft' : 'ArrowRight')
    await expect(field(name), name).not.toHaveValue(before)
    const after = await field(name).inputValue()

    // The keyboard is much faster here than the mouse, which other tests use.
    await row(name).getByRole('button', { name: 'Reset' }).press('Enter')
    await expect(field(name), name).toHaveValue(before)
    await page.keyboard.press('Control+z')
    await expect(field(name), name).toHaveValue(after)
    await page.keyboard.press('Control+z')
    await expect(field(name), name).toHaveValue(before)
    await expect(undo(), name).toBeDisabled()
  }
  await expect(page.getByText('Not saved')).toHaveCount(0)
}

test('keeps everything in place when a setting changes', async () => {
  const place = () => row('Dehaze').boundingBox()
  const before = await place()
  await slider('Sharpness').press('ArrowRight')
  await slider('RedHue').press('ArrowRight')
  await slider('Tint').press('ArrowRight')
  await row('Dehaze').scrollIntoViewIfNeeded()
  const extra = await page.evaluate(() => {
    const { scrollHeight, clientHeight, scrollWidth, clientWidth } = document.documentElement
    return [scrollHeight - clientHeight, scrollWidth - clientWidth]
  })
  expect(extra).toEqual([0, 0])
  expect((await place())?.x).toBe(before?.x)
})

test('drags a slider as one step, and resets it with a double-click', async () => {
  const box = await slider('Contrast2012').boundingBox()
  if (!box) throw new Error('No slider')
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width * 0.62, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, y, { steps: 5 })
  await page.mouse.move(box.x + box.width - 1, y, { steps: 5 })
  await page.mouse.up()
  await expectSetting(page, 'Contrast2012', '+100')
  await expect(row('Contrast2012')).toHaveClass(/changed/)
  await undo().click()
  await expectSetting(page, 'Contrast2012', '+24')
  await redo().click()
  await expectSetting(page, 'Contrast2012', '+100')

  await slider('Contrast2012').dblclick()
  await expectSetting(page, 'Contrast2012', '+24')
  await page.keyboard.press('Control+z')
  await expectSetting(page, 'Contrast2012', '+100')
  await page.keyboard.press('Control+Shift+z')
  await expectSetting(page, 'Contrast2012', '+24')
})

test('takes exact values from the keyboard', async () => {
  await field('Exposure2012').fill('1,5')
  await field('Exposure2012').press('Enter')
  await expectSetting(page, 'Exposure2012', '+1.50')
  await field('Exposure2012').press('ArrowDown')
  await expectSetting(page, 'Exposure2012', '+1.45')
  await field('Exposure2012').press('Shift+ArrowUp')
  await expectSetting(page, 'Exposure2012', '+1.95')

  // Text that is not a number changes nothing, and Escape gives up a draft.
  await field('Exposure2012').fill('bright')
  await field('Exposure2012').blur()
  await expectSetting(page, 'Exposure2012', '+1.95')
  await field('Exposure2012').fill('3')
  await field('Exposure2012').press('Escape')
  await expectSetting(page, 'Exposure2012', '+1.95')
  await field('Exposure2012').fill('99')
  await field('Exposure2012').blur()
  await expectSetting(page, 'Exposure2012', '+5.00')
})

test('adds a missing setting, and keeps related ones consistent', async () => {
  await expectSetting(page, 'RedHue', 'Not set')
  await slider('RedHue').press('ArrowLeft')
  await expectSetting(page, 'RedHue', '-1')
  await row('RedHue').getByRole('button', { name: 'Reset' }).click()
  await expectSetting(page, 'RedHue', 'Not set')

  await row('LensProfileEnable').getByRole('combobox').selectOption('Off')
  await expectSetting(page, 'LensProfileEnable', 'Off')
  await undo().click()
  await expectSetting(page, 'LensProfileEnable', 'On')
})

test('edits the tone curve', async () => {
  const points = row('ToneCurvePV2012').getByRole('slider')
  const graph = row('ToneCurvePV2012').getByRole('group')
  await graph.scrollIntoViewIfNeeded()
  const box = await graph.boundingBox()
  if (!box) throw new Error('No curve')
  // Pressing on the empty graph adds a point, which the same drag then moves.
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.25, { steps: 5 })
  await page.mouse.up()
  await expect(points).toHaveCount(3)
  const [x, y] = ((await points.nth(1).getAttribute('aria-valuetext')) ?? '').split(', ')
  expect(Math.abs(Number(x) - 127)).toBeLessThanOrEqual(2)
  expect(Math.abs(Number(y) - 195)).toBeLessThanOrEqual(2)
  await expectSetting(page, 'ToneCurveName2012', 'Custom')

  await points.nth(1).press('ArrowUp')
  await expect(points.nth(1)).toHaveAttribute('aria-valuenow', String(Number(y) + 1))
  await points.nth(1).press('Delete')
  await expect(points).toHaveCount(2)
  await undo().click()
  await undo().click()
  await undo().click()
  await expect(points).toHaveCount(2)
  await expect(undo()).toBeDisabled()
  await expectSetting(page, 'ToneCurveName2012', 'Linear')
})

test('warns before unsaved changes are lost', async () => {
  const other = join(folder, 'other.arw')
  await writeFile(other, buildTiff({ preview: fakeJpeg() }))
  await slider('Tint').press('ArrowRight')
  await expect(page.getByText('Not saved')).toBeVisible()

  await page.getByRole('button', { name: 'Open…' }).click()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expectSetting(page, 'Tint', '+41')

  await answerCloseWarning('keep')
  const before = await closeWarnings()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
  await expect.poll(closeWarnings).toBe(before + 1)
  await expectSetting(page, 'Tint', '+41')

  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
  }, other)
  await page.getByRole('button', { name: 'Open…' }).click()
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page.locator('.file-name')).toHaveText('other.arw')
  await expect(page.getByText('Not saved')).toHaveCount(0)
  await expect(undo()).toBeDisabled()
})

test('does not offer changes to the settings of a JPEG photo', async () => {
  const path = join(folder, 'photo.jpg')
  const xmp = await readFile('example/PP_06598.xmp', 'utf8')
  await writeFile(path, addToJpeg(fakeJpeg(), { xmp }))
  await openFile(app, page, path)
  await expect(page.getByText('can be viewed, but not changed')).toBeVisible()
  await expectSetting(page, 'Tint', '+40')
  await expect(page.locator('.slider')).toHaveCount(0)
})
