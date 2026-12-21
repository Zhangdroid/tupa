import { createFileRoute } from '@tanstack/react-router';
import { palettes, Scene, sceneNames } from '@tupa/scenes';
import { useState } from 'react';

export const Route = createFileRoute('/')({ component: Home });
function Home() {
  const [i, set] = useState(0);
  return (
    <button onClick={() => set((i + 1) % 6)} style={{ width: 390, height: 420 }}>
      <Scene scene={sceneNames[i]!} palette={palettes.dusk} />
      {sceneNames[i]}
    </button>
  );
}
