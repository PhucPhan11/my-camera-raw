import { LOCAL, TONE_POWER, TONE_STEPS, VIBRANCE_LOSS } from '../../../shared/color/develop'
import { GLOW_BOOST_FROM, GLOW_LUMA, HAZE_AROUND, HAZE_CURVE } from '../../../shared/color/glow'
import { LUMA, MAX_LIGHT } from '../../../shared/color/light'
import type { Vector } from '../../../shared/color/matrix'

/** The programs for the graphics card. Each one calculates every pixel of its result. */

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
`

/** Writes a number so that GLSL does not take it for an integer. */
const float = (value: number): string => value.toFixed(4)
const vec3 = (vector: Vector): string =>
  `vec3(${vector.map((value) => value.toFixed(8)).join(', ')})`

/** One triangle that covers everything. */
export const VERTEX = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(corner, 0.0, 1.0);
}`

/** Mirrors at the edges in steps of two, so that a pixel outside has the color it should have. */
const MIRROR = `
ivec2 mirror(ivec2 p, ivec2 size) {
  p = abs(p);
  return p - max(ivec2(0), 2 * (p - size + 1));
}
`

/**
 * First half of finding the missing colors: green. It uses the direction in which the photo
 * changes less, so that edges stay sharp (Hamilton and Adams, 1997). Red and blue help, because
 * details are nearly the same in all colors.
 */
export const GREEN = `${HEAD}
uniform usampler2D values;
uniform ivec4 pattern;
uniform vec4 black;
uniform float white;
uniform vec3 gain;
out vec2 result;
${MIRROR}
ivec2 size;

float at(ivec2 p) {
  p = mirror(p, size);
  int place = (p.y & 1) * 2 + (p.x & 1);
  float value = float(texelFetch(values, p, 0).r);
  return (value - black[place]) / (white - black[place]) * gain[pattern[place]];
}

float change(ivec2 p, ivec2 d) {
  return abs(at(p - d) - at(p + d)) + abs(2.0 * at(p) - at(p - 2 * d) - at(p + 2 * d));
}

float estimate(ivec2 p, ivec2 d, float value) {
  float a = at(p - d);
  float b = at(p + d);
  float detail = (2.0 * value - at(p - 2 * d) - at(p + 2 * d)) * 0.25;
  // Next to a hard edge, the detail of another color can be far too strong.
  float limit = abs(a - b) * 0.5 + 0.25 * min(a, b) + 0.002;
  return (a + b) * 0.5 + clamp(detail, -limit, limit);
}

void main() {
  size = textureSize(values, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  float value = at(p);
  if (pattern[(p.y & 1) * 2 + (p.x & 1)] == 1) {
    result = vec2(value, value);
    return;
  }
  ivec2 across = ivec2(1, 0);
  ivec2 down = ivec2(0, 1);
  float h = 2.0 * change(p, across) + change(p - down, across) + change(p + down, across);
  float v = 2.0 * change(p, down) + change(p - across, down) + change(p + across, down);
  h = h * h + 1e-6;
  v = v * v + 1e-6;
  float green = (estimate(p, across, value) * v + estimate(p, down, value) * h) / (h + v);
  result = vec2(value, green);
}`

/**
 * Second half: red and blue. Their difference to green changes slowly, so the difference of the
 * neighbors is used. Then parts where the sensor could not measure all of the light are repaired.
 */
export const COLORS = `${HEAD}
uniform sampler2D green;
uniform ivec4 pattern;
uniform vec3 gain;
out vec4 result;
${MIRROR}
ivec2 size;

vec2 at(ivec2 p) { return texelFetch(green, mirror(p, size), 0).rg; }

float difference(ivec2 p) {
  vec2 v = at(p);
  return v.r - v.g;
}

/** Without this, bright white areas are pink, because green reaches its limit first. */
vec3 repair(vec3 c) {
  vec3 lost = smoothstep(0.9, 0.99, c / gain);
  vec3 guess = max(c, (c.gbr + c.brg) * 0.5);
  vec3 repaired = mix(c, guess, lost);
  float most = max(lost.r, max(lost.g, lost.b));
  float least = min(lost.r, min(lost.g, lost.b));
  float second = lost.r + lost.g + lost.b - most - least;
  float high = max(repaired.r, max(repaired.g, repaired.b));
  float low = min(repaired.r, min(repaired.g, repaired.b));
  // A strongly colored light stays colored.
  float isPale = smoothstep(0.3, 0.6, low / max(high, 1e-6));
  return mix(repaired, vec3(high), max(least, second * isPale));
}

void main() {
  size = textureSize(green, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 here = at(p);
  int color = pattern[(p.y & 1) * 2 + (p.x & 1)];
  vec3 c = vec3(here.g);
  if (color == 1) {
    float row = (difference(p - ivec2(1, 0)) + difference(p + ivec2(1, 0))) * 0.5;
    float column = (difference(p - ivec2(0, 1)) + difference(p + ivec2(0, 1))) * 0.5;
    int rowColor = pattern[(p.y & 1) * 2 + ((p.x + 1) & 1)];
    c[rowColor] += row;
    c[2 - rowColor] += column;
  } else {
    c[color] = here.r;
    c[2 - color] += (difference(p + ivec2(-1, -1)) + difference(p + ivec2(1, -1)) +
      difference(p + ivec2(-1, 1)) + difference(p + ivec2(1, 1))) * 0.25;
  }
  result = vec4(repair(c), 1.0);
}`

