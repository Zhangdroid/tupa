import { identityCluster } from './entity-cluster';
import { timelineHistory, multiZoneHistory } from './history-timeline';
import { previewDuplicates } from './duplicate-preview';
import { recheckPrincipal } from '../auth/credentials';
import { changeHints } from './sync-watch';
import { entityGraph, graphNeighborhood } from './entity-graph';
import { candidates, confirmDuplicate, revokeDuplicate } from './duplicates';
import { parseMail } from '../memory/events';
import { z } from 'zod';
import { defaultCatalog } from '@tupa/schemas/catalog';
import { json, session } from '../api/request';
import { digest, id, Failure, requireThat, type Principal } from '../core/platform';
import { Records } from './records';
import { list, page } from './query';
import { kind, recordEnvelope, type CloudRecord } from '@tupa/schemas';
import type { Context } from 'hono';
import { followLook } from '../sharing/looks';
import { parseImport } from '@tupa/schemas/import';
import type { CloudApp } from '../api/types';
import type { Platform } from '../core/platform';

export function recordRoutes(app: CloudApp, platform: Platform) {
  const db = platform.db;
  // App and personal tokens can be revoked while preparing a page.
  // These routes include both direct requests and in-process MCP tool calls.
  for (const path of ['/v1/records/*', '/v1/search', '/v1/timeline', '/v1/sync']) {
    app.use(path, async (c, next) => {
      await next();
      const p = c.get('principal');
      // The shared-zone middleware handles members and guests.
      if (!p.guest && p.scope !== 'session' && c.res.ok) await recheckPrincipal(platform, p);
    });
  }
  // A failed import or batch can have committed a prefix. A wake only prompts
  // the zone to recheck its durable change feed, never an optimistic response.
  app.use('*', async (c, next) => {
    try {
      await next();
    } finally {
      if (
        ['POST', 'PATCH', 'DELETE'].includes(c.req.method) &&
        /^(?:\/mcp|\/v1\/(?:records|entities|restore|import|sync)(?:\/.*)?)$/.test(c.req.path)
      ) {
        changeHints(db).wake(c.get('principal').zoneId);
      }
    }
  });
  const object = z.record(z.string(), z.unknown());
  const records = (p: Principal) => new Records(db, p, platform.catalog);
  /** Someone in a trip may look different from their account now. */
  const seen = async (c: Context, record: CloudRecord) => {
    if (record.type === 'tupa.participant')
      await followLook(platform, (c.get('principal') as Principal).user);
    return record;
  };
  const catalog = platform.catalog ?? defaultCatalog;
  app.get('/v1/schemas', (c) => c.json({ types: catalog.types, schemaVersion: 1 }));
  app.get('/v1/schemas/:type', (c) => {
    const schema = catalog.describe(c.req.param('type'));
    requireThat(schema, 404, 'schema_not_found');
    return c.json(schema);
  });
  for (const path of ['/v1/records', '/v1/timeline', '/v1/search']) {
    app.get(path, async (c) => c.json(await list(records(c.get('principal')), c.req.query())));
  }
  app.post('/v1/timeline/history', async (c) => {
    requireThat(Object.keys(c.req.queries()).length === 0);
    return c.json(await multiZoneHistory(platform, c.get('principal'), await json(c)));
  });
  app.get('/v1/timeline/history', async (c) => {
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    return c.json(await timelineHistory(platform, c.get('principal'), c.req.query()));
  });
  app.get('/v1/entities/:id/cluster', async (c) => {
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    return c.json(
      await identityCluster(platform, c.get('principal'), c.req.param('id'), c.req.query()),
    );
  });
  app.get('/v1/entities/:id/graph', async (c) => {
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    return c.json(
      await graphNeighborhood(platform, c.get('principal'), c.req.param('id'), c.req.query()),
    );
  });
  for (const view of ['identity', 'relations', 'timeline'] as const) {
    app.get(`/v1/entities/:id/${view}` as const, async (c) =>
      c.json(
        await entityGraph(platform, c.get('principal'), view, c.req.param('id'), c.req.query()),
      ),
    );
  }
  app.post('/v1/entities/duplicates/preview', async (c) => {
    requireThat(!Object.keys(c.req.query()).length);
    return c.json(await previewDuplicates(platform, c.get('principal'), await json(c)));
  });
  app.get('/v1/entities/:id/duplicates', async (c) =>
    c.json(await candidates(records(c.get('principal')), c.req.param('id'), c.req.query())),
  );
  app.post('/v1/entities/:id/duplicates', async (c) =>
    c.json(await confirmDuplicate(records(c.get('principal')), c.req.param('id'), await json(c))),
  );
  app.delete('/v1/entities/:id/duplicates/:otherId', async (c) =>
    c.json(
      await revokeDuplicate(records(c.get('principal')), c.req.param('id'), c.req.param('otherId')),
    ),
  );
  app.get('/v1/records/connector-target', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    const { source, type } = z
      .strictObject({ source: z.string().regex(/^connector:v1:[a-f0-9]{64}$/), type: kind })
      .parse(c.req.query());
    const [row] = await db.all<{ op: string; doc: string }>(
      'SELECT op,doc FROM records WHERE zone=? AND type=? AND source=?',
      p.zoneId,
      type,
      source,
    );
    requireThat(row, 404, 'connector_target_not_found');
    return c.json({ record: recordEnvelope.parse(JSON.parse(row.doc)), op: row.op });
  });
  app.get('/v1/records/:id', async (c) =>
    c.json(await records(c.get('principal')).require(c.req.param('id'))),
  );
  app.post('/v1/records', async (c) => {
    const { payload, ...input } = object.parse(await json(c));
    const made = await records(c.get('principal')).mutate(
      { id: id(), op: id(), ...input, patch: payload },
      'create',
    );
    return c.json(await seen(c, made), 201);
  });
  app.patch('/v1/records/:id', async (c) =>
    c.json(
      await seen(
        c,
        await records(c.get('principal')).mutate(
          { op: id(), ...object.parse(await json(c)), id: c.req.param('id') },
          'edit',
        ),
      ),
    ),
  );
  app.delete('/v1/records/:id', async (c) =>
    c.json(
      await records(c.get('principal')).mutate(
        { id: c.req.param('id'), deleted: true, op: id() },
        'edit',
      ),
    ),
  );
  app.get('/v1/records/:id/history', async (c) =>
    c.json({
      items: await records(c.get('principal')).history(
        c.req.param('id'),
        page.parse(c.req.query('offset')),
      ),
    }),
  );
  app.post('/v1/records/:id/restore', async (c) => {
    const r = records(c.get('principal')),
      key = c.req.param('id');
    const { seq } = z.object({ seq: page }).parse(await json(c));
    if (r.who.app) await r.require(key);
    const [past] = await db.all<{ doc: string }>(
      'SELECT doc FROM changes WHERE zone=? AND id=? AND seq=?',
      r.zone,
      key,
      seq,
    );
    requireThat(past, 404, 'version_not_found');
    const before = await r.require(key),
      patch = object.parse(JSON.parse(past.doc).payload);
    return c.json(
      await r.mutate(
        {
          id: key,
          op: id(),
          patch,
          unset: Object.keys(before.payload).filter((k) => !Object.hasOwn(patch, k)),
          deleted: false,
        },
        'edit',
      ),
    );
  });
  app.get('/v1/records/:id/related', async (c) =>
    c.json({ items: await records(c.get('principal')).related(c.req.param('id')) }),
  );
  app.post('/v1/restore', async (c) => {
    const p = c.get('principal');
    session(p);
    const { record } = object.parse(await json(c));
    return c.json(await records(p).restore(record));
  });
  app.post('/v1/import', async (c) => {
    const r = records(c.get('principal'));
    const { format, content } = z
      .object({
        format: z.enum(['markdown', 'json', 'ics', 'vcard', 'eml']),
        content: z.string().max(256000),
      })
      .parse(await json(c));
    let parsed;
    try {
      parsed = format === 'eml' ? await parseMail(content) : parseImport(format, content);
    } catch {
      throw new Failure(422, 'invalid_import');
    }
    requireThat(parsed.length <= 10, 413, 'split_import');
    const items = [];
    for (const row of parsed) {
      const source = row.source ?? format + ':' + (await digest(JSON.stringify(row.payload)));
      const [found] = await db.all<{ id: string }>(
        'SELECT id FROM records WHERE zone=? AND type=? AND source=?',
        r.zone,
        row.type,
        source,
      );
      items.push(
        found
          ? await r.require(found.id)
          : await r.mutate(
              { id: id(), op: id(), type: row.type, source, patch: row.payload },
              'create',
            ),
      );
    }
    return c.json({ items });
  });
}
