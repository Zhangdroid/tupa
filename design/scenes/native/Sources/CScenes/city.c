#include "geometry.h"

typedef struct {
  double x, z, w, d, h;
  /* Vertical bays for each unit of width, and floors for each unit of height. */
  double bays, floors;
  double lit, tone;
  bool setback;
  int id;
} Building;

static const double STREET = GROUND + 0.02;
static _Thread_local Building buildings[40];
static _Thread_local double sums[40];
static _Thread_local int building_count;

static double scramble(double n) { return fract(sin(n * 91.17 + 4.3) * 43758.5453); }

/* A grid of blocks with an avenue down the middle. The tall ones stand toward the back. */
static void build(void) {
  static const double columns[8] = {-1.26, -0.93, -0.61, -0.29, 0.29, 0.6, 0.92, 1.25};
  static const double rows[5] = {-0.95, -0.55, -0.15, 0.25, 0.62};
  double sum = 0;
  building_count = 0;
  for (int row = 0; row < 5; row++)
    for (int column = 0; column < 8; column++) {
      int id = row * 10 + column;
      double x = columns[column], z = rows[row];
      double a = scramble(id), b = scramble(id + 50), c = scramble(id + 90);
      double middle = 1 - fabs(x) / 1.5;
      double h = lerp(1.75, 0.26, pow(row / 4.0, 0.75)) * (0.3 + 0.5 * a + 0.36 * middle);
      if (row == 4 && fabs(x) < 0.5) continue;
      Building made = {.x = x + (b - 0.5) * 0.05,
                       .z = z + (c - 0.5) * 0.06,
                       .w = 0.1 + 0.035 * b,
                       .d = 0.1 + 0.05 * c,
                       .h = h,
                       .bays = 26 + 14 * c,
                       .floors = 17 + 8 * b,
                       .lit = 0.22 + 0.4 * a,
                       .tone = 0.8 + 0.4 * c,
                       .setback = h > 1 && b > 0.35,
                       .id = id};
      sum += (made.w + made.d) * (h + 0.1);
      buildings[building_count] = made;
      sums[building_count++] = sum;
    }
}
static const Building *any_building(void) {
  double at = rnd() * sums[building_count - 1];
  int i = 0;
  while (i < building_count - 1 && sums[i] < at) i++;
  return &buildings[i];
}
static double fade(double x) { return step(1.5, 0.95, fabs(x)); }
static double width(const Building *b, double v) {
  return b->setback ? (v > 0.86 ? 0.5 : v > 0.66 ? 0.76 : 1) : 1;
}

static bool wall(Grain *g, int at) {
  const Building *b = any_building();
  double v = rnd();
  double u = between(-1, 1);
  double k = width(b, v);
  /* Front and right are seen most, left sometimes, the back never. */
  double side = rnd();
  bool front = side < 0.52, right = !front && side < 0.78;
  double px = front ? u * b->w * k : right ? b->w * k : -b->w * k;
  double pz = front ? b->d * k : u * b->d * k;
  double light = front ? 0.3 : right ? 0.62 : 0.13;
  double keep = fade(b->x) * lerp(1, 0.72, step(0.8, 1, v) * (1 - fade(b->x)));
  if (rnd() > keep) return false;
  double bay = (front ? u * b->w : u * b->d) * k * b->bays;
  double level = v * b->h * b->floors;
  bool inside = fract(bay) > 0.2 && fract(bay) < 0.84 && fract(level) > 0.26 && fract(level) < 0.78;
  int face = front ? 1 : right ? 2 : 3;
  double office = scramble(floor(bay) * 7.3 + floor(level) * 3.1 + b->id * 13 + face);
  bool on = inside && office < b->lit * (1.15 - 0.5 * v);
  double street = 0.5 * step(0.2, 0, v * b->h) * (fabs(b->x) < 0.45 ? 1 : 0.35);
  double tone = light * b->tone + 0.16 * v + (inside ? -0.12 : 0.03) + (v > 0.985 ? 0.25 : 0);
  Pair l = loose(keep);
  return put(g, b->x + px, STREET + v * b->h, b->z + pz, clamp(tone, 0.04, 1),
             on ? 0.55 + 0.45 * scramble(office * 99) : street, l.x * 0.62, l.y);
}

/* Roofs and the ledges of setbacks. */
static bool roof(Grain *g, int at) {
  static const double levels[3] = {0.66, 0.86, 1};
  const Building *b = any_building();
  if (rnd() > fade(b->x)) return false;
  double level = b->setback ? levels[(int)(rnd() * 3)] : 1;
  double k = width(b, level - 0.01);
  double x = b->x + between(-1, 1) * b->w * k;
  double z = b->z + between(-1, 1) * b->d * k;
  return put(g, x, STREET + level * b->h, z, 0.72, 0, 0.62, 1);
}

static bool mast(Grain *g, int at) {
  const Building *b = any_building();
  if (!b->setback || rnd() > fade(b->x)) return false;
  double v = rnd();
  return put(g, b->x, STREET + b->h + v * 0.26, b->z, 0.35, v > 0.95 ? 0.9 : 0, 0.5, 1);
}

/* The avenue: lamps, traffic and wet asphalt. */
static bool avenue(Grain *g, int at) {
  static const double lanes[4] = {-0.09, -0.035, 0.035, 0.09};
  static const double crossings[4] = {-0.75, -0.35, 0.05, 0.44};
  double x = between(-1.5, 1.5);
  double z = between(-1.15, 1.3);
  double keep = fade(x) * step(1.3, 0.55, z);
  if (rnd() > keep) return false;
  bool middle = fabs(x) < 0.17, lane = false, cross = false;
  for (int i = 0; i < 4; i++) {
    lane = lane || fabs(x - lanes[i]) < 0.007;
    cross = cross || fabs(z - crossings[i]) < 0.05;
  }
  bool cars = lane && fract(z * 9 + floor(x * 40) * 0.37) < 0.5;
  double glow = middle ? 0.36 + 0.3 * step(0.8, -1, z) : cross ? 0.3 : 0.08;
  Pair l = loose(keep);
  return put(g, x, GROUND, z, middle ? 0.2 : 0.12, cars ? 1 : glow * (0.7 + 0.5 * rnd()), l.x * 0.8,
             l.y);
}

/* Setting at the end of the avenue. */
static bool sun(Grain *g, int at) {
  double a = rnd() * TAU;
  double d = sqrt(rnd()) * 0.5;
  double y = -0.1 + sin(a) * d;
  double keep = step(-0.75, 0.1, y);
  if (rnd() > keep) return false;
  return put(g, cos(a) * d, y, -1.55, 0.6, lerp(0.42, 0.98, step(-0.5, 0.35, y)),
             lerp(1.4, 0.75, keep), rnd() < keep ? 1 : 0);
}

int city_faces(Face *f) {
  build();
  int n = 0;
  f[n++] = (Face){16, wall, 0};
  f[n++] = (Face){1.5, roof, 0};
  f[n++] = (Face){0.22, mast, 0};
  f[n++] = (Face){3.4, avenue, 0};
  f[n++] = (Face){2.4, sun, 0};
  return n;
}
