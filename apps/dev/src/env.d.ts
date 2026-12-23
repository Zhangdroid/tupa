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
declare module 'virtual:api' {
  const api: unknown;
  export default api;
}
declare module 'virtual:api/details' {
  const details: unknown;
  export default details;
}
declare module 'virtual:api/tools' {
  const tools: unknown;
  export default tools;
}
declare module 'virtual:api/types' {
  const types: unknown;
  export default types;
}
declare module 'virtual:api/changes' {
  const changes: unknown;
  export default changes;
}
