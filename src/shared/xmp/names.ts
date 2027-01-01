import type { GlowStyle } from '../color/glow'

/** XML namespaces. Files can use any prefix for them, so always compare these. */
export const NS = {
  crs: 'http://ns.adobe.com/camera-raw-settings/1.0/',
  dc: 'http://purl.org/dc/elements/1.1/',
  exif: 'http://ns.adobe.com/exif/1.0/',
  /**
   * Settings of this app itself, for what Adobe has not published names for. Other programs ignore
   * them. This address is in the files of users, so it must never change.
   */
  mcr: 'https://github.com/PhucPhan11/my-camera-raw/ns/1.0/',
  photoshop: 'http://ns.adobe.com/photoshop/1.0/',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  xml: 'http://www.w3.org/XML/1998/namespace',
  xmlns: 'http://www.w3.org/2000/xmlns/',
  xmp: 'http://ns.adobe.com/xap/1.0/'
} as const

/**
 * Inside the app, the names of our own settings start with this. Names in XML have no colon, so they
 * can never be mistaken for one of Adobe's.
 */
export const OWN_PREFIX = 'mcr:'

/**
 * The settings of the glow inside the app. Camera Raw 18.6 writes those without a prefix. It cannot
 * draw light out in a direction, so files need other names for that. See `glow-names.ts`.
 */
export const GLOW = {
  style: 'GlowStyle',
  amount: 'Glow',
  range: 'GlowRange',
  spread: 'GlowSpread',
  warmth: 'GlowWarmth',
  direction: 'mcr:GlowDirection',
  softness: 'mcr:GlowSoftness'
} as const

/** The styles by their value inside the app. Camera Raw has the same numbers. */
export const GLOW_STYLE_NAMES = {
  '0': 'Diffusion',
  '1': 'Bloom',
  '2': 'Halation',
  Motion: 'Motion',
  Streak: 'Streak'
} as const satisfies Record<string, GlowStyle>