/** Takes a part of the photo, turned upright, and averages it to the size that is shown. */
export const VIEW = `${HEAD}
uniform sampler2D photo;
/** Where the first pixel of the result starts in the photo, and the way to the next ones. */
uniform vec2 origin;
uniform vec2 right;
uniform vec2 down;
/** The first and last pixel that belong to the photo. */
uniform ivec4 bounds;
out vec4 result;

void main() {
  vec2 center = origin + gl_FragCoord.x * right + gl_FragCoord.y * down;
  vec2 reach = max(abs(right) + abs(down), vec2(1.0)) * 0.5;
  vec2 from = center - reach;
  vec2 to = center + reach;
  vec4 sum = vec4(0.0);
  for (int y = int(floor(from.y + 1e-3)); float(y) < to.y - 1e-3; y++) {
    float height = min(to.y, float(y + 1)) - max(from.y, float(y));
    for (int x = int(floor(from.x + 1e-3)); float(x) < to.x - 1e-3; x++) {
      float width = min(to.x, float(x + 1)) - max(from.x, float(x));
      ivec2 p = clamp(ivec2(x, y), bounds.xy, bounds.zw);
      sum += vec4(texelFetch(photo, p, 0).rgb, 1.0) * width * height;
    }
  }
  result = vec4(sum.rgb / sum.a, 1.0);
}`

/**
 * The next three programs find the brightness around each pixel, for Highlights and Shadows. A
 * plain blur would make bright seams along edges. This is a guided filter (He and others, 2010):
 * it blurs small details, and keeps edges with a difference of more than about half a stop.
 */
export const BRIGHTNESS = `${HEAD}
uniform sampler2D photo;
uniform vec3 toLuma;
out vec2 result;

void main() {
  vec3 c = texelFetch(photo, ivec2(gl_FragCoord.xy), 0).rgb;
  float stops = log2(max(dot(c, toLuma), 1e-6));
  result = vec2(stops, stops * stops);
}`

/** The average along one direction. Running it twice gives the average of a square. */
export const BLUR = `${HEAD}
uniform sampler2D source;
uniform vec2 direction;
uniform float radius;
out vec2 result;

void main() {
  ivec2 last = textureSize(source, 0) - 1;
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 way = ivec2(direction);
  int reach = int(radius);
  vec2 sum = vec2(0.0);
  for (int i = -reach; i <= reach; i++) {
    sum += texelFetch(source, clamp(p + i * way, ivec2(0), last), 0).rg;
  }
  result = sum / float(2 * reach + 1);
}`

/** For each place, how much of a pixel's own brightness to keep, and what to add to it. */
export const GUIDE = `${HEAD}
uniform sampler2D source;
out vec2 result;

void main() {
  vec2 mean = texelFetch(source, ivec2(gl_FragCoord.xy), 0).rg;
  float variance = max(0.0, mean.g - mean.r * mean.r);
  float keep = variance / (variance + 0.15);
  result = vec2(keep, mean.r * (1.0 - keep));
}`

