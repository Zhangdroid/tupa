#include "tupa_scenes.h"

#include <stdint.h>
#include <stdlib.h>

#include "geometry.h"

_Thread_local long long tupa_random = 7;

Pair arch_at(double s, double r, double spring, double base) {
  double h = spring - base;
  double half = PI * r;
  double d = s * (2 * h + half);
  if (d < h) return (Pair){-r, base + d};
  if (d > h + half) return (Pair){r, base + (2 * h + half - d)};
  double a = PI - (d - h) / r;
  return (Pair){r * cos(a), spring + r * sin(a)};
}
bool in_arch(double x, double y, double r, double spring) {
  return fabs(x) < r && y < spring + sqrt(fmax(0, r * r - x * x));
}

static double hash(double a, double b) { return fract(sin(a * 127.1 + b * 311.7) * 43758.5); }

double stone(double u, double v, double w, double h, double gap) {
  double row = floor(v / h);
  double shift = fmod(row, 2) * 0.5;
  double col = floor(u / w + shift);
  double fu = (u / w + shift - col) * w;
  double fv = v - row * h;
  double seam = fmin(fmin(fu, w - fu), fmin(fv, h - fv));
  return (hash(row, col) - 0.5) * 0.15 +
         (seam < gap ? -0.2 : seam < gap * 2.2 && fv > h / 2 ? 0.13 : 0);
}

Pair loose(double keep) {
  double big = rnd();
  double size = lerp(0.72, 1, keep) * (keep > 0.97 ? 1 : 0.7 + 0.5 * big * big);
  return (Pair){size, keep > 0.97 ? 1 : 0.92 * step(0.3, 0.97, keep)};
}

static double lattice(double x, double y) {
  double i = floor(x), j = floor(y);
  double u = step(0, 1, x - i), v = step(0, 1, y - j);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
double noise(double x, double y, int octaves) {
  double sum = 0, size = 0.5;
  for (int i = 0; i < octaves; i++) {
    sum += size * lattice(x, y);
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
    size /= 2;
  }
  return sum;
}

double ripple(double x, double z) {
  return noise(x * 3.4 + 7, z * 21 + 3 * noise(x * 1.7, z * 3, 2), 4) * 2 - 0.95;
}

void sample_land(Land land, double (*height)(double x, double z)) {
  for (int i = 0; i < LAND_COLUMNS * LAND_ROWS; i++)
    land[i] = (float)height((i % LAND_COLUMNS - 136) * LAND_CELL, (i / LAND_COLUMNS - 112) * LAND_CELL);
}
double land_at(const Land land, double x, double z) {
  double u = clamp(x / LAND_CELL + 136, 0, LAND_COLUMNS - 1.01);
  double v = clamp(z / LAND_CELL + 112, 0, LAND_ROWS - 1.01);
  int i = (int)u, j = (int)v;
  const float *a = land + j * LAND_COLUMNS + i, *b = a + LAND_COLUMNS;
  return lerp(lerp(a[0], a[1], u - i), lerp(b[0], b[1], u - i), v - j);
}

enum { PICKS = 4096, KEYS = 64 * 256 };

void tupa_scene_cloud(int scene, int count, float *position, float *look) {
  static int (*const scenes[TUPA_SCENE_COUNT])(Face *) = {
      arch_faces, tower_faces, bridge_faces, mountain_faces, coast_faces, city_faces};
  if (scene < 0 || scene >= TUPA_SCENE_COUNT || count <= 0) return;
  Face faces[48];
  tupa_random = 7 + scene * 991;
  int surfaces = scenes[scene](faces);
  double total = 0;
  for (int i = 0; i < surfaces; i++) total += faces[i].weight;
  uint8_t pick[PICKS];
  double below = 0;
  for (int i = 0, n = 0; i < PICKS; i++) {
    while (n < surfaces - 1 && (double)i / PICKS * total > below + faces[n].weight)
      below += faces[n++].weight;
    pick[i] = (uint8_t)n;
  }

  float *raw = malloc(sizeof(float) * 8 * (size_t)count);
  uint16_t *keys = malloc(sizeof(uint16_t) * (size_t)count);
  uint32_t *start = calloc(KEYS + 1, sizeof(uint32_t));
  if (raw && keys && start) {
    for (int i = 0; i < count; i++) {
      const Face *face = &faces[pick[(int)(rnd() * PICKS)]];
      Grain g;
      /* A surface that skips tries again, so its weight is its true share. */
      while (!face->place(&g, face->at)) {}
      for (int k = 0; k < 7; k++) raw[i * 8 + k] = (float)g.v[k];
      raw[i * 8 + 7] = (float)rnd();
      int row = (int)clamp(floor((g.v[1] + 1.35 + rnd() * 0.1) * 17), 0, 63);
      keys[i] = (uint16_t)(row * 256 + (int)clamp(floor((g.v[0] + 1.6) * 80), 0, 255));
    }
    /* Ordered by height, then from left to right, so a morph sends each grain to a similar place. */
    for (int i = 0; i < count; i++) start[keys[i] + 1]++;
    for (int i = 1; i <= KEYS; i++) start[i] += start[i - 1];
    for (int i = 0; i < count; i++) {
      size_t to = (size_t)start[keys[i]]++ * 4;
      const float *from = raw + (size_t)i * 8;
      for (int k = 0; k < 3; k++) position[to + k] = from[k];
      position[to + 3] = from[7];
      for (int k = 0; k < 4; k++) look[to + k] = from[3 + k];
    }
    light(count, position, look);
  }
  free(raw);
  free(keys);
  free(start);
}
