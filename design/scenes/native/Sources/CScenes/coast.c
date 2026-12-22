#include "geometry.h"

/* The lighthouse stands at X and Z, on top of the headland. */
static const double SEA = -0.74, X = 0.3, Z = -0.12, BASE = -0.3, TOWER = 1.12, E = 0.012;

static double cliff(double x, double z) {
  double away = hypot((x - X - 0.16) / 1.06, (z - Z + 0.18) / 0.66);
  double edge = away + 0.34 * (noise(x * 3.1 + 5, z * 3.1, 4) - 0.47);
  double body = step(1, 0.7, edge) * (BASE - SEA + 0.14) - 0.14;
  double rough = 0.13 * (noise(x * 8, z * 8, 4) - 0.47) * step(1.05, 0.62, edge);
  double flat = step(0.42, 0.2, hypot(x - X, z - Z));
  return SEA + lerp(body + rough, BASE - SEA, flat);
}

static bool headland(Grain *g, int at) {
  double x = between(-1.05, 1.5);
  double z = between(-1, 0.75);
  double y = cliff(x, z);
  if (y < SEA - 0.02) return false;
  double sx = (cliff(x + E, z) - y) / E;
  double sz = (cliff(x, z + E) - y) / E;
  double n = sqrt(1 + sx * sx + sz * sz);
  if (rnd() * 5 > n) return false;
  double keep = step(1.5, 1.02, x);
  if (rnd() > keep) return false;
  double light = clamp((sx * 0.45 + 0.5 - sz * 0.4) / n, 0, 1);
  double layers = 0.14 * (noise(x * 3, y * 34, 3) - 0.45);
  double grass = step(1.4, 0.5, hypot(sx, sz)) * step(-0.46, -0.36, y);
  double tone =
      lerp(0.12 + 0.42 * light + layers, 0.42 + 0.24 * noise(x * 26, z * 26, 2), grass);
  double foam = step(0.05, 0.01, y - SEA);
  double lamp = 0.4 * exp(-hypot(x - X, z - Z - 0.2) * 5) * grass;
  Pair l = loose(keep);
  return put(g, x, y, z, fmax(tone, foam * 0.95), lamp, l.x * 0.8, l.y);
}

/* Plastered stone with two dark bands, a door and small windows. */
static bool tower(Grain *g, int at) {
  static const double windows[3] = {0.2, 0.52, 0.88};
  double v = rnd();
  double a = between(-PI, PI);
  double r = lerp(0.165, 0.1, pow(v, 0.8));
  double y = BASE + v * TOWER * 0.86;
  bool band = (v > 0.3 && v < 0.46) || (v > 0.66 && v < 0.82);
  double light = 0.5 + 0.5 * cos(a - 0.75);
  double face = a - PI / 2 + 0.25;
  bool lit = in_arch(face * r, y, 0.032, BASE + 0.075);
  for (int i = 0; i < 3; i++)
    lit = lit || (fabs(face * r) < 0.017 && fabs(v - windows[i]) < 0.022);
  double wall = lerp(0.3, 0.98, light) + stone(a * r + 5, y + 5, 0.07, 0.036, 0.003) * 0.5;
  return put(g, X + cos(a) * r, y, Z + sin(a) * r, band ? 0.06 + 0.22 * light : wall,
             lit ? 0.96 : 0, 0.62, 1);
}

static bool gallery(Grain *g, int at) {
  double a = rnd() * TAU;
  double y = BASE + TOWER * 0.86;
  if (rnd() < 0.55) {
    double r = sqrt(rnd()) * 0.155;
    bool under = rnd() < 0.5;
    return put(g, X + cos(a) * r, y + (under ? 0 : 0.022), Z + sin(a) * r, under ? 0.08 : 0.5,
               under ? 0 : 0.6, 0.6, 1);
  }
  double v = rnd();
  bool post = fract(a / TAU * 18) < 0.16;
  if (!post && v < 0.86) return false;
  return put(g, X + cos(a) * 0.155, y + 0.02 + v * 0.07, Z + sin(a) * 0.155, 0.12, 0.2, 0.5, 1);
}

