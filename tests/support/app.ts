import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Page
} from '@playwright/test'

/**
 * Starts the built app. Its window ignores the mouse of the computer, and only reacts to the one of
 * the test. See docs/failures/system-mouse-in-tests.md.
 */
export async function launchApp(
  ...args: string[]
): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: ['.', ...args] })
  const page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.setIgnoreMouseEvents(true)
  })
  return { app, page }
}

/** Clicks "Open…" and answers the system file dialog with a path, or cancels it. */
export async function openFile(
  app: ElectronApplication,
  page: Page,
  path: string | undefined
): Promise<void> {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: !filePath, filePaths: filePath ? [filePath] : [] })
  }, path)
  const button = page.getByRole('button', { name: 'Open…' })
  await button.click()
  await expect(button).toBeEnabled()
}

/** Makes a real JPEG whose four corners have different colors, to see how it is turned. */
export async function cornersJpeg(
  app: ElectronApplication,
  width = 400,
  height = 200
): Promise<Uint8Array> {
  const base64 = await app.evaluate(
    ({ nativeImage }, size) => {
      const pixels = Buffer.alloc(size.width * size.height * 4, 255)
      // Blue, green, red: the order that Electron uses for bitmaps.
      const colors = [
        [0, 0, 255],
        [0, 255, 0],
        [255, 0, 0],
        [255, 255, 255]
      ]
      for (let y = 0; y < size.height; y++) {
        for (let x = 0; x < size.width; x++) {
          const corner = (y < size.height / 2 ? 0 : 2) + (x < size.width / 2 ? 0 : 1)
          pixels.set(colors[corner] ?? [], (y * size.width + x) * 4)
        }
      }
      return nativeImage.createFromBitmap(pixels, size).toJPEG(100).toString('base64')
    },
    { width, height }
  )
  return new Uint8Array(Buffer.from(base64, 'base64'))
}

/** Names the colors of the four corners of an image, turned upright by the browser itself. */
export async function cornersOf(page: Page, image: Uint8Array, type: string): Promise<string> {
  return page.evaluate(
    async ({ base64, type }) => {
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type }), {
        imageOrientation: 'from-image'
      })
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No canvas')
      context.drawImage(bitmap, 0, 0)
      const name = (x: number, y: number) => {
        const { data } = context.getImageData(
          Math.floor(bitmap.width * x),
          Math.floor(bitmap.height * y),
          1,
          1
        )
        const bits = [...data.slice(0, 3)].map((value) => (value > 128 ? 1 : 0)).join('')
        return { '100': 'red', '010': 'green', '001': 'blue', '111': 'white' }[bits] ?? bits
      }
      const shape = bitmap.width > bitmap.height ? 'wide' : 'tall'
      return [shape, name(0.2, 0.2), name(0.8, 0.2), name(0.2, 0.8), name(0.8, 0.8)].join(' ')
    },
    { base64: Buffer.from(image).toString('base64'), type }
  )
}

/** Checks what a setting shows, whether it is text, a number field or a list of choices. */
export async function expectSetting(page: Page, name: string, text: string): Promise<void> {
  const cell = page.locator(`[data-setting="${name}"] dd`)
  await expect(cell).toBeVisible()
  await expect
    .poll(
      () =>
        cell.evaluate((element) => {
          const control = element.querySelector('input, select')
          if (control instanceof HTMLInputElement) return control.value || control.placeholder
          if (control instanceof HTMLSelectElement) return control.selectedOptions[0]?.text
          return element.textContent
        }),
      { message: name }
    )
    .toBe(text)
}

/** Colors of an image, from 0 to 255, at places given as parts of its width and height. */
export async function pixelsOf(
  page: Page,
  image: Uint8Array,
  places: readonly (readonly number[])[]
): Promise<number[][]> {
  return page.evaluate(
    async ({ base64, places }) => {
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('No canvas')
      context.drawImage(bitmap, 0, 0)
      const at = (part: number, length: number) => Math.min(length - 1, Math.floor(part * length))
      return places.map(([x = 0, y = 0]) => {
        const { data } = context.getImageData(at(x, bitmap.width), at(y, bitmap.height), 1, 1)
        return [...data.slice(0, 3)]
      })
    },
    { base64: Buffer.from(image).toString('base64'), places }
  )
}
