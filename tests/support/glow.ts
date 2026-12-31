import type { Develop } from '../../src/shared/color/develop'
import { developPixel, lightOf, prepareDevelop } from '../../src/shared/color/develop'
import {
  GLOW_PASSES,
  glowRadius,
  glowSource,
  trailWeight,
  type Trail
} from '../../src/shared/color/glow'
import type { Vector } from '../../src/shared/color/matrix'
import { lookOf } from '../../src/shared/color/look'
import type { Setting } from '../../src/shared/xmp/values'
import { AS_SHOT, PROFILE } from './chart'

/** A photo that is small enough for its glow to be calculated in full size. */
export interface Scene {
  width: number
  height: number
  light: (x: number, y: number) => Vector
}

/** What the calculation says for a photo with a glow, from 0 to 255, by place. */
export function expectedScene(scene: Scene, settings: readonly Setting[]) {
  const develop = prepareDevelop(lookOf(settings, AS_SHOT), PROFILE)
  const around = glowAround(scene, develop)
  return (x: number, y: number): number[] =>
    developPixel(scene.light(x, y), develop, undefined, around?.(x, y)).map((value) => value * 255)
}

type LightAt = (x: number, y: number) => Vector | undefined

function glowAround({ width, height, light }: Scene, develop: Develop): LightAt | undefined {
  const { glow } = develop
  if (!glow) return undefined
  let image = Array.from({ length: width * height }, (_, i) =>
    glowSource(lightOf(light(i % width, Math.floor(i / width)), develop), glow)
  )
  const radius = glowRadius(glow, Math.max(width, height))
  for (let pass = 0; pass < GLOW_PASSES; pass++) {
    image = blur(image, width, height, radius, 1, 0)
    image = blur(image, width, height, radius, 0, 1)
  }
  if (glow.trail) return drawOut(image, width, height, glow.trail)
  return (x, y) => image[y * width + x]
}

/** Draws the light out in a direction. Only for the places that are asked for, as it is slow. */
function drawOut(
  image: readonly Vector[],
  width: number,
  height: number,
  { x: across, y: down, length, goesBothWays }: Trail
): LightAt {
  const pixels = length * Math.max(width, height)
  const pixel = (x: number, y: number, color: 0 | 1 | 2) => {
    const [column, row] = [
      Math.min(width - 1, Math.max(0, x)),
      Math.min(height - 1, Math.max(0, y))
    ]
    return image[row * width + column]?.[color] ?? 0
  }
  /** The light between pixels, with the middle of the first pixel at 0.5. */
  const at = (x: number, y: number, color: 0 | 1 | 2) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0
    const [left, top] = [Math.floor(x - 0.5), Math.floor(y - 0.5)]
    const [right, bottom] = [x - 0.5 - left, y - 0.5 - top]
    return (
      (pixel(left, top, color) * (1 - right) + pixel(left + 1, top, color) * right) * (1 - bottom) +
      (pixel(left, top + 1, color) * (1 - right) + pixel(left + 1, top + 1, color) * right) * bottom
    )
  }
  return (column, row) => {
    const [x, y] = [column + 0.5, row + 0.5]
    const light = (color: 0 | 1 | 2) => {
      let [sum, total] = [at(x, y, color), 1]
      for (let i = 1; i < pixels; i++) {
        const weight = trailWeight(i / pixels)
        for (const side of goesBothWays ? [-1, 1] : [-1]) {
          sum += at(x + side * i * across, y + side * i * down, color) * weight
          total += weight
        }
      }
      return sum / total
    }
    return [light(0), light(1), light(2)]
  }
}

/** The average along one direction. The last pixel on each side counts partly. */
function blur(
  image: readonly Vector[],
  width: number,
  height: number,
  radius: number,
  across: number,
  down: number
): Vector[] {
  const reach = Math.floor(radius)
  const clamp = (value: number, size: number) => Math.min(size - 1, Math.max(0, value))
  return image.map((_, index) => {
    const [x, y] = [index % width, Math.floor(index / width)]
    const sum = [0, 0, 0]
    for (let i = -reach - 1; i <= reach + 1; i++) {
      const weight = Math.abs(i) > reach ? radius - reach : 1
      const from = image[clamp(y + i * down, height) * width + clamp(x + i * across, width)]
      for (const color of [0, 1, 2] as const)
        sum[color] = (sum[color] ?? 0) + (from?.[color] ?? 0) * weight
    }
    const [r = 0, g = 0, b = 0] = sum.map((value) => value / (2 * radius + 1))
    return [r, g, b]
  })
}