static bool lantern(Grain *g, int at) {
  double v = rnd();
  double a = rnd() * TAU;
  bool bar = fract(a / TAU * 10) < 0.09 || v < 0.05 || v > 0.95;
  return put(g, X + cos(a) * 0.082, BASE + TOWER * 0.86 + 0.022 + v * 0.13, Z + sin(a) * 0.082, 0.1,
             bar ? 0.3 : 1, 0.7, 1);
}
static bool dome(Grain *g, int at) {
  double v = rnd();
  double a = rnd() * TAU;
  double r = v > 0.86 ? 0.007 : 0.1 * sqrt(fmax(0, 1 - square(v / 0.86)));
  return put(g, X + cos(a) * r, BASE + TOWER * 0.86 + 0.15 + v * 0.13, Z + sin(a) * r,
             0.12 + 0.4 * fmax(0, cos(a - 0.75)), 0, 0.6, 1);
}

/* Dense at the lamp, scattering as they reach out. */
static bool beams(Grain *g, int at) {
  double d = pow(rnd(), 0.8);
  double side = rnd() < 0.68 ? -1 : 1;
  double spread = 0.025 + d * 0.2;
  double across = rnd();
  across += rnd();
  across = (across + rnd()) / 1.5 - 1;
  if (rnd() > pow(1 - d, 1.2)) return false;
  double z = Z + d * 0.35 + (rnd() - 0.5) * spread;
  double size = lerp(0.6, 1.5, d) * (0.55 + 0.6 * rnd());
  return put(g, X + side * (0.1 + d * (side < 0 ? 1.6 : 1.0)),
             BASE + TOWER - 0.05 + across * spread + d * 0.11, z, 0.8, lerp(1, 0.42, d), size, 0);
}

static bool cottage(Grain *g, int at) {
  const double cx = X + 0.42, cz = Z + 0.06, w = 0.15, d = 0.09, h = 0.1;
  double u = between(-1, 1);
  double v = rnd();
  double part = rnd();
  if (part < 0.4) {
    bool lit = fabs(fabs(u) - 0.5) < 0.17 && v > 0.32 && v < 0.75;
    return put(g, cx + u * w, BASE + v * h, cz + d, 0.78, lit ? 1 : 0.04, 0.55, 1);
  }
  if (part < 0.55) return put(g, cx - w, BASE + v * h, cz + u * d, 0.34, 0.12, 0.55, 1);
  double side = rnd() < 0.6 ? 1 : -1;
  return put(g, cx + u * w * 1.12, BASE + h + v * 0.075, cz + side * lerp(d * 1.25, 0, v),
             side > 0 ? 0.24 : 0.12, 0, 0.6, 1);
}

/* With the lamp on it. */
static bool sea(Grain *g, int at) {
  double x = between(-1.55, 1.55);
  double z = between(-1.3, 1.25);
  double land = cliff(x, z);
  if (land > SEA) return false;
  double wave = sin(z * 46 + sin(x * 4 + z * 3) * 2 + sin(x * 11) * 0.6);
  double shore = step(-0.12, -0.02, land - SEA);
  double keep = step(1.55, 0.7, fabs(x)) * step(1.25, 0.3, z) *
                (wave > 0 ? 0.92 : 0.34 + 0.5 * shore);
  if (rnd() > keep) return false;
  double path = exp(-square((x + 0.42 + z * 0.12) / 0.2)) * step(-0.9, 0.4, z);
  double tone = 0.24 + 0.3 * step(0, 1, wave) * rnd();
  tone += 0.7 * shore * rnd();
  double size = 0.6 * rnd();
  size = 0.6 + size * rnd() + 0.5 * step(0.3, 1.2, z);
  return put(g, x, SEA + 0.012 * wave, z, clamp(tone, 0, 1), wave > 0.1 ? 0.75 * path : 0.1 * path,
             size, rnd() < step(0.35, 0.8, keep) ? 1 : 0);
}

int coast_faces(Face *f) {
  int n = 0;
  f[n++] = (Face){7.5, headland, 0};
  f[n++] = (Face){4.4, tower, 0};
  f[n++] = (Face){0.8, gallery, 0};
  f[n++] = (Face){1.3, lantern, 0};
  f[n++] = (Face){0.6, dome, 0};
  f[n++] = (Face){3.6, beams, 0};
  f[n++] = (Face){0.8, cottage, 0};
  f[n++] = (Face){6, sea, 0};
  return n;
}
