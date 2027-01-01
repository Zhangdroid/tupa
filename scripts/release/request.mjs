// A Cloudflare build may run or retry after the next push. The release commit has
// the exact source tree of main and a separate parent for the previous request.
export function requestFrom(message, sourceTree, buildTree) {
  if (!message.startsWith('deploy: ')) throw Error('Missing deployment request');
  const request = JSON.parse(message.slice(8));
  if (
    !/^[0-9a-f]{40}$/.test(request.source) ||
    !sourceTree ||
    sourceTree !== buildTree ||
    !/^\d{4}-\d{2}-\d{2}$/.test(request.date) ||
    !/^\d+-\d+$/.test(request.request)
  )
    throw Error('Invalid release source');
  return request;
}

export function selected(request) {
  const names = new Set();
  if (request.demo === 'success') names.add('demo');
  if (request.server === 'success') {
    names.add('sandbox');
    names.add('my');
    if (request.id > 0) names.add('review');
  }
  if (request.services === 'success') {
    for (const name of ['counts', 'dev', 'relay']) names.add(name);
  }
  return names;
}
