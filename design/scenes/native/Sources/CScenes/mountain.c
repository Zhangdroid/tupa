#include <stdlib.h>

#include "geometry.h"

/* Peaks: x, z, height, how wide it spreads. */
static const double PEAKS[5][4] = {{0.16, -0.42, 2.02, 1.12},
                                   {-0.62, -0.66, 1.42, 0.92},
                                   {0.92, -0.74, 1.24, 0.86},
                                   {-1.2, -0.3, 0.74, 0.66},
                                   {0.62, 0.16, 0.62, 0.62}};
static const double CABIN_X = -0.36, CABIN_Z = 0.7, CABIN_W = 0.13, CABIN_D = 0.09, CABIN_H = 0.105;

static double terrain(double x, double z) {
  /* Bend the sampling point, so ridges wander instead of running straight down. */
  double bx = x + 0.16 * (noise(x * 2.4 + 3, z * 2.4, 3) - 0.45);
  double bz = z + 0.16 * (noise(x * 2.4, z * 2.4 + 8, 3) - 0.45);
  double top = 0;
  for (int i = 0; i < 5; i++) {
    const double *p = PEAKS[i];
    double dx = bx - p[0], dz = bz - p[1];
    double away = hypot(dx, dz) / p[3];
    double ribs = 0.12 * fabs(sin(atan2(dz, dx) * 3.5 + p[0] * 9)) * clamp(away * 2.4, 0, 1) *
                  (1 - away);
    top = fmax(top, p[2] * (pow(clamp(1 - away, 0, 1), 1.22) - ribs));
  }
  double rough = (noise(x * 5.2 + 40, z * 5.2, 5) - 0.48) * 0.2 * clamp(top * 1.7 + 0.12, 0, 1);
  double flat = step(0.34, 0.08, hypot(x - CABIN_X, z - CABIN_Z));
  return GROUND + lerp(top + rough + 0.03 * noise(x * 3, z * 3, 3), 0.05, flat);
}

/* The terrain is slow to compute, so sample it once on a grid. */
#define CELL 0.0125
enum { COLUMNS = 270, ROWS = 220, TREES = 120 };
static _Thread_local float grid[COLUMNS * ROWS];
static _Thread_local double trees[TREES][4];
static _Thread_local int tree_count;

static double at_cell(int a, int b) { return grid[b * COLUMNS + a]; }
static double height(double x, double z) {
  double u = x / CELL + COLUMNS / 2, v = z / CELL + ROWS / 2;
  int i = (int)floor(u), j = (int)floor(v);
  return lerp(lerp(at_cell(i, j), at_cell(i + 1, j), u - i),
              lerp(at_cell(i, j + 1), at_cell(i + 1, j + 1), u - i), v - j);
}

static bool land(Grain *g, int at) {
  double x = between(-1.55, 1.55);
  double z = between(-1.25, 1.2);
  double y = height(x, z);
  double sx = (height(x + CELL, z) - y) / CELL;
  double sz = (height(x, z + CELL) - y) / CELL;
  double n = sqrt(1 + sx * sx + sz * sz);
  /* Steep faces cover more surface than their footprint, so they take more grains. */
  if (rnd() * 4.2 > n) return false;
  double keep =
      step(1.55, 0.95, fabs(x)) * step(1.2, 0.5, z) * lerp(0.75, 1, step(-1, -0.7, y));
  if (rnd() > keep) return false;
  /* Light from the upper right, slightly in front. */
  double light = clamp((-sx * 0.6 + 0.42 - sz * 0.38) / n, -0.4, 1);
  double lift = y - GROUND;
  double snowline = 0.86 + 0.4 * (noise(x * 6, z * 6 + 5, 4) - 0.5);
  double snow = step(snowline - 0.07, snowline + 0.05, lift) * step(5.4, 3.4, hypot(sx, sz));
  double rock = 0.1 + 0.36 * fmax(0, light) + 0.22 * (noise(x * 17, y * 26, 3) - 0.45);
  double tone = lerp(rock, 0.66 + 0.5 * light, snow);
  /* The low sun catches the high faces that look at it. */
  double alpenglow = 0.36 * step(1.25, 2, lift) * step(0.25, 0.75, light) * snow;
  double lamp = 0.72 * exp(-hypot(x - CABIN_X, (z - CABIN_Z - 0.16) * 0.8) * 8);
  Pair l = loose(keep);
  return put(g, x, y, z, clamp(tone, 0.04, 1), fmax(alpenglow, lamp), l.x * 0.82, l.y);
}

