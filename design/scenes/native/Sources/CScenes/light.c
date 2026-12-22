#include <stdlib.h>
#include <string.h>

#include "geometry.h"

/*
 * A port of light.ts: one light for every scene. Each grain learns how open its place is, whether
 * something stands between it and the sky, and how much of a lamp or the low sun reaches it.
 */
#define CELL 0.036
enum { NX = 96, NY = 80, NZ = 100, CELLS = NX * NY * NZ, STEPS = 22 };
static const double X0 = -NX / 2 * CELL, Y0 = -1.16, Z0 = -NZ / 2 * CELL;

/* Towards the light: from the upper right, a little in front. */
static const double SUN[3] = {0.5, 0.72, 0.48};

/* Averages over 2r + 1 cells along one axis, twice, so the edge of the blur is soft. */
static void blur(float *grid, int radius) {
  static const int axes[3][6] = {
      {1, NX, NX, NY, NX * NY, NZ}, {NX, NY, 1, NX, NX * NY, NZ}, {NX * NY, NZ, 1, NX, NX, NY}};
  float line[NZ];
  double share = 1.0 / (2 * radius + 1);
  for (int axis = 0; axis < 3; axis++) {
    const int *a = axes[axis];
    int stride = a[0], length = a[1];
    for (int i = 0; i < a[3]; i++)
      for (int j = 0; j < a[5]; j++) {
        float *from = grid + i * a[2] + j * a[4];
        for (int pass = 0; pass < 2; pass++) {
          double sum = 0;
          for (int k = 0; k < length; k++) line[k] = from[k * stride];
          for (int k = 0; k < radius; k++) sum += line[k];
          for (int k = 0; k < length; k++) {
            if (k + radius < length) sum += line[k + radius];
            if (k - radius > 0) sum -= line[k - radius - 1];
            from[k * stride] = (float)(sum * share);
          }
        }
      }
  }
}

static int cell(double x, double y, double z) {
  int i = (int)clamp(floor((x - X0) / CELL), 0, NX - 1);
  int j = (int)clamp(floor((y - Y0) / CELL), 0, NY - 1);
  int k = (int)clamp(floor((z - Z0) / CELL), 0, NZ - 1);
  return i + NX * (j + NY * k);
}

/* The value between the centers of the eight cells around a point. */
static double inside(const float *grid, double x, double y, double z) {
  double u = clamp((x - X0) / CELL - 0.5, 0, NX - 1.001);
  double v = clamp((y - Y0) / CELL - 0.5, 0, NY - 1.001);
  double w = clamp((z - Z0) / CELL - 0.5, 0, NZ - 1.001);
  int i = (int)u, j = (int)v, k = (int)w;
  double slice[2];
  for (int n = 0; n < 2; n++) {
    const float *a = grid + i + NX * (j + NY * (k + n)), *b = a + NX;
    slice[n] = lerp(lerp(a[0], a[1], u - i), lerp(b[0], b[1], u - i), v - j);
  }
  return lerp(slice[0], slice[1], w - k);
}

void light(int count, const float *position, float *look) {
  /* A flat wall puts about this many grains into a cell. */
  double full = (double)count / CELLS * 9;
  float *grids = calloc((size_t)CELLS * 4, sizeof(float));
  if (!grids) return;
  float *solid = grids, *lamp = grids + CELLS, *near = lamp + CELLS, *wide = near + CELLS;
  for (int i = 0; i < count * 4; i += 4) {
    if (look[i + 3] < 0.4) continue;
    int at = cell(position[i], position[i + 1], position[i + 2]);
    solid[at] += (float)(1 / full);
    lamp[at] += (float)(step(0.55, 0.95, look[i + 1]) / full);
  }
  for (int i = 0; i < CELLS; i++) {
    solid[i] = fminf(1, solid[i]);
    lamp[i] = fminf(1, lamp[i]);
  }
  memcpy(near, solid, sizeof(float) * CELLS);
  memcpy(wide, solid, sizeof(float) * CELLS);
  blur(near, 1);
  blur(wide, 4);
  blur(lamp, 5);

  for (int i = 0; i < count * 4; i += 4) {
    double x = position[i], y = position[i + 1], z = position[i + 2];
    double tone = look[i], warm = look[i + 1];
    /* An edge has few neighbors and catches light. A corner has many and stays dark. */
    double open = clamp((0.36 - inside(near, x, y, z)) * 1.1, -0.16, 0.16);
    double sky = clamp((0.13 - inside(wide, x, y, z)) * 1.7, -0.13, 0.08);
    double shadow = 0;
    if (look[i + 3] > 0.1f) {
      /* A little noise in the start hides the cubes. */
      double far = CELL * (1.7 + fract(position[i + 3] * 313.7));
      for (int n = 0; n < STEPS && shadow < 1; n++, far += CELL * 1.25)
        shadow += solid[cell(x + SUN[0] * far, y + SUN[1] * far, z + SUN[2] * far)] * 0.5;
      shadow = fmin(1, shadow);
    }
    double cool = 1 - step(0.2, 0.7, warm);
    look[i] = (float)clamp(tone + cool * (open + sky - 0.13 * shadow + 0.06), 0.02, 1);
    look[i + 1] = (float)fmax(warm, fmin(0.5, warm + inside(lamp, x, y, z) * 1.5 * cool));
  }
  free(grids);
}
