import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// Safari puts all animations of a page in order for these calls and can crash on the way. See
// packages/web/controls/src/engine/moving.ts, whose `animationsIn` and `isAnyMoving` take their place.
void test('asks no page for all its animations at once, which crashes Safari', () => {
  const files = globSync([
    'apps/*/web/**/*.{ts,tsx}',
    'services/*/src/**/*.{ts,tsx}',
    'packages/web/{core,ui,map}/**/*.{ts,tsx}',
    'packages/*/*/src/**/*.{ts,tsx}',
  ]).filter((file) => !/(\.test\.tsx?|engine\/moving\.ts)$/.test(file.replaceAll('\\', '/')));
  assert(files.length > 100);
  const wrong = files.filter((file) =>
    /document\.getAnimations|getAnimations\([^)]*subtree/.test(readFileSync(file, 'utf8')),
  );
  assert.deepEqual(wrong, []);
});
