/// <reference types="vite-plus/client" />

declare module 'virtual:apps' {
  import type { App } from './apps/plugin';

  const apps: App[];
  export default apps;
}
