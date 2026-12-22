/** Lets models/stills.mjs and tests reach a scene. The real build, in production mode, leaves it out. */
export const expose = (name: string, scene: object) => {
  if (import.meta.env.MODE !== 'production') Object.assign(window, { [name]: scene });
};
