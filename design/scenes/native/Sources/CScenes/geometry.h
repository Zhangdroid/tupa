#ifndef TUPA_GEOMETRY_H
#define TUPA_GEOMETRY_H

#include <math.h>
#include <stdbool.h>

/* A port of geometry.ts. Random numbers are drawn in the same order, so never call rnd() twice in
 * one argument list: C does not say which call runs first. */
#define GROUND (-1.0)
#define TAU 6.283
#define PI 3.14159265358979323846

typedef struct {
  double v[7]; /* x, y, z, tone, warmth, size, and how large the soft base under it is, usually 1 */
} Grain;
/* A surface: its share of the grains, and a function that places one grain or skips. */
typedef struct {
  double weight;
  bool (*place)(Grain *g, int at);
  int at;
} Face;
typedef struct {
  double x, y;
} Pair;

extern _Thread_local long long tupa_random;
static inline double rnd(void) {
  tupa_random = (tupa_random * 16807) % 2147483647;
  return (double)tupa_random / 2147483647.0;
}
static inline double clamp(double x, double a, double b) { return fmin(b, fmax(a, x)); }
static inline double lerp(double a, double b, double t) { return a + (b - a) * t; }
static inline double between(double a, double b) { return lerp(a, b, rnd()); }
static inline double step(double a, double b, double x) {
  double t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
static inline double fract(double x) { return x - floor(x); }
static inline double square(double x) { return x * x; }
static inline bool put(Grain *g, double x, double y, double z, double tone, double warm,
                       double size, double base) {
  *g = (Grain){{x, y, z, tone, warm, size, base}};
  return true;
}

Pair arch_at(double s, double r, double spring, double base);
bool in_arch(double x, double y, double r, double spring);
double stone(double u, double v, double w, double h, double gap);
/* Size and base for a surface that crumbles into fine grain where `keep` falls to 0. */
Pair loose(double keep);
double noise(double x, double y, int octaves);
/* The light on open water, from about -0.5 to 0.5: long ripples that grow towards the viewer. */
double ripple(double x, double z);

/* Land is slow to compute, so it is sampled once on a grid, from -1.7 to 1.7 and -1.4 to 1.4. */
enum { LAND_COLUMNS = 273, LAND_ROWS = 225 };
#define LAND_CELL 0.0125
typedef float Land[LAND_COLUMNS * LAND_ROWS];
void sample_land(Land land, double (*height)(double x, double z));
double land_at(const Land land, double x, double z);

/* Changes tone and warmth in `look`. See light.ts. */
void light(int count, const float *position, float *look);

int arch_faces(Face *faces);
int tower_faces(Face *faces);
int bridge_faces(Face *faces);
int mountain_faces(Face *faces);
int coast_faces(Face *faces);
int city_faces(Face *faces);

#endif
