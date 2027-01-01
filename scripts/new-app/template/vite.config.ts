import { webApp } from '../../../scripts/build/web-app.ts';
import manifest from './package.json' with { type: 'json' };

export default webApp(manifest.tupa.path);
