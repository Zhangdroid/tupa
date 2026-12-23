// Runs before the page is shown. From one page of the website to the next, the page someone leaves
// stays on the screen until the new one has drawn its navigation, and the logo starts where it was.
(() => {
  const html = document.documentElement;
  // The home page starts at night. Below its first screen it is day, so it has to start like that.
  if (html.hasAttribute('data-dusk')) {
    const [{ type } = {}] = performance.getEntriesByType('navigation');
    const again = type === 'reload' || type === 'back_forward';
    const kept = again ? sessionStorage.getItem('below') : null;
    const isPart = ['#home', '#agents', '#apps', '#start'].includes(location.hash);
    if (kept === null ? isPart : kept !== '0') {
      html.dataset.below = kept ?? '';
      html.dataset.theme = 'light';
      delete html.dataset.dusk;
    }
    addEventListener('pagehide', () => {
      const isDay = !html.hasAttribute('data-dusk');
      sessionStorage.setItem('below', isDay ? String(Math.round(scrollY)) : '0');
    });
  }
  addEventListener('pageswap', () => {
    sessionStorage.setItem('logo', html.hasAttribute('data-inside') ? 'inside' : 'corner');
  });
  addEventListener('pagereveal', ({ viewTransition }) => {
    if (!viewTransition) return;
    const from = window.navigation?.activation?.from?.url;
    const depth = (url) => new URL(url).pathname.split('/').filter(Boolean).length;
    const further = from ? depth(location.href) - depth(from) : 0;
    html.dataset.awaits = further > 0 ? 'forward' : further < 0 ? 'back' : 'none';
    html.dataset.logo = sessionStorage.getItem('logo') ?? '';
    // A page from the memory of the browser is ready. For any other, this is the longest.
    if (html.hasAttribute('data-arrived')) dispatchEvent(new Event('arrive'));
    else setTimeout(() => dispatchEvent(new Event('arrive')), 1400);
  });
  addEventListener('arrive', () => {
    delete html.dataset.awaits;
    delete html.dataset.logo;
  });
})();
