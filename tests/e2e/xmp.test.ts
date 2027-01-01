import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { expectSetting, openFile, launchApp } from '../support/app'

const EXAMPLE = resolve('example/PP_06598.xmp')

let app: ElectronApplication
let page: Page
let folder: string

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'my-camera-raw-e2e-'))
  ;({ app, page } = await launchApp())
})

test.afterAll(async () => {
  await app?.close()
  if (folder) await rm(folder, { recursive: true, force: true })
})

// Start each test with no file open.
test.beforeEach(async () => {
  await page.reload()
})

const openXmp = (path: string | undefined) => openFile(app, page, path)

const panel = (title: string) =>
  page.locator('.panel').filter({ has: page.getByRole('heading', { name: title, exact: true }) })

test('shows the settings of the example in their panels', async () => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await expect(page.getByText('No file open')).toBeVisible()
  await openXmp(EXAMPLE)
  await expect(page.getByText('PP_06598.xmp')).toBeVisible()

  const expected: [panelTitle: string, name: string, text: string][] = [
    ['Basic', 'WhiteBalance', 'Custom'],
    ['Basic', 'Temperature', '5900'],
    ['Basic', 'Tint', '+40'],
    ['Basic', 'Exposure2012', '+0.63'],
    ['Basic', 'Contrast2012', '+24'],
    ['Basic', 'Highlights2012', '-60'],
    ['Basic', 'Shadows2012', '+34'],
    ['Basic', 'Whites2012', '+14'],
    ['Basic', 'Blacks2012', '-20'],
    ['Basic', 'Vibrance', '+15'],
    ['Basic', 'Dehaze', '0'],
    ['Tone Curve', 'ToneCurvePV2012', '0, 0; 255, 255'],
    ['Color Mixer', 'LuminanceAdjustmentBlue', '-8'],
    ['Color Grading', 'ColorGradeMidtoneHue', '36'],
    ['Detail', 'Sharpness', '40'],
    ['Optics', 'LensProfileEnable', 'On'],
    ['Effects', 'PostCropVignetteAmount', '-8'],
    ['Effects', 'PostCropVignetteStyle', 'Highlight Priority'],
    ['Profile and Calibration', 'CameraProfile', 'Adobe Standard'],
    ['Profile and Calibration', 'RedHue', 'Not set'],
    ['Other', 'HasCrop', 'False']
  ]
  for (const [title, name, text] of expected) {
    await expect(panel(title).locator(`[data-setting="${name}"]`)).toBeVisible()
    await expectSetting(page, name, text)
  }

  await expect(page.locator('[data-setting][data-set]')).toHaveCount(86)
  await expect(page.getByRole('group', { name: 'Points' }).getByRole('slider')).toHaveCount(2)
  const sidewaysOverflow = await page
    .locator('.content')
    .evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(sidewaysOverflow).toBe(0)
  expect(errors).toEqual([])
})

test('shows masks and other newer settings as readable entries', async () => {
  await openXmp(resolve('tests/fixtures/newer-settings.xmp'))
  await expect(panel('HDR').locator('[data-setting="HDREditMode"]')).toBeVisible()
  await expectSetting(page, 'HDREditMode', 'On')
  const masks = panel('Masks and Retouching')
  await expect(masks.getByText('Sky', { exact: true })).toBeVisible()
  await expect(masks.getByText('Circular Gradient · On · Amount 1')).toBeVisible()
  await expect(masks.getByText('Paint · Off · Amount 0.5')).toBeVisible()
  // The XML is still there, for anything that the entries leave out.
  await masks.getByText('Show XML').click()
  await expect(masks.locator('pre')).toContainText('CorrectionSyncID')
  await expect(
    panel('Profile and Calibration').getByText('Adobe Color', { exact: true })
  ).toBeVisible()
})

test('shows the glow, transform and masks of Camera Raw 18.6', async () => {
  await openXmp(resolve('tests/fixtures/camera-raw-18.6.xmp'))
  const glow = page.getByRole('region', { name: 'Glow in Camera Raw' })
  await expect(glow.locator('[data-setting]')).toHaveCount(5)
  await expectSetting(page, 'GlowStyle', 'Diffusion')
  await expectSetting(page, 'Glow', '50')
  await expectSetting(page, 'PerspectiveUpright', 'Off')
  await expectSetting(page, 'PerspectiveScale', '100')
  // These are only shown, although other settings of the file can be changed.
  await expect(page.locator('[data-setting="Exposure2012"]').getByRole('slider')).toBeVisible()
  await expect(glow.getByRole('combobox')).toHaveCount(0)
  await expect(panel('Transform').getByRole('combobox')).toHaveCount(0)

  const masks = panel('Masks and Retouching')
  await expect(masks.getByText('Linear Gradient 1', { exact: true })).toBeVisible()
  await expect(masks.getByText('Radial Gradient 1', { exact: true })).toBeVisible()
  await expect(panel('Other').locator('[data-setting]')).toHaveCount(7)
})

test('explains why a file cannot be shown', async () => {
  const broken = join(folder, 'broken.xmp')
  const unrelated = join(folder, 'unrelated.xmp')
  await writeFile(broken, '<x:xmpmeta')
  await writeFile(unrelated, '<note>hi</note>')

  await openXmp(broken)
  await expect(page.getByRole('alert')).toContainText("Can't open broken.xmp")
  await expect(page.getByRole('alert')).toContainText('not valid XML')

  await openXmp(unrelated)
  await expect(page.getByRole('alert')).toContainText("Can't open unrelated.xmp")
  await expect(page.getByRole('alert')).toContainText('no Camera Raw settings')

  await openXmp(EXAMPLE)
  await expect(page.locator('[data-setting="Tint"]')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('keeps the open file when the dialog is cancelled or the next file fails', async () => {
  await openXmp(EXAMPLE)
  await openXmp(undefined)
  await expect(page.getByText('PP_06598.xmp')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)

  await openXmp(join(folder, 'missing.xmp'))
  await expect(page.getByRole('alert')).toContainText('could not be read')
  await expectSetting(page, 'Tint', '+40')
})

test('shows nested data as XML text, never as page content', async () => {
  const path = join(folder, 'nested.xmp')
  await writeFile(
    path,
    `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
      xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/">
      <rdf:Description crs:CameraProfile="&lt;b id='injected'&gt;x&lt;/b&gt;">
        <crs:Look><rdf:Description crs:Name="Vivid"/></crs:Look>
      </rdf:Description>
    </rdf:RDF>`
  )
  await openXmp(path)
  await expect(page.locator('[data-setting="CameraProfile"] dd')).toHaveText(
    "<b id='injected'>x</b>"
  )
  await expect(page.locator('#injected')).toHaveCount(0)
  await page.getByText('Show XML').click()
  await expect(page.locator('[data-setting="Look"] pre')).toContainText('Vivid')
})
