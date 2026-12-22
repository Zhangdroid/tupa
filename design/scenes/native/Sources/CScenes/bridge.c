#include "geometry.h"

static const double SPANS[5][2] = {{-0.98, 0.14}, {-0.53, 0.18}, {0, 0.23}, {0.53, 0.18}, {0.98, 0.14}};
static const double PEOPLE[3][2] = {{0.17, 0.115}, {0.29, 0.13}, {0.4, 0.09}};
static const double WATER = -0.62, SPRING = -0.33, HALF = 0.2;
static const double SUN_X = 0.12, SUN_Y = 0.52, SUN_R = 0.5;

static double curve(double x) { return 0.3 * sin(x * 1.5); }
static double top_at(double x) { return 0.02 + 0.3 * (1 - square(x / 1.35)); }

static double ends(double x) { return step(1.44, 1.1, fabs(x)); }
static bool open_at(double x, double y) {
  for (int i = 0; i < 5; i++)
    if (in_arch(x - SPANS[i][0], y, SPANS[i][1], SPRING)) return true;
  return false;
}

/* The tone of the wall. False where it is open. */
static bool wall(double x, double y, double *tone) {
  double top = top_at(x);
  if (y > top || open_at(x, y)) return false;
  double edge = 1, c0 = 0, r0 = 0;
  for (int i = 0; i < 5; i++) {
    double e = hypot(x - SPANS[i][0], fmax(0, y - SPRING)) - SPANS[i][1];
    if (e < edge) {
      edge = e;
      c0 = SPANS[i][0];
      r0 = SPANS[i][1];
    }
  }
  double t = 0.46 + 0.12 * step(-0.5, 0.3, y) - 0.12 * step(-0.42, WATER, y);
  if (edge < 0.05) {
    /* The stones around an arch stand like the rays of a fan. */
    double a = y > SPRING ? atan2(y - SPRING, x - c0) : 0;
    double n = PI / round(PI * r0 / 0.05);
    double f = fabs(fract(y > SPRING ? a / n : y / 0.05) - 0.5);
    t += 0.1 + (f > 0.45 ? -0.22 : 0) + (edge < 0.008 ? 0.2 : 0);
  } else {
    t += stone(x + 4, y + 4, 0.12, 0.052, 0.004);
  }
  if (top - y < 0.045) t += top - y < 0.012 ? -0.2 : 0.2;
  *tone = t;
  return true;
}

static bool front(Grain *g, int at) {
  double x = between(-1.44, 1.44);
  double y = between(WATER, 0.36);
  double tone;
  if (!wall(x, y, &tone)) return false;
  double keep = ends(x);
  if (rnd() > keep) return false;
  Pair l = loose(keep);
  return put(g, x, y, curve(x) + HALF, tone, 0, l.x * 0.75, l.y);
}

static bool vault(Grain *g, int at) {
  const double *span = SPANS[(int)(rnd() * 5)];
  Pair p = arch_at(rnd(), span[1], SPRING, WATER);
  double k = rnd();
  double x = span[0] + p.x;
  double warm = lerp(0.95, 0.32, pow(k, 0.8)) + (fabs(fmod(k * 6, 1) - 0.5) > 0.45 ? -0.1 : 0);
  return put(g, x, p.y, curve(x) - HALF + 2 * HALF * k, 0.12, warm, 0.7, 1);
}

static bool deck(Grain *g, int at) {
  double x = between(-1.44, 1.44);
  double k = rnd();
  double keep = ends(x);
  if (rnd() > keep) return false;
  Pair l = loose(keep);
  bool side = rnd() < 0.5;
  double h = rnd();
  bool post = fabs(fract(x * 9) - 0.5) > 0.42;
  if (side)
    return put(g, x, top_at(x) + (post ? 0.066 : 0.048) * h, curve(x) + (k < 0.5 ? -HALF : HALF),
               0.66 + (h > 0.8 ? 0.2 : 0) + (post ? 0.1 : 0), 0, l.x * 0.75, l.y);
  return put(g, x, top_at(x) - 0.006, curve(x) + lerp(-HALF, HALF, k),
             0.5 + stone(x + 4, k * 0.4 + 4, 0.1, 0.08, 0.004) * 0.6, 0, l.x * 0.8, l.y);
}

/* Each grain looks up what stands above it: the wall, an open arch, the sun or the sky. */
static bool river(Grain *g, int at) {
  double x = between(-1.55, 1.55);
  double z = between(-1.3, 1.5);
  double keep = step(1, 0.62, hypot(x / 1.55, (z - 0.05) / 1.42));
  if (rnd() > keep) return false;
  double wave = ripple(x, z);
  double front = z - curve(x) - HALF;
  double tone = 0.56, warm = 0;
  if (front > 0) {
    double up = WATER + front * 0.86 + wave * 0.05;
    double over = x - front * 0.36 + wave * 0.05;
    double stones;
    if (wall(over, up, &stones)) tone = lerp(stones - 0.14, 0.42, step(0, 1.1, front));
    else if (up < top_at(over)) warm = lerp(0.84, 0.5, step(WATER, 0, up));
    else if (hypot(over - SUN_X, up - SUN_Y) < SUN_R) warm = 0.62;
  } else if (front > -2 * HALF) {
    if (open_at(x, SPRING)) warm = 0.7;
    else tone = 0.14;
  } else {
    warm = 0.5 * exp(-square((x - SUN_X) / 0.4));
  }
  Pair l = loose(keep);
  return put(g, x, WATER - 0.004, z, clamp(tone + wave * 0.34, 0.04, 1),
             clamp(warm * (1 + wave * 0.7), 0, 1), l.x * 0.75, l.y);
}

/* Behind the bridge. */
static bool sun(Grain *g, int at) {
  double a = rnd() * TAU;
  double d = sqrt(rnd()) * SUN_R;
  double y = SUN_Y + sin(a) * d;
  return put(g, cos(a) * d + SUN_X, y, -1, 0.6, lerp(0.5, 0.98, step(0, 1, y)), 0.75, 1);
}

static bool people(Grain *g, int at) {
  const double *who = PEOPLE[(int)(rnd() * 3)];
  double x = who[0], h = who[1];
  double v = rnd();
  double a = rnd() * TAU;
  double rad = v > 0.74 ? h * 0.13 * sqrt(fmax(0, 1 - square((v - 0.87) / 0.13)))
                        : h * lerp(0.19, 0.1, v / 0.74);
  return put(g, x + cos(a) * rad, top_at(x) + v * h * 1.2, curve(x) + 0.08 + sin(a) * rad, 0.02, 0,
             0.55, 1);
}

int bridge_faces(Face *f) {
  int n = 0;
  f[n++] = (Face){4.4, front, 0};
  f[n++] = (Face){3.4, vault, 0};
  f[n++] = (Face){2.2, deck, 0};
  f[n++] = (Face){5, river, 0};
  f[n++] = (Face){1.6, sun, 0};
  f[n++] = (Face){0.5, people, 0};
  return n;
}
