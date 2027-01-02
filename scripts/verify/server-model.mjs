// Stands in for the small model that a server on Cloudflare brings along. The rules about the yes of
// the person are tested with the real server. Here only the pages are real.
const model = { model: 'gemma', host: 'cloudflare.com', company: 'Cloudflare' };

export async function serverModel(context, origin) {
  let agreed;
  const state = () => ({
    settings: null,
    ownAddress: true,
    server: agreed
      ? { ...model, renewsAt: '2100-01-01T00:00:00.000Z', agreedAt: new Date().toISOString() }
      : null,
    offer: agreed
      ? null
      : { ...model, terms: 'https://developers.cloudflare.com/', refused: agreed === false },
  });
  const at = (path, answer) => context.route(`${origin}/v1/assistant${path}`, answer);
  await at('', (route) => route.fulfill({ json: state() }));
  await at('/agreement', (route) => {
    ({ agreed } = route.request().postDataJSON());
    return route.fulfill({ json: state() });
  });
  await at('/understanding', (route) =>
    route.fulfill({
      json: { reader: agreed ? { by: 'server', ...model, company: undefined } : null },
    }),
  );
  await at('/questions', (route) => {
    if (!agreed) return route.fulfill({ status: 409, json: { error: 'assistant_off' } });
    const events = [
      {
        type: 'start',
        // The client passes over an event with IDs of any other kind.
        conversationId: '0195da02-8dc0-7fab-8691-000000000001',
        questionId: '0195da02-8dc0-7fab-8691-000000000002',
        answerId: '0195da02-8dc0-7fab-8691-000000000003',
      },
      { type: 'text', text: 'Nothing is planned yet.' },
      { type: 'end', state: 'done' },
    ];
    return route.fulfill({
      contentType: 'text/event-stream',
      body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
    });
  });
}
