#ifndef TUPA_SCENES_H
#define TUPA_SCENES_H

/* The scenes of packages/design/scenes/src for native apps. The order is that of names.ts. */
enum { TUPA_ARCH, TUPA_TOWER, TUPA_BRIDGE, TUPA_MOUNTAIN, TUPA_COAST, TUPA_CITY, TUPA_SCENE_COUNT };

/*
 * Scatters `count` grains over a scene. `position` receives x, y, z and a random number for each
 * grain, and `look` receives tone, warmth, size and base. Both hold 4 * count values. The result is
 * the same on every device and matches the web. Can run on any thread, for one scene per thread.
 */
void tupa_scene_cloud(int scene, int count, float *position, float *look);

#endif
