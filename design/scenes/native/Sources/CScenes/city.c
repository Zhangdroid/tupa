#include "geometry.h"

typedef struct {
  double x, z, w, d, h;
  /* Windows for each unit of width, and floors for each unit of height. */
  double bays, floors;
  double lit, tone;
  /* 0 is a plain block, 1 steps back twice, 2 has ribs from the street to the roof. */
  int kind;
  int id;
} Building;

static const double STREET = GROUND + 0.012;
static const double LEDGES[3] = {0.68, 0.87, 1};
enum { BUILDINGS = 40 };
static _Thread_local Building buildings[BUILDINGS];
static _Thread_local double sums[BUILDINGS];

static double scramble(double n) { return fract(sin(n * 91.17 + 4.3) * 43758.5453); }

/* Blocks with an avenue down the middle. The skyline rises towards the avenue and the back. */
static void build(void) {
  static const double columns[8] = {-1.12, -0.87, -0.61, -0.33, 0.33, 0.61, 0.88, 1.13};
  static const double rows[5] = {-0.98, -0.6, -0.22, 0.14, 0.46};
  double sum = 0;
  for (int i = 0; i < BUILDINGS; i++) {
    int row = i / 8, column = i % 8, id = row * 10 + column;
    double a = scramble(id), b = scramble(id + 50), c = scramble(id + 90);
    double middle = 1 - (fabs(columns[column]) - 0.33) / 1.1;
    double h = lerp(0.24, 1.72, pow(1 - row / 4.0, 0.85)) * (0.34 + 0.36 * a + 0.42 * middle);
    buildings[i] = (Building){.x = columns[column] + (b - 0.5) * 0.04,
                              .z = rows[row] + (c - 0.5) * 0.05,
                              .w = 0.095 + 0.03 * b,
                              .d = 0.1 + 0.04 * c,
                              .h = h,
                              .bays = round(34 + 16 * c),
                              .floors = round(26 + 10 * b),
                              .lit = 0.16 + 0.34 * a,
                              .tone = 0.82 + 0.36 * c,
                              .kind = h > 0.95 && b > 0.3 ? 1 : c > 0.6 ? 2 : 0,
                              .id = id};
    sums[i] = sum += (buildings[i].w + buildings[i].d) * (h + 0.1);
  }
}
static const Building *any_building(void) {
  double at = rnd() * sums[BUILDINGS - 1];
  int i = 0;
  while (i < BUILDINGS - 1 && sums[i] < at) i++;
  return &buildings[i];
}
static double width(const Building *b, double v) {
  return b->kind == 1 ? (v > LEDGES[1] ? 0.5 : v > LEDGES[0] ? 0.76 : 1) : 1;
}

static bool wall(Grain *g, int at) {
  const Building *b = any_building();
  double v = rnd();
  double u = between(-1, 1);
  double k = width(b, v);
  /* The front is seen most, then the side that faces the avenue. The back never is. */
  bool front = rnd() < 0.6;
  double inner = b->x < 0 ? 1 : -1;
  double side = rnd() < 0.8 ? inner : -inner;
  double along = (front ? u * b->w : u * b->d) * k;
  double bay = along * b->bays;
  double level = v * b->h * b->floors;
  double fx = fract(bay), fy = fract(level);
  bool inside = fx > 0.22 && fx < 0.8 && fy > 0.28 && fy < 0.78 && v < 0.97 && v * b->h > 0.03;
  double office = scramble(floor(bay) * 7.3 + floor(level) * 3.1 + b->id * 13 + (front ? 1 : 2));
  bool on = inside && office < b->lit * (1 - 0.45 * v);
  double street = 0.42 * step(0.16, 0, v * b->h) * (front || side == inner ? 1 : 0.3);
  double rib = b->kind == 2 ? (fx < 0.16 ? 0.14 : 0) : fy < 0.14 ? 0.07 : 0;
  double tone = (front ? 0.42 : side > 0 ? 0.62 : 0.26) * b->tone + 0.12 * v +
                (inside ? -0.15 : 0.02 + rib) + (v > 0.985 ? 0.22 : 0);
  return put(g, b->x + (front ? along : side * b->w * k), STREET + v * b->h,
             b->z + (front ? b->d * k : along), clamp(tone, 0.04, 1),
             on ? 0.6 + 0.4 * scramble(office * 99) : street, 0.55, 1);
}

/* Roofs, the ledges of setbacks, and what stands on them. */
static bool roof(Grain *g, int at) {
  const Building *b = any_building();
  double level = b->kind == 1 ? LEDGES[(int)(rnd() * 3)] : 1;
  double k = width(b, level - 0.01);
  double u = between(-1, 1);
  double v = between(-1, 1);
  bool edge = fmax(fabs(u), fabs(v)) > 0.9;
  bool box = level == 1 && b->kind != 1 && fabs(u - 0.2) < 0.35 && fabs(v) < 0.4;
  return put(g, b->x + u * b->w * k, STREET + level * b->h + (box ? 0.03 : edge ? 0.008 : 0),
             b->z + v * b->d * k, edge ? 0.8 : box ? 0.72 : 0.56, 0, 0.55, 1);
}

static bool mast(Grain *g, int at) {
  const Building *b = any_building();
  if (b->kind != 1) return false;
  double v = rnd();
  double a = rnd() * TAU;
  double r = lerp(0.012, 0.003, v);
  return put(g, b->x + cos(a) * r, STREET + b->h + v * 0.24, b->z + sin(a) * r, 0.4,
             v > 0.94 ? 0.95 : 0, 0.5, 1);
}

/* Lamps along the avenue, traffic, and asphalt that holds their light. */
static bool streets(Grain *g, int at) {
  static const double lanes[4] = {-0.1, -0.045, 0.045, 0.1};
  double x = between(-1.45, 1.45);
  double z = between(-1.15, 1.25);
  double keep = step(1.42, 1, fabs(x)) * step(1.25, 0.6, z);
  if (rnd() > keep) return false;
  bool avenue = fabs(x) < 0.2, lane = false;
  for (int i = 0; i < 4; i++) lane = lane || fabs(x - lanes[i]) < 0.008;
  bool cars = lane && z < 0.95 && fract(z * 11 + floor(x * 40) * 0.37) < 0.42;
  bool middle = fabs(x) < 0.004 && fract(z * 14) < 0.5;
  double glow = avenue ? 0.14 + 0.5 * step(0.7, -1, z) : 0.1 * step(0.6, 0.2, z);
  Pair l = loose(keep);
  return put(g, x, GROUND, z, middle ? 0.8 : avenue ? 0.26 : 0.32, cars ? 0.95 : glow, l.x * 0.7,
             l.y);
}

/* Setting at the end of the avenue. */
static bool sun(Grain *g, int at) {
  double a = rnd() * TAU;
  double d = sqrt(rnd()) * 0.5;
  double y = -0.05 + sin(a) * d;
  return put(g, cos(a) * d, y, -1.55, 0.6, lerp(0.5, 0.98, step(-0.45, 0.4, y)), 0.75, 1);
}

int city_faces(Face *f) {
  build();
  int n = 0;
  f[n++] = (Face){17, wall, 0};
  f[n++] = (Face){1.8, roof, 0};
  f[n++] = (Face){0.08, mast, 0};
  f[n++] = (Face){2.4, streets, 0};
  f[n++] = (Face){1.8, sun, 0};
  return n;
}
