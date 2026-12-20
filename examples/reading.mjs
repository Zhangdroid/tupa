// A record extension uses the host's validator and needs no package installation.
export default function extension({ z }) {
  return {
    version: 1,
    records: {
      'weather.reading': z.looseObject({
        station: z.string().min(1),
        celsius: z.number(),
        occurredAt: z.iso.datetime({ offset: true }),
      }),
    },
  };
}
