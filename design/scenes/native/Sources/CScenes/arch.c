#include "geometry.h"

static const double BACK = -1.7, R = 0.62, r = 0.45, S = 0.12, INNER = 0.17, INNER_S = -0.52;
/* The frame steps inward in layers. */
static const double STEPS[5][2] = {{0.62, 0.32}, {0.585, 0.25}, {0.545, 0.2}, {0.5, 0.13}, {0.45, 0.08}};

static double hypot3(double a, double b, double c) { return sqrt(a * a + b * b + c * c); }
static double glow(double x, double y, double z) {
  return exp(-hypot3(x * 1.1, (y + 0.72) * 0.75, (z - BACK) * 0.62) * 1.5);
}

static bool facade(Grain *g, int at) {
  double x = between(-1.14, 1.14);
  double y = between(GROUND, 1.46);
  if (in_arch(x, y, R, S)) return false;
  double keep = pow(step(1.16, 0.62, fabs(x)) * step(1.48, 0.72, y), 0.8) *
                lerp(0.35, 1, step(GROUND, -0.45, y));
  if (rnd() > keep) return false;
  double near = hypot(x, fmax(0, y - S)) - R;
  double t = 0.5 + 0.1 * step(-0.4, 1.3, y) - 0.2 * exp(-near * 9);
  if (near < 0.13) {
    double a = y > S ? atan2(y - S, x) : 0;
    double seam = y > S ? fabs(fract(a / 0.1745) - 0.5) * 0.1745 * (R + near)
                        : fabs(fract(y / 0.12) - 0.5) * 0.12;
    double edge = y > S ? 0.087 * (R + near) - seam : 0.06 - seam;
    t += 0.09 + (edge < 0.006 ? -0.22 : 0) + (near > 0.121 ? 0.2 : 0) + (near < 0.01 ? 0.22 : 0);
  } else {
    t += stone(x + 5, y + 5, 0.17, 0.085, 0.006);
  }
  Pair l = loose(keep);
  return put(g, x, y, 0.32, t, 0, l.x, l.y);
}

static bool tunnel(Grain *g, int at) {
  Pair p = arch_at(rnd(), r, S, GROUND);
  double k = rnd();
  double z = lerp(0.08, BACK, k);
  double rib = fabs(fmod(k * 8, 1) - 0.5);
  double light = glow(p.x, p.y, z) * 1.25;
  double tone = 0.12 + 0.1 * (1 - k) + (rib > 0.44 ? 0.16 : 0) +
                stone(z + 5, p.y + 5, 0.2, 0.1, 0.006) * 0.35;
  return put(g, p.x, p.y, z, tone, light * (rib > 0.44 ? 1.12 : rib > 0.4 ? 0.82 : 1), 0.8, 1);
}

static bool end_wall(Grain *g, int at) {
  double x = between(-r, r);
  double y = between(GROUND, S + r);
  if (!in_arch(x, y, r, S)) return false;
  if (in_arch(x, y, INNER, INNER_S)) return put(g, x, y, BACK, 1, 1, 0.7, 1.5);
  bool rim = in_arch(x, y, INNER + 0.03, INNER_S);
  return put(g, x, y, BACK, 0.05, glow(x, y, BACK) * (rim ? 0.95 : 1.14), 0.7, 1.5);
}

static bool path(Grain *g, int at) {
  double z = between(0.98, BACK);
  double w = z > 0.08 ? r + (z - 0.08) * 0.55 : r;
  double x = between(-w, w);
  double keep = z > 0.08 ? step(0.98, 0.12, z) * step(w, w * 0.55, fabs(x)) : 1;
  if (rnd() > keep) return false;
  Pair l = loose(keep);
  double slab = stone(x + 5, z + 5, 0.16, 0.2, 0.005);
  return put(g, x, GROUND, z, 0.1 + 0.36 * step(0.1, 0.8, z) + slab * 0.4,
             glow(x * 0.8, GROUND + 0.2, z) * (1.32 + slab * 0.5), l.x, l.y);
}

static bool reveal(Grain *g, int i) {
  double rad = STEPS[i][0], z = STEPS[i][1];
  Pair p = arch_at(rnd(), rad, S, GROUND);
  double k = rnd();
  return put(g, p.x, p.y, lerp(i ? STEPS[i - 1][1] : 0.32, z, k),
             0.22 - 0.1 * k + (p.x > 0.1 ? 0.2 : 0) + (p.y > S + rad * 0.6 ? -0.06 : 0),
             0.05 + i * 0.05, 0.75, 1);
}

static bool ledge(Grain *g, int i) {
  double rad = STEPS[i][0], z = STEPS[i][1], next = STEPS[i + 1][0];
  double k = rnd();
  Pair p = arch_at(rnd(), lerp(rad, next, k), S, GROUND);
  return put(g, p.x, p.y, z, 0.38 - i * 0.05 + (k > 0.86 ? 0.3 : 0) - (k < 0.2 ? 0.14 : 0),
             glow(p.x, p.y, z) * 0.3 * i + (k > 0.86 ? 0.06 * i : 0), k > 0.86 ? 0.65 : 0.85, 1);
}

int arch_faces(Face *f) {
  int n = 0;
  f[n++] = (Face){9, facade, 0};
  f[n++] = (Face){7, tunnel, 0};
  f[n++] = (Face){4.4, end_wall, 0};
  f[n++] = (Face){2.6, path, 0};
  for (int i = 0; i < 5; i++) {
    f[n++] = (Face){0.75, reveal, i};
    if (i < 4) f[n++] = (Face){0.75, ledge, i};
  }
  return n;
}
