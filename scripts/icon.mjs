// Makes the icon files of the app from the drawings in `resources`. Run with `npm run icon`.
// It runs in Electron, because its browser can turn the drawings into pictures.
import { Buffer } from 'node:buffer'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { packIco } from './ico.mjs'

const RESOURCES = join(import.meta.dirname, '../resources')
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 256]
/** Up to this size the simpler drawing is used, because fine details blur. */
const SMALL = 32

async function makeIcons() {
  const window = new BrowserWindow({ show: false })
  await window.loadURL('about:blank')

  const draw = async (size) => {
    const file = size <= SMALL ? 'icon-small.svg' : 'icon.svg'
    const svg = readFileSync(join(RESOURCES, file)).toString('base64')
    const url = await window.webContents.executeJavaScript(`(async () => {
      const image = new Image()
      image.src = 'data:image/svg+xml;base64,${svg}'
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = ${size}
      canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size})
      return canvas.toDataURL('image/png')
    })()`)
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  }

  const images = []
  for (const size of ICO_SIZES) images.push({ size, png: await draw(size) })
  writeFileSync(join(RESOURCES, 'icon.ico'), packIco(images))
  writeFileSync(join(RESOURCES, 'icon.png'), await draw(512))
  console.log('Made resources/icon.ico and resources/icon.png.')
}

// Not awaited here, because Electron only gets ready after this file has run.
app
  .whenReady()
  .then(makeIcons)
  .then(
    () => app.exit(0),
    (error) => {
      console.error(error)
      app.exit(1)
    }
  )
