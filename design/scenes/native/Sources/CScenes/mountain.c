#include "geometry.h"

/* Peaks: x, z, height, how wide it spreads. */
static const double PEAKS[6][4] = {{0.2, -0.36, 2.0, 1.05},   {-0.3, -0.5, 1.36, 0.8},
                                   {-0.86, -0.7, 1.16, 0.8},  {0.86, -0.66, 1.3, 0.78},
                                   {1.34, -0.4, 0.72, 0.6},   {-1.34, -0.3, 0.66, 0.6}};
static const double CABIN_X = -0.4, CABIN_Z = 0.72, CABIN_W = 0.12, CABIN_D = 0.085, CABIN_H = 0.095;

/* Noise with sharp crests, as water and ice cut them. */
static double crests(double x, double y) {
  double sum = 0, size = 0.55, above = 1;
  for (int i = 0; i < 5; i++) {
    double crest = square(1 - fabs(2 * noise(x, y, 2) * 1.32 - 1));
    sum += size * crest * above;
    above = clamp(crest * 1.6, 0, 1);
    x = x * 2.1 + 11.3;
    y = y * 2.1 + 5.9;
    size *= 0.5;
  }
  return sum;
}

static double terrain(double x, double z) {
  /* Bend the sampling point, so ridges wander instead of running straight down. */
  double bx = x + 0.22 * (noise(x * 2.2 + 3, z * 2.2, 3) - 0.45);
  double bz = z + 0.22 * (noise(x * 2.2, z * 2.2 + 8, 3) - 0.45);
  double top = 0;
  for (int i = 0; i < 6; i++) {
    const double *p = PEAKS[i];
    double dx = bx - p[0], dz = bz - p[1];
    double away = hypot(dx, dz) / p[3];
    /* Four ridges lead up to each peak, with hollows between them. */
    double ridge = fabs(cos(atan2(dz, dx) * 2 + p[0] * 5));
    double fall = clamp(1 - away * lerp(1.12, 0.82, ridge), 0, 1);
    top = fmax(top, p[2] * pow(fall, 1.55));
  }
  double cut = (crests(x * 1.7 + 20, z * 1.7 + 3) - 0.42) * 0.62 * clamp(top * 1.1, 0, 1) *
               clamp(2.4 - top, 0, 1);
  double flat = step(0.36, 0.1, hypot(x - CABIN_X, z - CABIN_Z));
  return GROUND + lerp(fmax(0, top + cut) + 0.05 * noise(x * 3, z * 3, 3), 0.05, flat);
}

enum { TREES = 190 };
static _Thread_local Land sampled;
static _Thread_local double trees[TREES][4];
static _Thread_local int tree_count;
static double height(double x, double z) { return land_at(sampled, x, z); }

static bool land(Grain *g, int at) {
  double x = between(-1.55, 1.55);
  double z = between(-1.25, 1.2);
  double y = height(x, z);
  double sx = (height(x + LAND_CELL, z) - y) / LAND_CELL;
  double sz = (height(x, z + LAND_CELL) - y) / LAND_CELL;
  /* Steep faces cover more surface than their footprint, so they take more grains. */
  double n = sqrt(1 + sx * sx + sz * sz);
  /* The far slopes are never seen. */
  if (rnd() * 8 > n || sz > 1.6) return false;
  double keep = step(1.55, 1.05, fabs(x)) * step(1.2, 0.6, z);
  if (rnd() > keep) return false;
  double light = clamp((sx * 0.72 + 0.3 - sz * 0.3) / n, -0.5, 1);
  double lift = y - GROUND;
  double snowline = 0.56 + 0.5 * (noise(x * 5, z * 5 + 5, 4) - 0.5);
  double snow = step(snowline - 0.05, snowline + 0.05, lift) * step(4.6, 2.6, hypot(sx, sz));
  double rock = 0.2 + 0.3 * light + 0.2 * (noise(x * 15, y * 30, 3) - 0.45);
  double meadow = 0.4 + 0.12 * noise(x * 22, z * 22, 2);
  double low = lerp(meadow, rock, step(0.05, 0.3, lift));
  double tone = lerp(low, 0.78 + 0.34 * light, snow);
  /* The low sun catches the high faces that look at it. */
  double alpenglow = 0.34 * step(0.95, 1.9, lift) * step(0.3, 0.75, light) * snow;
  double lamp = 0.6 * exp(-hypot(x - CABIN_X, (z - CABIN_Z - 0.14) * 0.8) * 9);
  Pair l = loose(keep);
  return put(g, x, y, z, clamp(tone, 0.04, 1), fmax(alpenglow, lamp), l.x * 0.8, l.y);
}

