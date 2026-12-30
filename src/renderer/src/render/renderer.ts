import type { Develop } from '../../../shared/color/develop'
import { TONE_STEPS } from '../../../shared/color/develop'
import type { Matrix } from '../../../shared/color/matrix'
import { convert, PRO_PHOTO, SRGB } from '../../../shared/color/spaces'
import { swapsSides, toStored, type Orientation } from '../../../shared/photo/orientation'
import type { PixelSize } from '../../../shared/photo/read'
import type { Crop } from '../../../shared/photo/sensor'
import type { SensorData } from './sensor-data'
import { COLORS, DEVELOP, GREEN, VERTEX, VIEW } from './shaders'

/** The part of the upright photo to draw, in pixels of the photo, and the size to draw it in. */
export interface View {
  region: Crop
  size: PixelSize
}

/**
 * Turns sensor data into a picture on the graphics card. There is one for the whole app, which
 * holds one photo at a time, because a photo of 24 megapixels takes about 190 MB there.
 *
 * Changing a setting only repeats the last step, `draw`. See docs/decisions/rendering.md.
 */
export class Renderer {
  private readonly programs: Readonly<Record<'green' | 'colors' | 'view' | 'develop', Program>>
  private readonly toneTexture: WebGLTexture
  private photo?: { texture: WebGLTexture; crop: Crop; orientation: Orientation }
  private view?: { texture: WebGLTexture; key: string }
  private lastTone?: Float32Array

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
    this.programs = {
      green: new Program(gl, GREEN),
      colors: new Program(gl, COLORS),
      view: new Program(gl, VIEW),
      develop: new Program(gl, DEVELOP)
    }
    this.toneTexture = this.createTexture(gl.R32F, { width: TONE_STEPS, height: 1 })
  }

  private readonly gl: WebGL2RenderingContext

  get isLost(): boolean {
    return this.gl.isContextLost()
  }

  /** Finds the missing colors of all pixels. This takes a moment, and is done once per photo. */
  load(sensor: SensorData, orientation: Orientation): void {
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
    this.photo = { texture, crop: sensor.crop, orientation }
    if (gl.getError() !== gl.NO_ERROR) {
      this.unload()
      throw new Error('The graphics card could not load the photo')
    }
  }

  /** Gives the memory back. The canvas keeps the last picture. */
  unload(): void {
    this.gl.deleteTexture(this.photo?.texture ?? null)
    this.gl.deleteTexture(this.view?.texture ?? null)
    this.photo = undefined
    this.view = undefined
  }

  draw(view: View, develop: Develop): void {
    if (!this.photo) return
    const { gl, canvas } = this
    const { size } = view
    const texture = this.prepareView(view)
    if (this.lastTone !== develop.tone) {
      gl.bindTexture(gl.TEXTURE_2D, this.toneTexture)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TONE_STEPS, 1, gl.RED, gl.FLOAT, develop.tone)
      this.lastTone = develop.tone
    }
    if (canvas.width !== size.width) canvas.width = size.width
    if (canvas.height !== size.height) canvas.height = size.height
    // One pixel of the picture is one pixel of the screen.
    canvas.style.width = `${size.width / window.devicePixelRatio}px`
    canvas.style.height = `${size.height / window.devicePixelRatio}px`
    this.run('develop', null, size, (set) => {
      set.texture('view', texture)
      set.texture('tone', this.toneTexture)
      set.matrix('toProPhoto', develop.toProPhoto)
      set.matrix('toScreen', convert(PRO_PHOTO, SRGB))
    })
  }

  /** The visible part of the photo in its final size. It stays the same while settings change. */
  private prepareView({ region, size }: View): WebGLTexture {
    if (!this.photo) throw new Error('No photo')
    const key = JSON.stringify([region, size])
    if (this.view?.key === key) return this.view.texture
    const { gl } = this
    gl.deleteTexture(this.view?.texture ?? null)

    const { crop, orientation, texture: photo } = this.photo
    const place = (x: number, y: number) => {
      const at = {
        x: region.x + (x * region.width) / size.width,
        y: region.y + (y * region.height) / size.height
      }
      const stored = toStored(orientation, crop, at)
      return { x: stored.x + crop.x, y: stored.y + crop.y }
    }
    const origin = place(0, 0)
    const way = ({ x, y }: { x: number; y: number }) => [x - origin.x, y - origin.y] as const
    const texture = this.createTexture(gl.RGBA16F, size)
    this.run('view', texture, size, (set) => {
      set.texture('photo', photo)
      set.numbers('origin', [origin.x, origin.y])
      set.numbers('right', way(place(1, 0)))
      set.numbers('down', way(place(0, 1)))
      const last = [crop.x + crop.width - 1, crop.y + crop.height - 1] as const
      set.integers('bounds', [crop.x, crop.y, ...last])
    })
    this.view = { texture, key }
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
    setUp: (program: Program) => void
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
    gl.uniform1i(this.place(name), this.textures++)
  }

  numbers(name: string, values: readonly number[]): void {
    const { gl } = this
    const place = this.place(name)
    if (values.length === 1) gl.uniform1fv(place, values)
    else if (values.length === 2) gl.uniform2fv(place, values)
    else if (values.length === 3) gl.uniform3fv(place, values)
    else gl.uniform4fv(place, values)
  }

  integers(name: string, values: readonly number[]): void {
    this.gl.uniform4iv(this.place(name), values)
  }

  matrix(name: string, matrix: Matrix): void {
    // Matrices here are lists of rows, and WebGL 2 can turn them into columns.
    this.gl.uniformMatrix3fv(this.place(name), true, matrix.flat())
  }

  private place(name: string): WebGLUniformLocation | null {
    return this.gl.getUniformLocation(this.program, name)
  }
}

/** The size of the upright photo. */
export const uprightSize = ({ width, height }: PixelSize, orientation: Orientation): PixelSize =>
  swapsSides(orientation) ? { width: height, height: width } : { width, height }
