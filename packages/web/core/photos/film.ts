/** A picture from near the start of a film, where it is seldom black. */
export async function stillOf(file: Blob) {
  const film = document.createElement('video');
  film.muted = true;
  film.playsInline = true;
  film.preload = 'auto';
  film.src = URL.createObjectURL(file);
  const event = (name: 'loadeddata' | 'seeked') =>
    new Promise((done, failed) => {
      film.addEventListener(name, done, { once: true });
      film.addEventListener('error', failed, { once: true });
      setTimeout(failed, 8000);
    });
  try {
    await event('loadeddata');
    film.currentTime = Math.min(0.5, film.duration / 4 || 0);
    await event('seeked');
    return await createImageBitmap(film);
  } finally {
    URL.revokeObjectURL(film.src);
  }
}
