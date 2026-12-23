// Runs before the page is shown. It hides the English text for a moment if Chinese comes first.
(() => {
  // Files go out under both names without asking the Worker, which sends all else on.
  if (location.hostname.startsWith('www.')) {
    location.replace(location.href.replace('//www.', '//'));
    return;
  }
  const html = document.documentElement;
  const known = navigator.languages.map((tag) => tag.slice(0, 2).toLowerCase());
  if (known.find((tag) => tag === 'en' || tag === 'zh') !== 'zh') return;
  html.lang = 'zh-Hans';
  setTimeout(() => html.setAttribute('data-ready', ''), 3000);
})();
