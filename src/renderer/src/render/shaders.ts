import { TONE_POWER, TONE_STEPS } from '../../../shared/color/develop'

/** The programs for the graphics card. Each one calculates every pixel of its result. */

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
`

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

/** The same steps as `developPixel` in `src/shared/color/develop.ts`. Change both together. */
export const DEVELOP = `${HEAD}
uniform sampler2D view;
uniform sampler2D tone;
uniform mat3 toProPhoto;
uniform mat3 toScreen;
out vec4 result;

float lookUp(float light) {
  float at = pow(clamp(light, 0.0, 1.0), 1.0 / ${TONE_POWER.toFixed(1)}) * ${(TONE_STEPS - 1).toFixed(1)};
  int index = min(${TONE_STEPS - 2}, int(at));
  float from = texelFetch(tone, ivec2(index, 0), 0).r;
  float to = texelFetch(tone, ivec2(index + 1, 0), 0).r;
  return pow(mix(from, to, at - float(index)), ${TONE_POWER.toFixed(1)});
}

vec3 applyTone(vec3 c) {
  float high = max(c.r, max(c.g, c.b));
  float low = min(c.r, min(c.g, c.b));
  float newHigh = lookUp(high);
  float newLow = lookUp(low);
  return newLow + (c - low) * (high > low ? (newHigh - newLow) / (high - low) : 0.0);
}

vec3 encode(vec3 light) {
  vec3 c = clamp(light, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  ivec2 size = textureSize(view, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  // The first row of the view is at the top, and the first row of the screen at the bottom.
  vec3 c = texelFetch(view, ivec2(p.x, size.y - 1 - p.y), 0).rgb;
  c = applyTone(max(toProPhoto * c, 0.0));
  result = vec4(encode(toScreen * c), 1.0);
}`
