import type { Develop } from '../../../shared/color/develop'
import { TONE_STEPS } from '../../../shared/color/develop'
import { GLOW_PASSES, glowRadius } from '../../../shared/color/glow'
import type { Matrix, Vector } from '../../../shared/color/matrix'
import { convert, PRO_PHOTO, SRGB, type RgbSpace } from '../../../shared/color/spaces'
import { exportSize } from '../../../shared/export/options'
import { swapsSides, toStored, type Orientation } from '../../../shared/photo/orientation'
import type { PixelSize } from '../../../shared/photo/read'
import type { Crop } from '../../../shared/photo/sensor'
import type { SensorData } from './sensor-data'
import {
  BLUR,
  BRIGHTNESS,
  COLORS,
  DEVELOP,
  GLOW_BLUR,
  GLOW_SOURCE,
  GLOW_TRAIL,
  GREEN,
  GUIDE,
  VERTEX,
  VIEW
} from './shaders'

/** Whether to mark the places where details are lost. */
export interface Warnings {
  dark: boolean
  bright: boolean
}

/** The part of the upright photo to draw, in pixels of the photo, and the size to draw it in. */
export interface View {
  region: Crop
  size: PixelSize
}

/** What a part of the photo is prepared for. */
type Use = 'screen' | 'charts' | 'export'

const NO_WARNINGS: Warnings = { dark: false, bright: false }

interface Place {
  x: number
  y: number
}

const FRAGMENTS = {
  green: GREEN,
  colors: COLORS,
  view: VIEW,
  brightness: BRIGHTNESS,
  blur: BLUR,
  guide: GUIDE,
  glowSource: GLOW_SOURCE,
  glowBlur: GLOW_BLUR,
  glowTrail: GLOW_TRAIL,
  develop: DEVELOP
}

/** The rows of the texture with the curves. */
const CURVES = ['all', 'red', 'green', 'blue'] as const

/** The longer side of the image that is used to find the brightness around each pixel. */
const GUIDE_SIZE = 1024
/** The longer side of the image that the glow is made from. It is blurred, so it can be smaller. */
const GLOW_SIZE = 512
/** The longer side of the small picture that `measure` returns. */
export const MEASURED_SIZE = 512
/** How far around, as a part of the longer side. */
const GUIDE_RADIUS = 0.025

/**
 * Turns sensor data into a picture on the graphics card. There is one for the whole app, which
 * holds one photo at a time, because a photo of 24 megapixels takes about 190 MB there.
 *
 * Changing a setting only repeats the last step, `draw`. See docs/decisions/rendering.md.
 */
export class Renderer {
  private readonly programs: Readonly<Record<keyof typeof FRAGMENTS, Program>>
  private readonly toneTexture: WebGLTexture
  private photo?: Readonly<{
    texture: WebGLTexture
    /** The brightness around each place. It does not depend on the settings. */
    guide: WebGLTexture
    /** The whole photo in the size for the glow, and two images to calculate it in. */
    small: WebGLTexture
    glow: readonly [WebGLTexture, WebGLTexture]
    crop: Crop
    orientation: Orientation
  }>
  /** Parts of the photo in the size that is needed. */
  private readonly views = new Map<Use, { texture: WebGLTexture; key: string }>()
  /** The last glow, and the settings that it was calculated for. */
  private lastGlow?: { key: string; texture: WebGLTexture }

