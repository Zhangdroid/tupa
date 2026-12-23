import { environment } from '../../server/runtime/environment.ts';
const command = ['docker', 'compose', 'up', '-d', '--build', '--wait', '--wait-timeout', '120'];
export const nas = {
  version: 1,
  id: 'nas',
  about: {
    title: 'NAS or home server',
    purpose: 'Keep Tupa running on a Docker host.',
    cost: 'Free, apart from the machine and its electricity',
    requires: ['Docker Engine with Compose v2 on the target host'],
    storage: 'SQLite and files in the cloud-data volume',
    exposure: 'Loopback only. Remote access and tunnels are separate.',
    changes: ['Build the container', 'Start the Compose service with persistent storage'],
  },
  plan() {
    return { origin: 'http://localhost:8787', dockerCommand: command.join(' ') };
  },
  apply(spec, { execute, bindings }) {
    const env = {
      ...process.env,
      TUPA_AI: 'off',
      TUPA_AI_MODEL: '',
      TUPA_MODELS: '',
      TUPA_MODEL_CREDENTIALS: '',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
      DEEPSEEK_API_KEY: '',
      ...bindings,
    };
    if (
      bindings.TUPA_AI === 'local' ||
      environment().TUPA_EMBED_MODEL ||
      environment().TUPA_VISION_MODEL
    )
      env.COMPOSE_PROFILES = 'local-ai';
    execute(command[0], command.slice(1), env);
  },
  ownerArgs: ['--nas'],
  hint: 'For a headless NAS, see docs/operate/setup.md for the private SSH setup.',
};