/* Conifers in loose groups below the rocks. */
static void plant(void) {
  tree_count = 0;
  for (int i = 0; tree_count < TREES && i < 4000; i++) {
    double x = lerp(-1.35, 1.35, fmod(i * 0.61803, 1));
    double z = lerp(-0.1, 1.0, fmod(i * 0.75487, 1));
    double y = height(x, z);
    if (y > GROUND + 0.42 || noise(x * 3.2 + 9, z * 3.2, 3) < 0.44) continue;
    if (hypot(x - CABIN_X, z - CABIN_Z) < 0.24) continue;
    /* Leave the view to the cabin open. */
    if (z > CABIN_Z && fabs(x - CABIN_X) < 0.3) continue;
    if (fabs(x) > 1.05 && i % 3) continue;
    double *tree = trees[tree_count++];
    tree[0] = x;
    tree[1] = y;
    tree[2] = z;
    tree[3] = 0.12 + 0.11 * fmod(i * 0.317, 1);
  }
}
static bool conifer(Grain *g, int at) {
  const double *t = trees[(int)(rnd() * tree_count)];
  double x = t[0], y = t[1], z = t[2], h = t[3];
  double v = sqrt(rnd());
  double layer = fmod((1 - v) * 4, 1);
  double a = rnd() * TAU;
  double r = h * 0.3 * v * (0.72 + 0.4 * (1 - layer));
  double lamp = 0.5 * exp(-hypot(x - CABIN_X, z - CABIN_Z) * 5);
  return put(g, x + cos(a) * r, y + (1 - v) * h, z + sin(a) * r,
             0.05 + 0.2 * fmax(0, cos(a - 0.6)) + 0.08 * layer,
             lamp * fmax(0, cos(a - atan2(CABIN_Z - z, CABIN_X - x))), 0.62, 1);
}

static bool cabin(Grain *g, int at) {
  bool front = rnd() < 0.6;
  double u = between(-1, 1);
  double v = rnd();
  double x = front ? u * CABIN_W : CABIN_W;
  double z = front ? CABIN_D : u * CABIN_D;
  bool lit = front && fabs(fabs(u) - 0.45) < 0.22 && v > 0.3 && v < 0.78;
  return put(g, CABIN_X + x, GROUND + 0.055 + v * CABIN_H, CABIN_Z + z, front ? 0.12 : 0.26,
             lit ? 1 : 0.14, 0.55, 1);
}
static bool roof(Grain *g, int at) {
  double u = between(-1.2, 1.2);
  double v = rnd();
  double side = rnd() < 0.5 ? 1 : -1;
  return put(g, CABIN_X + u * CABIN_W, GROUND + 0.055 + CABIN_H + 0.075 * v,
             CABIN_Z + side * lerp(CABIN_D * 1.4, 0, v), 0.86 + 0.1 * rnd(), 0, 0.6, 1);
}

/* Half behind the ridge. */
static bool sun(Grain *g, int at) {
  double a = rnd() * TAU;
  double d = sqrt(rnd()) * 0.4;
  double y = 0.5 + sin(a) * d;
  double keep = step(0, 0.7, y);
  if (rnd() > keep) return false;
  return put(g, -0.66 + cos(a) * d, y, -1.5, 0.6, lerp(0.42, 0.98, step(0.1, 0.9, y)),
             lerp(1.3, 0.7, keep), keep > 0.6 ? 1 : 0);
}

int mountain_faces(Face *f) {
  for (int i = 0; i < COLUMNS * ROWS; i++)
    grid[i] = (float)terrain((i % COLUMNS - COLUMNS / 2) * CELL, (i / COLUMNS - ROWS / 2) * CELL);
  plant();
  int n = 0;
  f[n++] = (Face){15, land, 0};
  f[n++] = (Face){2.6, conifer, 0};
  f[n++] = (Face){0.55, cabin, 0};
  f[n++] = (Face){0.5, roof, 0};
  f[n++] = (Face){1.7, sun, 0};
  return n;
}