  /** @throws {Error} if the graphics card cannot do what is needed. */
  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: 'high-performance'
    })
    if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('No WebGL 2')
    this.gl = gl
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.bindVertexArray(gl.createVertexArray())
    const program = (name: keyof typeof FRAGMENTS) => new Program(gl, FRAGMENTS[name])
    this.programs = {
      green: program('green'),
      colors: program('colors'),
      view: program('view'),
      brightness: program('brightness'),
      blur: program('blur'),
      guide: program('guide'),
      glowSource: program('glowSource'),
      glowBlur: program('glowBlur'),
      glowTrail: program('glowTrail'),
      develop: program('develop')
    }
    this.toneTexture = this.createTexture(gl.R32F, { width: TONE_STEPS, height: CURVES.length })
  }

  private readonly gl: WebGL2RenderingContext

  get isLost(): boolean {
    return this.gl.isContextLost()
  }

  /** Finds the missing colors of all pixels. This takes a moment, and is done once per photo. */
  load(sensor: SensorData, orientation: Orientation, toLuma: Vector): void {
    this.unload()
    const { gl } = this
    const { width, height, pattern, black, white } = sensor
    const size = { width, height }
    if (Math.max(width, height) > (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)) {
      throw new Error('The photo is too large for the graphics card')
    }
    const values = this.createTexture(gl.R16UI, size)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2)
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      width,
      height,
      gl.RED_INTEGER,
      gl.UNSIGNED_SHORT,
      sensor.values
    )
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    const gain = sensor.colors.asShot
    const green = this.createTexture(gl.RG16F, size)
    this.run('green', green, size, (set) => {
      set.texture('values', values)
      set.integers('pattern', pattern)
      set.numbers('black', black)
      set.numbers('white', [white])
      set.numbers('gain', gain)
    })
    gl.deleteTexture(values)
    const texture = this.createTexture(gl.RGBA16F, size)
    this.run('colors', texture, size, (set) => {
      set.texture('green', green)
      set.integers('pattern', pattern)
      set.numbers('gain', gain)
    })
    gl.deleteTexture(green)
    const guide = this.createGuide(texture, sensor.crop, toLuma)
    const { small, size: glowSize } = this.createSmall(texture, sensor.crop, GLOW_SIZE)
    const glow = [this.createSmooth(glowSize), this.createSmooth(glowSize)] as const
    this.photo = { texture, guide, small, glow, crop: sensor.crop, orientation }
    if (gl.getError() !== gl.NO_ERROR) {
      this.unload()
      throw new Error('The graphics card could not load the photo')
    }
  }

  /** Gives the memory back. The canvas keeps the last picture. */
  unload(): void {
    if (this.photo) {
      const { texture, guide, small, glow } = this.photo
      for (const used of [texture, guide, small, ...glow]) this.gl.deleteTexture(used)
    }
    for (const { texture } of this.views.values()) this.gl.deleteTexture(texture)
    this.photo = undefined
    this.lastGlow = undefined
    this.views.clear()
  }

  /** Draws a part of the photo on the canvas. */
  draw(view: View, develop: Develop, warnings: Warnings): void {
    if (!this.photo) return
    const { canvas } = this
    const { size } = view
    const texture = this.prepareView('screen', view)
    if (canvas.width !== size.width) canvas.width = size.width
    if (canvas.height !== size.height) canvas.height = size.height
    // One pixel of the picture is one pixel of the screen.
    canvas.style.width = `${size.width / window.devicePixelRatio}px`
    canvas.style.height = `${size.height / window.devicePixelRatio}px`
    this.develop(undefined, texture, view, develop, SRGB, warnings)
  }

  /** The whole photo in a small size, as bytes for red, green, blue and alpha. */
  measure(develop: Develop): Uint8Array {
    if (!this.photo) return new Uint8Array()
    const { width, height } = uprightSize(this.photo.crop, this.photo.orientation)
    const size = exportSize({ width, height }, MEASURED_SIZE)
    const view = { region: { x: 0, y: 0, width, height }, size }
    return this.read(view, develop, SRGB, 'bytes', 'charts') as Uint8Array
  }

  /**
   * Calculates a part of the photo and returns it, row by row from the top. Each pixel has four
   * values: bytes, or numbers from 0 to 1.
   */
  read(
    view: View,
    develop: Develop,
    space: RgbSpace,
    kind: 'bytes' | 'floats',
    use: Use = 'export'
  ): Uint8Array | Float32Array {
    const { gl } = this
    const { width, height } = view.size
    const isBytes = kind === 'bytes'
    const source = this.prepareView(use, view)
    const target = this.createTexture(isBytes ? gl.RGBA8 : gl.RGBA32F, view.size)
    const values = isBytes
      ? new Uint8Array(width * height * 4)
      : new Float32Array(width * height * 4)
    const type = isBytes ? gl.UNSIGNED_BYTE : gl.FLOAT
    this.develop(
      { texture: target, read: () => gl.readPixels(0, 0, width, height, gl.RGBA, type, values) },
      source,
      view,
      develop,
      space,
      NO_WARNINGS
    )
    gl.deleteTexture(target)
    // Reading starts with the last row.
    const row = width * 4
    const spare = values.slice(0, row)
    for (let top = 0, bottom = height - 1; top < bottom; top++, bottom--) {
      spare.set(values.subarray(top * row, (top + 1) * row))
      values.copyWithin(top * row, bottom * row, (bottom + 1) * row)
      values.set(spare, bottom * row)
    }
    return values
  }

  /**
   * The graphics card reports nothing by itself: after a failure, pictures are just black.
   *
   * @throws {Error} if something went wrong since the last check.
   */
  check(): void {
    const { gl } = this
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) {
      throw new Error('The graphics card failed')
    }
  }

  /** Gives everything back. The renderer cannot be used afterwards. */
  close(): void {
    this.unload()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }

  private develop(
    /** Missing for the canvas. */
    target: { texture: WebGLTexture; read: () => void } | undefined,
    source: WebGLTexture,
    view: View,
    develop: Develop,
    space: RgbSpace,
    warnings: Warnings
  ): void {
    if (!this.photo) return
    const { gl } = this
    const { crop } = this.photo
    const glow = this.prepareGlow(develop)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.toneTexture)
    CURVES.forEach((name, row) => {
      const table = develop.tone[name]
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, TONE_STEPS, 1, gl.RED, gl.FLOAT, table)
    })
    this.run(
      'develop',
      target?.texture ?? null,
      view.size,
      (set) => {
        set.texture('view', source)
        set.texture('tone', this.toneTexture)
        this.setLight(set, develop)
        if (glow && develop.glow) {
          set.texture('glow', glow)
          set.numbers('glowColor', develop.glow.color)
          set.numbers('glowLoss', [develop.glow.loss])
        } else set.numbers('glowColor', [0, 0, 0])
        set.place((x, y) => {
          const { x: across, y: along } = this.placeOf(view, x, y)
          return { x: (across - crop.x) / crop.width, y: (along - crop.y) / crop.height }
        })
        set.matrix('toScreen', convert(PRO_PHOTO, space))
        set.numbers('vibrance', [develop.vibrance])
        set.numbers('saturation', [develop.saturation])
        set.numbers('warnings', [Number(warnings.dark), Number(warnings.bright)])
      },
      target?.read
    )
  }

  /** What the programs need that calculate the light of a pixel, and which of it glows. */
  private setLight(set: Program, develop: Develop): void {
    if (!this.photo) return
    set.texture('guide', this.photo.guide)
    set.matrix('toProPhoto', develop.toProPhoto)
    set.numbers('toLuma', develop.toLuma)
    for (const name of ['exposure', 'highlights', 'shadows'] as const) {
      set.numbers(name, [develop[name]])
    }
    if (!develop.glow) return
    const { kind, gain, from, to, limit, boost } = develop.glow
    set.numbers('glowTones', [from, to])
    set.numbers('glowGain', [gain])
    set.numbers('glowLimit', [limit])
    set.numbers('glowBoost', [boost])
    set.numbers('isHaze', [Number(kind === 'haze')])
    set.numbers('isHalo', [Number(kind === 'halo')])
  }

  /**
   * The light that spreads from bright places. It always comes from the whole photo, so that it is
   * the same at every zoom, and in every strip of an export.
   */
  private prepareGlow(develop: Develop): WebGLTexture | undefined {
    const { glow, toProPhoto, exposure, highlights, shadows } = develop
    if (!glow || !this.photo) return undefined
    const { crop, orientation, small, glow: textures } = this.photo
    const [result, spare] = textures
    const { trail } = glow
    // The color and the loss are only used later, when the picture adds the glow.
    const source = { ...glow, color: undefined, loss: undefined }
    const key = JSON.stringify([source, toProPhoto, exposure, highlights, shadows])
    if (key === this.lastGlow?.key) return this.lastGlow.texture
    const size = smallSize(crop, GLOW_SIZE)
    this.run('glowSource', result, size, (set) => {
      set.texture('photo', small)
      this.setLight(set, develop)
    })
    const longerSide = Math.max(size.width, size.height)
    const radius = glowRadius(glow, longerSide)
    const blur = (source: WebGLTexture, target: WebGLTexture, direction: [number, number]) =>
      this.run('glowBlur', target, size, (set) => {
        set.texture('source', source)
        set.numbers('direction', direction)
        set.numbers('radius', [radius])
      })
    for (let pass = 0; pass < GLOW_PASSES; pass++) {
      blur(result, spare, [1, 0])
      blur(spare, result, [0, 1])
    }
    if (trail) {
      // The copy is as the photo is stored, which can be turned.
      const [start, end] = [{ x: 0, y: 0 }, trail].map((at) => toStored(orientation, crop, at))
      const way = start && end ? [end.x - start.x, end.y - start.y] : [0, 0]
      this.run('glowTrail', spare, size, (set) => {
        set.texture('source', result)
        set.numbers('way', way)
        set.numbers('trailLength', [trail.length * longerSide])
        set.numbers('goesBothWays', [Number(trail.goesBothWays)])
      })
    }
    this.lastGlow = { key, texture: trail ? spare : result }
    return this.lastGlow.texture
  }

  /** The visible part of the photo in its final size. It stays the same while settings change. */
  private prepareView(use: Use, view: View): WebGLTexture {
    if (!this.photo) throw new Error('No photo')
    const { size } = view
    const key = JSON.stringify(view)
    const last = this.views.get(use)
    if (last?.key === key) return last.texture
    const { gl } = this
    gl.deleteTexture(last?.texture ?? null)

    const { crop, texture: photo } = this.photo
    const texture = this.createTexture(gl.RGBA16F, size)
    this.run('view', texture, size, (set) => {
      set.texture('photo', photo)
      set.place((x, y) => this.placeOf(view, x, y))
      set.integers('bounds', boundsOf(crop))
    })
    this.views.set(use, { texture, key })
    return texture
  }

  /** Where a place in a view is in the sensor data. */
  private placeOf({ region, size }: View, x: number, y: number): Place {
    if (!this.photo) throw new Error('No photo')
    const { crop, orientation } = this.photo
    const stored = toStored(orientation, crop, {
      x: region.x + (x * region.width) / size.width,
      y: region.y + (y * region.height) / size.height
    })
    return { x: stored.x + crop.x, y: stored.y + crop.y }
  }

  /** A small image is enough, because the brightness around a pixel changes slowly. */
  private createGuide(photo: WebGLTexture, crop: Crop, toLuma: Vector): WebGLTexture {
    const { gl } = this
    const { small, size } = this.createSmall(photo, crop, GUIDE_SIZE)
    // These need the full precision, because small differences between large numbers matter.
    const spare = [this.createTexture(gl.RG32F, size), this.createTexture(gl.RG32F, size)] as const
    const guide = this.createSmooth(size, gl.RG16F)

    const radius = Math.max(1, Math.round(Math.max(size.width, size.height) * GUIDE_RADIUS))
    const blur = (source: WebGLTexture, target: WebGLTexture, direction: [number, number]) =>
      this.run('blur', target, size, (set) => {
        set.texture('source', source)
        set.numbers('direction', direction)
        set.numbers('radius', [radius])
      })
    this.run('brightness', spare[0], size, (set) => {
      set.texture('photo', small)
      set.numbers('toLuma', toLuma)
    })
    blur(spare[0], spare[1], [1, 0])
    blur(spare[1], spare[0], [0, 1])
    this.run('guide', spare[1], size, (set) => set.texture('source', spare[0]))
    blur(spare[1], spare[0], [1, 0])
    blur(spare[0], guide, [0, 1])
    for (const texture of [small, ...spare]) gl.deleteTexture(texture)
    return guide
  }

  /** The whole photo, as it is stored, with its longer side at most as long as this. */
  private createSmall(
    photo: WebGLTexture,
    crop: Crop,
    longerSide: number
  ): { small: WebGLTexture; size: PixelSize } {
    const size = smallSize(crop, longerSide)
    const small = this.createTexture(this.gl.RGBA16F, size)
    this.run('view', small, size, (set) => {
      set.texture('photo', photo)
      set.place((x, y) => ({
        x: crop.x + (x * crop.width) / size.width,
        y: crop.y + (y * crop.height) / size.height
      }))
      set.integers('bounds', boundsOf(crop))
    })
    return { small, size }
  }

  /** A texture that is read between its pixels too. */
  private createSmooth(size: PixelSize, format: GLenum = this.gl.RGBA16F): WebGLTexture {
    const { gl } = this
    const texture = this.createTexture(format, size)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  }

  private createTexture(format: GLenum, { width, height }: PixelSize): WebGLTexture {
    const { gl } = this
    const texture = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    return texture
  }

  /** Runs a program for all pixels of a texture, or of the canvas. */
  private run(
    name: keyof Renderer['programs'],
    target: WebGLTexture | null,
    { width, height }: PixelSize,
    setUp: (program: Program) => void,
    /** Reads the result while it is still selected. */
    read?: () => void
  ): void {
    const { gl } = this
    const program = this.programs[name]
    const framebuffer = target && gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    if (target) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0)
    }
    gl.viewport(0, 0, width, height)
    program.use()
    setUp(program)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    read?.()
    gl.deleteFramebuffer(framebuffer)
  }
}

