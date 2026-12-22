#include "geometry.h"

static const double SPANS[5][2] = {{-0.98, 0.14}, {-0.53, 0.18}, {0, 0.23}, {0.53, 0.18}, {0.98, 0.14}};
static const double PEOPLE[3][2] = {{0.17, 0.115}, {0.29, 0.13}, {0.4, 0.09}};
static const double WATER = -0.62, SPRING = -0.33, HALF = 0.2;

static double curve(double x) { return 0.3 * sin(x * 1.5); }
static double top_at(double x) { return 0.02 + 0.3 * (1 - square(x / 1.35)); }

typedef struct {
  double x, y, tone, size, base;
} Stone;
static bool face_at(Stone *s) {
  double x = between(-1.44, 1.44);
  double y = between(WATER, 0.36);
  double top = top_at(x);
  if (y > top) return false;
  for (int i = 0; i < 5; i++)
    if (in_arch(x - SPANS[i][0], y, SPANS[i][1], SPRING)) return false;
  double keep = step(1.44, 1.02, fabs(x));
  if (rnd() > keep) return false;
  double edge = 1, c0 = 0, r0 = 0;
  for (int i = 0; i < 5; i++) {
    double e = hypot(x - SPANS[i][0], fmax(0, y - SPRING)) - SPANS[i][1];
    if (e < edge) {
      edge = e;
      c0 = SPANS[i][0];
      r0 = SPANS[i][1];
    }
  }
  double t = 0.44 + 0.14 * step(-0.5, 0.3, y) - 0.14 * step(-0.42, WATER, y);
  if (edge < 0.05) {
    double a = y > SPRING ? atan2(y - SPRING, x - c0) : 0;
    double n = PI / round(PI * r0 / 0.05);
    double f = fabs(fract(y > SPRING ? a / n : y / 0.05) - 0.5);
    t += 0.12 + (f > 0.45 ? -0.24 : 0) + (edge < 0.008 ? 0.2 : 0);
  } else {
    t += stone(x + 4, y + 4, 0.12, 0.052, 0.004);
  }
  if (top - y < 0.045) t += top - y < 0.012 ? -0.2 : 0.24;
  Pair l = loose(keep);
  *s = (Stone){x, y, t, l.x * 0.85, l.y};
  return true;
}

static bool front(Grain *g, int at) {
  Stone s;
  if (!face_at(&s)) return false;
  return put(g, s.x, s.y, curve(s.x) + HALF, s.tone, 0, s.size, s.base);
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
  double keep = step(1.44, 1.02, fabs(x));
  if (rnd() > keep) return false;
  Pair l = loose(keep);
  bool wall = rnd() < 0.5;
  double h = rnd();
  bool post = fabs(fract(x * 9) - 0.5) > 0.42;
  if (wall)
    return put(g, x, top_at(x) + (post ? 0.066 : 0.048) * h, curve(x) + (k < 0.5 ? -HALF : HALF),
               0.66 + (h > 0.8 ? 0.2 : 0) + (post ? 0.1 : 0), 0, l.x * 0.75, l.y);
  return put(g, x, top_at(x) - 0.006, curve(x) + lerp(-HALF, HALF, k),
             0.5 + stone(x + 4, k * 0.4 + 4, 0.1, 0.08, 0.004) * 0.6, 0, l.x * 0.8, l.y);
}

/* Grains grow larger and sparser away from the bridge, broken into bands. */
static double ripple(double d) { return 0.045 * sin(floor(d * 60) * 2.4) * (0.2 + d * 1.6); }
static bool reflection(Grain *g, int at) {
  Stone s;
  if (!face_at(&s)) return false;
  double d = (s.y - WATER) * 0.85;
  if (rnd() > 0.95 - d * 1.05) return false;
  return put(g, s.x + ripple(d), WATER - d, curve(s.x) + HALF + 0.01, s.tone * 0.72, 0,
             (0.85 + d * 1.1) * (0.6 + 0.6 * rnd()), 0);
}
static bool lit_reflection(Grain *g, int at) {
  const double *span = SPANS[(int)(rnd() * 5)];
  double x = span[0] + between(-span[1], span[1]);
  double y = between(WATER, SPRING + span[1]);
  double d = (y - WATER) * 0.85;
  if (!in_arch(x - span[0], y, span[1], SPRING) || rnd() > 1 - d * 1.15) return false;
  return put(g, x + ripple(d), WATER - d, curve(x) + HALF, 0.4, 0.98 - d * 1.2,
             (0.8 + d) * (0.6 + 0.6 * rnd()), 0);
}

static bool river(Grain *g, int at) {
  double x = between(-1.5, 1.5);
  double z = between(-1.1, 1.15);
  double wave = sin(z * 62 + sin(x * 5) * 1.6 + sin(x * 13) * 0.5);
  double keep = step(1.5, 0.6, fabs(x)) * step(1.15, 0.25, z) * (wave > 0.15 ? 0.85 : 0.08);
  if (rnd() > keep) return false;
  double tone = 0.42 + 0.3 * step(0.2, 1, wave) * rnd();
  double size = 0.9 * rnd();
  size = 0.6 + size * rnd() + 0.4 * step(0.3, 1.1, z);
  return put(g, x, WATER - 0.005, z, tone, 0.6 * step(0.6, 0, fabs(x - 0.1)) * step(0.4, -0.5, z),
             size, 0);
}

/* Behind the bridge: dense above, scattering below. */
static bool sun(Grain *g, int at) {
  double a = rnd() * TAU;
  double d = sqrt(rnd()) * 0.52;
  double y = 0.5 + sin(a) * d;
  double keep = step(-0.05, 0.62, y);
  if (rnd() > keep) return false;
  return put(g, cos(a) * d + 0.1, y, -1, 0.6, lerp(0.4, 0.98, step(0, 1, y)), lerp(1.4, 0.7, keep),
             rnd() < step(0.3, 1, keep) ? 1 : 0);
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
  f[n++] = (Face){7, front, 0};
  f[n++] = (Face){3.4, vault, 0};
  f[n++] = (Face){2.2, deck, 0};
  f[n++] = (Face){3.4, reflection, 0};
  f[n++] = (Face){2.3, lit_reflection, 0};
  f[n++] = (Face){2, river, 0};
  f[n++] = (Face){3, sun, 0};
  f[n++] = (Face){0.5, people, 0};
  return n;
}
