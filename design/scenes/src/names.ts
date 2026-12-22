/** The order fixes each scene's seed, so append new scenes at the end. */
export const sceneNames = ['arch', 'tower', 'bridge', 'mountain', 'coast', 'city'] as const;
export type SceneName = (typeof sceneNames)[number];
