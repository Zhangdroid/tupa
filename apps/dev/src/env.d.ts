/// <reference types="vite-plus/client" />
// What repository.ts makes while the site is built. built.ts gives it its types.
declare module 'virtual:repository' {
  const repository: unknown;
  export default repository;
}
declare module 'virtual:guides' {
  const guides: unknown;
  export default guides;
}
