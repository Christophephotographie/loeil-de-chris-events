(() => {
  const profile = window.loeilInstagramUrl ?? 'https://www.instagram.com/loeil_de_chris/';
  let url;
  try {
    url = new URL(profile);
  } catch {
    return;
  }
  if (url.protocol !== 'https:' || !['instagram.com', 'www.instagram.com'].includes(url.hostname) ||
      url.username || url.password || url.port || url.search || url.hash ||
      !/^\/[A-Za-z0-9._]+\/?$/.test(url.pathname)) return;
  for (const link of document.querySelectorAll('.instagram-link')) {
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.hidden = false;
  }
  document.dispatchEvent(new CustomEvent('site:instagram', {detail:url.href}));
})();