/** The same as `lightOf` in `src/shared/color/develop.ts`. Change both together. */
const LIGHT = `
uniform sampler2D guide;
uniform mat3 toProPhoto;
uniform vec3 toLuma;
uniform float exposure;
uniform float highlights;
uniform float shadows;

const vec3 LUMA = ${vec3(LUMA)};

float localStops(float area) {
  float high = smoothstep(${float(LOCAL.highlights.from)}, ${float(LOCAL.highlights.to)}, area);
  float low = 1.0 - smoothstep(${float(LOCAL.shadows.from)}, ${float(LOCAL.shadows.to)}, area);
  return highlights * ${float(LOCAL.highlights.stops)} * high + shadows * ${float(LOCAL.shadows.stops)} * low;
}

/** \`place\` is where the pixel is in the photo, from 0 to 1. */
vec3 lightOf(vec3 camera, vec2 place) {
  vec2 around = texture(guide, place).rg;
  float area = around.r * log2(max(dot(camera, toLuma), 1e-6)) + around.g;
  float gain = exp2(exposure + localStops(area + exposure));
  return max(toProPhoto * camera * gain, 0.0);
}
`

/** The same as `glowSource` in `src/shared/color/glow.ts`. Change both together. */
const GLOW = `
/** The first and last tone that glows, as square roots of light. */
uniform vec2 glowTones;
uniform float glowGain;
uniform float glowLimit;
uniform float glowBoost;
/** 1 for a haze, and for light with a color of its own. */
uniform float isHaze;
uniform float isHalo;

const vec3 GLOW_LUMA = ${vec3(GLOW_LUMA)};

vec3 limitLight(vec3 light) {
  return light * min(glowGain, glowLimit / max(1e-6, max(light.r, max(light.g, light.b))));
}

float shareOf(float level) {
  return smoothstep(glowTones.x, glowTones.y, sqrt(level));
}

vec3 hazeLight(vec3 light) {
  vec3 x = sqrt(clamp(light, 0.0, 1.0));
  vec3 change = ${float(HAZE_CURVE[0])} + x * (${float(HAZE_CURVE[1])} + x * (${float(HAZE_CURVE[2])} + x * ${float(HAZE_CURVE[3])}));
  vec3 value = max(x + x * (1.0 - x) * change, 0.0);
  return value * value;
}

vec3 glowSource(vec3 light) {
  vec3 limited = limitLight(light);
  if (isHaze > 0.0) return hazeLight(limited);
  float level = dot(limited, GLOW_LUMA);
  float weight = shareOf(level) * (1.0 + glowBoost * smoothstep(${float(GLOW_BOOST_FROM)}, 1.0, level));
  return (isHalo > 0.0 ? vec3(level) : limited) * weight;
}
`

/** The light of the whole photo that glows, in a small size. */
export const GLOW_SOURCE = `${HEAD}
uniform sampler2D photo;
out vec4 result;
${LIGHT}${GLOW}
void main() {
  vec2 place = gl_FragCoord.xy / vec2(textureSize(photo, 0));
  vec3 camera = texelFetch(photo, ivec2(gl_FragCoord.xy), 0).rgb;
  result = vec4(glowSource(lightOf(camera, place)), 1.0);
}`

/**
 * The average along one direction, for colors. The radius can have a fraction, so that the glow
 * grows evenly and not in steps.
 */
export const GLOW_BLUR = `${HEAD}
uniform sampler2D source;
uniform vec2 direction;
uniform float radius;
out vec4 result;

void main() {
  ivec2 last = textureSize(source, 0) - 1;
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 way = ivec2(direction);
  int reach = int(radius);
  vec3 sum = vec3(0.0);
  for (int i = -reach; i <= reach; i++) {
    sum += texelFetch(source, clamp(p + i * way, ivec2(0), last), 0).rgb;
  }
  vec3 ends = texelFetch(source, clamp(p - (reach + 1) * way, ivec2(0), last), 0).rgb +
    texelFetch(source, clamp(p + (reach + 1) * way, ivec2(0), last), 0).rgb;
  result = vec4((sum + ends * fract(radius)) / (2.0 * radius + 1.0), 1.0);
}`

/** Draws light out in a direction, or in two opposite ones. No light comes from outside. */
export const GLOW_TRAIL = `${HEAD}
uniform sampler2D source;
/** One pixel along the trail. */
uniform vec2 way;
/** In pixels. */
uniform float trailLength;
uniform float goesBothWays;
out vec4 result;

vec3 at(vec2 p) {
  vec2 size = vec2(textureSize(source, 0));
  bool isInside = all(greaterThanEqual(p, vec2(0.0))) && all(lessThan(p, size));
  return isInside ? textureLod(source, p / size, 0.0).rgb : vec3(0.0);
}

void main() {
  vec2 p = gl_FragCoord.xy;
  vec3 sum = at(p);
  float total = 1.0;
  for (int i = 1; float(i) < trailLength; i++) {
    float left = 1.0 - float(i) / trailLength;
    float weight = left * left;
    sum += at(p - float(i) * way) * weight;
    total += weight;
    if (goesBothWays > 0.0) {
      sum += at(p + float(i) * way) * weight;
      total += weight;
    }
  }
  result = vec4(sum / total, 1.0);
}`