class Program {
  private readonly program: WebGLProgram
  private textures = 0

  constructor(
    private readonly gl: WebGL2RenderingContext,
    fragment: string
  ) {
    const program = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragment]
    ] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw new Error('No shader')
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(program)?.map((shader) => gl.getShaderInfoLog(shader))
      throw new Error(`${gl.getProgramInfoLog(program)} ${logs?.join(' ')}`)
    }
    this.program = program
  }

  use(): void {
    this.gl.useProgram(this.program)
    this.textures = 0
  }

  texture(name: string, texture: WebGLTexture): void {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + this.textures)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform1i(this.locate(name), this.textures++)
  }

  numbers(name: string, values: readonly number[]): void {
    const { gl } = this
    const place = this.locate(name)
    if (values.length === 1) gl.uniform1fv(place, values)
    else if (values.length === 2) gl.uniform2fv(place, values)
    else if (values.length === 3) gl.uniform3fv(place, values)
    else gl.uniform4fv(place, values)
  }

  integers(name: string, values: readonly number[]): void {
    this.gl.uniform4iv(this.locate(name), values)
  }

  /** Sets where the pixels of the result are in another image. The steps are the same everywhere. */
  place(find: (x: number, y: number) => Place): void {
    const [origin, right, down] = [find(0, 0), find(1, 0), find(0, 1)]
    this.numbers('origin', [origin.x, origin.y])
    this.numbers('right', [right.x - origin.x, right.y - origin.y])
    this.numbers('down', [down.x - origin.x, down.y - origin.y])
  }

  matrix(name: string, matrix: Matrix): void {
    // Matrices here are lists of rows, and WebGL 2 can turn them into columns.
    this.gl.uniformMatrix3fv(this.locate(name), true, matrix.flat())
  }

  private locate(name: string): WebGLUniformLocation | null {
    return this.gl.getUniformLocation(this.program, name)
  }
}

const boundsOf = (crop: Crop): number[] => [
  crop.x,
  crop.y,
  crop.x + crop.width - 1,
  crop.y + crop.height - 1
]

function smallSize({ width, height }: PixelSize, longerSide: number): PixelSize {
  const scale = Math.min(1, longerSide / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  }
}

/** The size of the upright photo. */
export const uprightSize = ({ width, height }: PixelSize, orientation: Orientation): PixelSize =>
  swapsSides(orientation) ? { width: height, height: width } : { width, height }
