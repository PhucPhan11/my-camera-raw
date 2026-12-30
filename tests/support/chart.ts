import { cameraProfile, type CameraProfile } from '../../src/shared/color/camera'
import { developPixel, prepareDevelop } from '../../src/shared/color/develop'
import { lookOf } from '../../src/shared/color/look'
import type { Vector } from '../../src/shared/color/matrix'
import type { Setting } from '../../src/shared/xmp/values'
import { TEST_CAMERA } from './photo-files'

export const COLORS: Vector[] = [
  [0.02, 0.02, 0.02],
  [0.18, 0.18, 0.18],
  [0.6, 0.6, 0.6],
  [0.3, 0.12, 0.08],
  [0.1, 0.25, 0.12],
  [0.08, 0.12, 0.35]
]

/** Six patches of 60 pixels beside each other. */
export const chart = {
  width: 360,
  height: 60,
  light: (x: number): Vector => COLORS[Math.floor(x / 60)] ?? [0, 0, 0]
}

const profile = cameraProfile(TEST_CAMERA)
if (!profile) throw new Error('No profile')
export const AS_SHOT = profile.asShot

/** What the calculation says, from 0 to 255. The graphics card should show the same. */
export function expected(color: Vector, settings: readonly Setting[] = []): number[] {
  const develop = prepareDevelop(lookOf(settings, AS_SHOT), profile as CameraProfile)
  return developPixel(color, develop).map((value) => value * 255)
}

export const numberSetting = (name: string, number: number): Setting => ({
  name,
  raw: String(number),
  value: { kind: 'number', number }
})

/** An XMP file with settings. `elements` is for those that are not attributes. */
export function sidecar(settings: Record<string, string>, elements = ''): string {
  const attributes = Object.entries(settings).map(([name, value]) => `crs:${name}="${value}"`)
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   ${attributes.join('\n   ')}>${elements}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>`
}