/* Conifers in loose groups below the rocks. */
static void plant(void) {
  tree_count = 0;
  for (int i = 0; tree_count < TREES && i < 6000; i++) {
    double x = lerp(-1.4, 1.4, fmod(i * 0.61803, 1));
    double z = lerp(-0.15, 0.98, fmod(i * 0.75487, 1));
    double y = height(x, z);
    if (y > GROUND + 0.36 || noise(x * 2.8 + 9, z * 2.8, 3) < 0.42) continue;
    if (hypot(x - CABIN_X, z - CABIN_Z) < 0.22) continue;
    /* Leave the view to the cabin open. */
    if (z > CABIN_Z && fabs(x - CABIN_X) < 0.3) continue;
    if (fabs(x) > 1.05 && i % 3) continue;
    double *tree = trees[tree_count++];
    tree[0] = x;
    tree[1] = y;
    tree[2] = z;
    tree[3] = 0.1 + 0.13 * fmod(i * 0.317, 1);
  }
}
static bool conifer(Grain *g, int at) {
  const double *t = trees[(int)(rnd() * tree_count)];
  double h = t[3];
  double v = sqrt(rnd());
  /* Branches hang in tiers, wide at the bottom of each. */
  double tier = fmod((1 - v) * 6, 1);
  double a = rnd() * TAU;
  double r = h * 0.25 * v * (1.12 - 0.5 * tier) * (0.8 + 0.2 * sqrt(rnd()));
  return put(g, t[0] + cos(a) * r, t[1] + (1 - v) * h - 0.05 * r, t[2] + sin(a) * r,
             0.42 + 0.3 * fmax(0, cos(a - 0.6)) - 0.14 * tier, 0, 0.55, 0.6);
}

/* Log walls with two lit windows, a roof with snow and a chimney. */
static bool cabin(Grain *g, int at) {
  bool front = rnd() < 0.6;
  double u = between(-1, 1);
  double v = rnd();
  double x = front ? u * CABIN_W : CABIN_W;
  double z = front ? CABIN_D : u * CABIN_D;
  bool lit = front && fabs(fabs(u) - 0.45) < 0.2 && v > 0.3 && v < 0.76;
  double log = fabs(fmod(v * 6, 1) - 0.5) > 0.36 ? -0.1 : 0;
  return put(g, CABIN_X + x, GROUND + 0.05 + v * CABIN_H, CABIN_Z + z, (front ? 0.24 : 0.36) + log,
             lit ? 1 : 0.1, 0.5, 1);
}
static bool roof(Grain *g, int at) {
  double u = between(-1.2, 1.2);
  double v = rnd();
  double side = rnd() < 0.5 ? 1 : -1;
  return put(g, CABIN_X + u * CABIN_W, GROUND + 0.05 + CABIN_H + 0.08 * v,
             CABIN_Z + side * lerp(CABIN_D * 1.4, 0, v), 0.84 + 0.1 * rnd(), 0, 0.55, 1);
}
static bool chimney(Grain *g, int at) {
  double v = rnd();
  double a = rnd() * TAU;
  return put(g, CABIN_X + 0.055 + cos(a) * 0.014, GROUND + 0.05 + CABIN_H + 0.05 + v * 0.07,
             CABIN_Z + 0.02 + sin(a) * 0.014, v > 0.88 ? 0.9 : 0.2, 0, 0.5, 1);
}

/* Half behind the ridge. */
static bool sun(Grain *g, int at) {
  double a = rnd() * TAU;
  double d = sqrt(rnd()) * 0.4;
  double y = 0.62 + sin(a) * d;
  return put(g, -0.62 + cos(a) * d, y, -1.5, 0.6, lerp(0.5, 0.98, step(0.2, 1, y)), 0.75, 1);
}

int mountain_faces(Face *f) {
  sample_land(sampled, terrain);
  plant();
  int n = 0;
  f[n++] = (Face){13, land, 0};
  f[n++] = (Face){5, conifer, 0};
  f[n++] = (Face){0.6, cabin, 0};
  f[n++] = (Face){0.55, roof, 0};
  f[n++] = (Face){0.06, chimney, 0};
  f[n++] = (Face){1.6, sun, 0};
  return n;
}
