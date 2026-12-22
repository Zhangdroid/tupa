#include "geometry.h"

enum { TIERS = 5 };
static const double SIDE[4] = {0.68, 0.4, 0.14, 0.32};

static double tier_y(int i) { return GROUND + 0.1 + i * 0.335; }
static double tier_w(int i) { return 0.35 * (1 - 0.115 * i); }
/* Turn a point of the front to one of the four sides. */
static Pair turn(double x, double z, int side) {
  switch (side) {
    case 0: return (Pair){x, z};
    case 1: return (Pair){z, -x};
    case 2: return (Pair){-x, -z};
    default: return (Pair){-z, x};
  }
}
/* Two sides face the viewer, so they take most of the grains. */
static int any_side(void) {
  double at = rnd();
  return at < 0.45 ? 0 : at < 0.86 ? 3 : at < 0.94 ? 1 : 2;
}
static Pair roof_at(int i, double u, double v) {
  double eave = tier_w(i) + 0.25;
  double top = tier_w(i + 1) * (i == TIERS - 1 ? 0.12 : 0.92);
  return (Pair){lerp(eave, top, v), tier_y(i) + 0.2 + 0.15 * pow(v, 1.7) +
                                        0.085 * pow(fabs(u), 5) * (1 - v) * (1 - v)};
}

static bool wall(Grain *g, int i) {
  double w = tier_w(i), y0 = tier_y(i);
  int side = any_side();
  double u = between(-1, 1);
  double v = rnd();
  Pair p = turn(u * w, w, side);
  double bay = (u + 1) * 5 / 2;
  double cell = fabs(fmod(bay, 1) - 0.5);
  double bars = fabs(fmod(bay * 5, 1) - 0.5);
  bool door = i == 0 && in_arch(u * w, y0 + v * 0.22, 0.062, y0 + 0.075);
  bool open = cell < 0.36 && v > 0.2 && v < 0.78;
  bool bar = open && (bars > 0.4 || fabs(v - 0.5) < 0.025);
  double shade = 0.75 * step(0.55, 1, v);
  double y = y0 + v * 0.22;
  if (door) return put(g, p.x, y, p.y, 1, 1, 0.65, 1);
  if (open)
    return put(g, p.x, y, p.y, 0.3, (bar ? 0.4 : 0.92) - 0.3 * shade - 0.12 * fabs(cell), 0.65, 1);
  return put(g, p.x, y, p.y,
             0.1 + SIDE[side] * (0.62 - 0.3 * shade) + (cell > 0.455 ? 0.12 : 0) +
                 (fabs(v - 0.17) < 0.03 ? 0.18 : 0),
             0.06, 0.7, 1);
}

static bool railing(Grain *g, int i) {
  int side = any_side();
  double u = between(-1, 1);
  double v = rnd();
  double k = tier_w(i) + 0.03;
  bool rail = v > 0.84 || (v > 0.4 && v < 0.5);
  bool post = fabs(fmod(u * 13 + 50, 1) - 0.5) > 0.4;
  if (!rail && !post) return false;
  Pair p = turn(u * k, k, side);
  return put(g, p.x, tier_y(i) + v * 0.055, p.y, SIDE[side] * 1.05 + 0.08, 0, 0.65, 1);
}

/* Round ridges, with a row of end caps along the eave. */
static bool tiles(Grain *g, int i) {
  int side = any_side();
  double u = between(-1, 1);
  double v = 1 - sqrt(rnd());
  Pair roof = roof_at(i, u, v);
  Pair p = turn(u * roof.x, roof.x, side);
  double ridge = sin(fract(u * roof.x * 26 + 60) * PI);
  bool rows = fabs(fmod(v * 9, 1) - 0.5) > 0.42;
  bool hip = 1 - fabs(u) < 0.03;
  return put(g, p.x, roof.y + 0.006 * ridge, p.y,
             SIDE[side] * (0.5 + 0.42 * ridge + 0.22 * v) + (rows ? -0.06 : 0) +
                 (v < 0.045 ? (ridge > 0.5 ? 0.34 : 0.05) : 0) + (hip ? 0.22 : 0),
             0, v < 0.045 || hip ? 0.6 : 0.78, 1);
}

/* Under the eave, lit from inside. */
static bool rafters(Grain *g, int i) {
  double w = tier_w(i);
  int side = any_side();
  double u = between(-1, 1);
  double v = rnd();
  double k = lerp(w, w + 0.24, v);
  Pair p = turn(u * k, k, side);
  bool beam = fabs(fmod(u * k * 20 + 60, 1) - 0.5) > 0.27;
  return put(g, p.x, lerp(tier_y(i) + 0.182, roof_at(i, u, 0).y - 0.026, v) - (beam ? 0.01 : 0), p.y,
             0.08, (beam ? 0.7 : 0.42) * (1 - v * 0.72), 0.7, 1);
}

static bool spire(Grain *g, int at) {
  double v = rnd();
  double a = rnd() * TAU;
  bool ring = fabs(fmod(v * 9, 1) - 0.5) < 0.2 && v < 0.78;
  double rad = ring ? 0.042 * (1 - v * 0.55) : v > 0.95 ? 0.02 : 0.008;
  return put(g, cos(a) * rad, tier_y(TIERS - 1) + 0.33 + v * 0.42, sin(a) * rad,
             0.38 + 0.38 * cos(a), v > 0.94 ? 0.95 : 0, 0.55, 1);
}

static bool stairs(Grain *g, int n) {
  double w = 0.56 - n * 0.055;
  double y = GROUND + n * 0.034;
  int side = any_side();
  double v = rnd();
  double u = between(-1, 1);
  bool up = rnd() < 0.45;
  double k = up ? lerp(w, n == 2 ? 0.34 : w - 0.055, v) : w;
  Pair p = turn(u * k, k, side);
  double lit = 0.5 * step(0.5, 0.36, k);
  if (up) return put(g, p.x, y + 0.034, p.y, 0.62 + 0.1 * SIDE[side], n == 2 ? lit : 0, 0.75, 1.4);
  return put(g, p.x, y + v * 0.034, p.y, SIDE[side] * 0.8 + (v > 0.85 ? 0.2 : 0), 0, 0.7, 1.4);
}

static bool ground(Grain *g, int at) {
  double a = rnd() * TAU;
  double d = 0.45 + 0.95 * rnd();
  double keep = step(1.3, 0.55, d);
  if (rnd() > keep) return false;
  double x = cos(a) * d, z = sin(a) * d;
  bool path = fabs(x) < 0.085 + z * 0.07 && z > 0;
  Pair l = loose(keep);
  return put(g, x, GROUND, z, 0.4 + stone(x + 5, z + 5, 0.13, 0.13, 0.005) * 0.7,
             path ? 0.85 * step(1.25, 0.45, z) : 0.1 * step(0.9, 0.5, d), l.x * 0.8, l.y);
}

int tower_faces(Face *f) {
  int n = 0;
  for (int i = 0; i < TIERS; i++) {
    double w = tier_w(i);
    f[n++] = (Face){1.5 * w / 0.35, wall, i};
    f[n++] = (Face){0.6 * w / 0.35, railing, i};
    f[n++] = (Face){3.6 * (w + 0.12) / 0.47, tiles, i};
    f[n++] = (Face){1.3 * (w + 0.12) / 0.47, rafters, i};
  }
  f[n++] = (Face){0.4, spire, 0};
  for (int i = 0; i < 3; i++) f[n++] = (Face){0.5, stairs, i};
  f[n++] = (Face){2.6, ground, 0};
  return n;
}
