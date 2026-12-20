export function isLoopback(url: URL) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}
export function checkedEndpoint(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error('invalid_endpoint');
  }
  if (
    (url.protocol !== 'https:' && !(isLoopback(url) && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.href.includes('?') ||
    url.href.includes('#')
  )
    throw Error('invalid_endpoint');
  return url;
}
