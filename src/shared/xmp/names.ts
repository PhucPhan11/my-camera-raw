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

export const GLOW = {
  style: 'mcr:GlowStyle',
  amount: 'mcr:GlowAmount',
  range: 'mcr:GlowRange',
  spread: 'mcr:GlowSpread',
  warmth: 'mcr:GlowWarmth',
  direction: 'mcr:GlowDirection',
  softness: 'mcr:GlowSoftness'
} as const