/** The same steps as `developPixel` in `src/shared/color/develop.ts`. Change both together. */
export const DEVELOP = `${HEAD}
uniform sampler2D view;
uniform sampler2D tone;
/** The blurred light of the places that glow. */
uniform sampler2D glow;
/** What it is multiplied with. Black if there is no glow. */
uniform vec3 glowColor;
uniform float glowLoss;
/** Where a pixel of the view is in the photo, from 0 to 1. */
uniform vec2 origin;
uniform vec2 right;
uniform vec2 down;
uniform mat3 toScreen;
uniform float vibrance;
uniform float saturation;
/** 1 to mark places without details: first the dark ones, then the bright ones. */
uniform vec2 warnings;
out vec4 result;
${LIGHT}${GLOW}
/** The same as \`applyGlow\` in \`src/shared/color/glow.ts\`. */
vec3 applyGlow(vec3 light, vec2 place) {
  if (glowColor == vec3(0.0)) return light;
  vec3 around = texture(glow, place).rgb;
  vec3 color = glowColor / glowGain;
  if (isHaze == 0.0) return light + around * color;
  vec3 limited = limitLight(light);
  vec3 haze = mix(glowSource(light), around, ${float(HAZE_AROUND)});
  return light + glowLoss * shareOf(dot(limited, GLOW_LUMA)) * (haze * color - limited / glowGain);
}

float lookUp(float light, int curve) {
  float at = pow(clamp(light / ${float(MAX_LIGHT)}, 0.0, 1.0), 1.0 / ${float(TONE_POWER)}) * ${float(TONE_STEPS - 1)};
  int index = min(${TONE_STEPS - 2}, int(at));
  float from = texelFetch(tone, ivec2(index, curve), 0).r;
  float to = texelFetch(tone, ivec2(index + 1, curve), 0).r;
  return pow(mix(from, to, at - float(index)), ${float(TONE_POWER)});
}

vec3 applyTone(vec3 c) {
  float high = max(c.r, max(c.g, c.b));
  float low = min(c.r, min(c.g, c.b));
  float newHigh = lookUp(high, 0);
  float newLow = lookUp(low, 0);
  return newLow + (c - low) * (high > low ? (newHigh - newLow) / (high - low) : 0.0);
}

vec3 applySaturation(vec3 c) {
  float high = max(c.r, max(c.g, c.b));
  float current = high > 0.0 ? 1.0 - min(c.r, min(c.g, c.b)) / high : 0.0;
  float red = high > 0.0 && vibrance > 0.0 ? max(0.0, c.r - max(c.g, c.b)) / high : 0.0;
  float reach = 1.0 - ${float(VIBRANCE_LOSS.strong)} * current - ${float(VIBRANCE_LOSS.red)} * red;
  float factor = (1.0 + saturation) * (1.0 + vibrance * reach);
  return max(mix(vec3(dot(c, LUMA)), c, factor), 0.0);
}

vec3 encode(vec3 light) {
  vec3 c = clamp(light, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  // The first row of the view is at the top, and the first row of the screen at the bottom.
  ivec2 p = ivec2(gl_FragCoord.x, float(textureSize(view, 0).y) - gl_FragCoord.y);
  vec2 place = origin + (float(p.x) + 0.5) * right + (float(p.y) + 0.5) * down;
  vec3 light = lightOf(texelFetch(view, p, 0).rgb, place);
  vec3 c = applyTone(applyGlow(light, place));
  c = vec3(lookUp(c.r, 1), lookUp(c.g, 2), lookUp(c.b, 3));
  vec3 color = encode(toScreen * applySaturation(c));

  // The same limits as a histogram of the stored bytes has.
  bool isDark = any(lessThan(color, vec3(0.5 / 255.0)));
  bool isBright = any(greaterThanEqual(color, vec3(254.5 / 255.0)));
  if (isDark && warnings.x > 0.0) color = vec3(0.1, 0.35, 1.0);
  if (isBright && warnings.y > 0.0) color = vec3(1.0, 0.15, 0.1);
  result = vec4(color, 1.0);
}`
