import { handheld } from './view';

/** The opening film. Fetched in one piece before it plays, so a slow connection never makes it stutter, and kept for next time. */
const FILM = `/assets/ride/ride-${handheld ? 'phone' : 'landscape'}.mp4`;
const STORE = 'film-afterthought-2';

let film: Promise<string> | null = null;

async function fetchFilm(): Promise<string> {
  const store = await caches.open(STORE).catch(() => null);
  let res = await store?.match(FILM);
  if (!res) {
    res = await fetch(FILM);
    if (!res.ok) throw new Error('no film');
    await store?.put(FILM, res.clone()).catch(() => undefined);
  }
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: 'video/mp4' }));
}

export function loadFilm(): Promise<string> {
  film ??= fetchFilm().catch((e) => {
    film = null;
    throw e;
  });
  return film;
}
