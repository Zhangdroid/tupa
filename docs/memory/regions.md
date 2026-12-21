# Local region search

Memory search can match a location against a supplied boundary. The server does not infer a city from a landmark, call a geocoder or ship a set of city polygons. Use a verified boundary with a known source and revision for real searches.

## Define an area for one zone

Save a `tupa.place` in the target zone. Its name and `entityV1.aliases` are the search names. The optional `regionV1` value is a GeoJSON Polygon. This synthetic example is for testing only.

```json
{
  "name": "Example Harbour",
  "entityV1": { "aliases": ["三角港", "EH"] },
  "regionV1": {
    "type": "Polygon",
    "coordinates": [
      [
        [110, 10],
        [116, 10],
        [116, 16],
        [110, 10]
      ],
      [
        [113, 11],
        [114, 11],
        [114, 12],
        [113, 12],
        [113, 11]
      ]
    ]
  }
}
```

Only an active place in the queried zone can supply a private boundary. Its record ID and current operation ID identify the region and version. Edits replace the boundary and a tombstone withdraws it. A user with write access to a shared zone can change its places. Treat place names and boundaries as user data. Search with `scope: "all"` only uses the public host catalog for spatial expansion.

## Define host-wide regions

Set `TUPA_MEMORY_REGIONS` to a JSON array of public definitions or provide a trusted startup extension whose `regionCatalog()` returns an array with the same format. The extension receives no query, credentials or records. Example configuration for a synthetic test area follows.

```sh
TUPA_MEMORY_REGIONS='[{"id":"sample","version":"synthetic-1","aliases":["Example Harbour","三角港"],"geometry":{"type":"Polygon","coordinates":[[[110,10],[116,10],[116,16],[110,10]]]}}]'
```

Use stable public IDs and update the version whenever the boundary or aliases change. The combined catalog accepts up to 128 unique IDs and validates the geometry at startup. Restart after changing the catalog. Keep private places out of configuration visible to all host users.

## Search and inspect evidence

Process pending memory jobs before checking coverage. On an existing installation, reindex each relevant zone once to create coordinate evidence for older records. An explicit `payload.location` with `lat` and `lng` takes precedence over photo EXIF metadata. A reader that extracts GPS metadata is required for the fallback.

```ts
const mixed = await client.searchMemory({ q: '三角港相关地点' });
const page = await client.searchMemory({
  q: 'Example Harbour',
  inside: true,
  type: 'tupa.photo',
  limit: 20,
});
```

- In a mixed search, the winning excerpt can match through text, semantic similarity or location. A `location` match cites an explicit `payload.location` field or `exif.location` metadata. Its excerpt uses longitude then latitude. A text match alone makes no assertion about coordinates. A record's coordinates do not prove a person visited the area.
- Use `inside: true` for coordinate matches only, within one zone and without a day filter. This path skips vector inference. The regular dated appointment path does not expand regions. The coordinate passage, polygon and additional private aliases stay out of query embeddings. The user's original mixed query can still reach an approved model.
- Check `region.state`. A resolved result includes `id` and `version`. Multiple matching regions or a short abbreviation give `ambiguous`. Unrecognized names and invalid geometry give `unresolved`. More than 64 place boundary candidates in a zone gives `limited`. These cases never add location matches.
- Follow `next` as `after` on the same inside query until `next` is null. A page can be empty when many points fall outside the region. Restart if the boundary version changes. Each call checks up to 512 indexed points in record ID order. Mixed search considers up to 60 matching points before ranking. `coverage.locations` reports `limited` when the scan stopped early. Check pending and failed indexing counts separately.

## Geometry and matching limits

Coordinates are two numbers in **longitude, latitude** order. Longitudes are between −180 and 180, latitudes between −90 and 90. The server rejects out-of-range values and never swaps axes. A reversed pair within both ranges cannot be detected automatically. Each ring needs at least four positions including an identical closing position. The outer boundary counts as inside. Inner rings exclude holes and their edges. Intersections, nested holes, a longitude span of 180 degrees or more, over 16 rings or over 512 total positions are unsupported. The calculation uses straight edges in longitude and latitude. Use local areas away from the antimeridian and poles.

Names match complete token sequences with normalized case and Chinese bigrams. Short names under three non-Han characters or two Han characters cannot expand a region. Include at most 20 names of up to 80 characters each, counting the private place name. Keep private geometry under 32,768 serialized characters. Malformed local shapes remain ordinary place records and cannot supply spatial matches.
