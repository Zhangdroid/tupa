"""Loopback-only, ephemeral record protocol experiment. No production data or SDK."""

from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
import secrets
import threading
import time
from urllib.parse import parse_qs, urlsplit
from uuid import UUID


ID = r'[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
CLOCK = r'[0-9]{13}-[0-9]{6}-' + ID


def uid():
    raw = bytearray((time.time_ns() // 1000000).to_bytes(6, 'big') + secrets.token_bytes(10))
    raw[6] = 112 | (raw[6] & 15)
    raw[8] = 128 | (raw[8] & 63)
    return str(UUID(bytes=bytes(raw)))


def tick(last, device):
    now = time.time_ns() // 1000000
    logical = 0
    if last and now <= int(last[:13]):
        carry, logical = divmod(int(last[14:20]) + 1, 1000000)
        now = int(last[:13]) + carry
    return f'{now:013d}-{logical:06d}-{device}'


class Failure(Exception):
    def __init__(self, status, reason):
        self.status, self.body = status, {'error': reason}


def check(valid, status=400, reason='invalid_request'):
    if not valid:
        raise Failure(status, reason)


def validate(change):
    check(isinstance(change, dict) and change.keys() <= {
        'id', 'op', 'type', 'patch', 'unset', 'clock', 'deleted', 'source',
        'expected', 'expectedOp', 'schemaVersion'})
    for field in ('id', 'op'):
        check(re.fullmatch(ID, change.get(field, '')))
    for field in ('clock', 'expected'):
        if field in change:
            check(re.fullmatch(CLOCK, change[field]))
    if 'expectedOp' in change:
        check('expected' in change and re.fullmatch(ID, change['expectedOp']))
    if 'deleted' in change:
        check(type(change['deleted']) is bool)
    check(type(change.get('schemaVersion', 1)) is int and change.get('schemaVersion', 1) == 1)
    patch, unset = change.get('patch', {}), change.get('unset', [])
    check(isinstance(patch, dict) and isinstance(unset, list))
    check(len(unset) == len(set(unset)) and not set(patch).intersection(unset))
    for key in [*patch, *unset]:
        check(isinstance(key, str) and key and key not in ('__proto__', 'prototype', 'constructor'))


class Zone:
    def __init__(self, owner):
        self.owner, self.id = owner, uid()
        self.marks = []
        self.docs, self.receipts, self.revisions, self.events = {}, {}, {}, []

    def apply(self, change, mode):
        key, op = change['id'], change['op']
        if op in self.receipts:
            request, saved = self.receipts[op]
            check(json.dumps(request, sort_keys=True) == json.dumps(change, sort_keys=True),
                  409, 'operation_conflict')
            return saved
        old = self.docs.get(key, {})
        check(mode != 'edit' or old, 404, 'record_not_found')
        check(mode != 'create' or not old, 409, 'record_exists')
        kind = old.get('type', change.get('type'))
        check(kind and kind == change.get('type', kind), 422, 'invalid_type')
        check(kind in ('tupa.note', 'tupa.event', 'tupa.task') or
              (not kind.startswith('tupa.') and '.' in kind))
        source = change.get('source', old.get('source'))
        if source is not None:
            check(not old or old.get('source') == source, 409, 'immutable_source')
            check(not any(d['id'] != key and d['type'] == kind and d.get('source') == source
                          for d in self.docs.values()), 409, 'source_exists')
        stamp = change.get('clock') or tick(old.get('updatedAt'), self.owner)
        if 'expected' in change:
            check(change['expected'] == old.get('updatedAt') and stamp > change['expected']
                  and ('expectedOp' not in change or change['expectedOp'] == self.revisions[key]),
                  409, 'revision_conflict')
        clocks = old.get('clocks', {}).copy()
        payload = old.get('payload', {}).copy()
        patch = change.get('patch', {})
        for name in [*patch, *change.get('unset', [])]:
            field = 'p:' + name
            if stamp > clocks.get(field, ''):
                clocks[field] = stamp
                if name in patch:
                    payload[name] = patch[name]
                else:
                    payload.pop(name, None)
        if kind.startswith('tupa.'):
            check(isinstance(payload.get('title'), str))
        if kind == 'tupa.note':
            check(isinstance(payload.get('content'), str))
        deleted = old.get('deleted', False)
        if 'deleted' in change and stamp > clocks.get('deleted', ''):
            clocks['deleted'] = stamp
            deleted = change['deleted']
        record = dict(id=key, zoneId=self.id, type=kind, payload=payload, schemaVersion=1,
                      createdAt=old.get('createdAt') or datetime.now(timezone.utc).isoformat(
                          timespec='milliseconds').replace('+00:00', 'Z'),
                      updatedAt=max(stamp, old.get('updatedAt', '')), updatedBy=self.owner,
                      deleted=deleted, clocks=clocks)
        if source is not None:
            record['source'] = source
        self.docs[key], self.revisions[key] = record, op
        self.receipts[op] = change, record
        self.marks.append(secrets.token_hex(16))
        self.events.append({'seq': len(self.events)+1, 'record': record})
        return record

    def push(self, ops, mode='upsert'):
        check(isinstance(ops, list) and 1 <= len(ops) <= 10)
        results = []
        try:
            for i, op in enumerate(ops):
                validate(op)
            for i, op in enumerate(ops):
                results.append(self.apply(op, mode))
        except Failure as exc:
            if mode == 'upsert':
                exc.body['failedIndex'] = i
            raise
        return results

    def position(self, proof):
        check(isinstance(proof, str) and re.fullmatch(r'[1-9][0-9]*[.][a-f0-9]{32}', proof))
        at, mark = proof.split('.')
        at = int(at)
        check(at <= len(self.marks) and self.marks[at-1] == mark, 409, 'history_changed')
        return at

    def route(self, method, path, query, data):
        def number(field, default):
            value = int(query.get(field, [default])[0])
            check(0 <= value <= 2**53-1)
            return value

        if path == 'sync' and method == 'POST':
            if 'checkpoint' in data:
                self.position(data['checkpoint'])
            return 200, {'items': self.push(data['operations'])}
        limit = number('limit', 30)
        check(1 <= limit <= 100)
        if path == 'sync' and method == 'GET':
            pos = number('cursor', 0)
            rows = self.events[pos:pos+limit]
            end = pos + len(rows)
            result = dict(items=rows, zoneId=self.id, cursor=end, hasMore=end < len(self.events))
            if 'checkpoint' in query:
                proof = query['checkpoint'][0]
                saved = 0 if proof == '1' else self.position(proof)
                at = max(saved, end if rows else 0)
                result['checkpoint'] = self.marks[at-1] if at else None
            return 200, result
        if path == 'records' and method == 'POST':
            op = dict(data)
            op.setdefault('id', uid())
            op.setdefault('op', uid())
            op['patch'] = op.pop('payload')
            return 201, self.push([op], 'create')[0]
        if path == 'records' and method == 'GET':
            deleted = query.get('deleted') == ['1']
            start = number('offset', 0)
            rows = [doc for doc in reversed(list(self.docs.values())) if doc['deleted'] == deleted]
            return 200, dict(items=rows[start:start+limit],
                             next=start+limit if start+limit < len(rows) else None)
        if path.startswith('records/'):
            key = path[len('records/'):]
            check(key in self.docs, 404, 'record_not_found')
            if method == 'GET':
                return 200, self.docs[key]
            if method in ('PATCH', 'DELETE'):
                op = {'deleted': True} if method == 'DELETE' else dict(data)
                op.setdefault('op', uid())
                op['id'] = key
                return 200, self.push([op], 'edit')[0]
        raise Failure(404, 'unsupported')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def dispatch(self, data):
        user = self.server.sessions.get(self.headers.get('Authorization'))
        check(user, 401, 'unauthorized')
        url = urlsplit(self.path)
        if url.path == '/v1/me' and self.command == 'GET':
            return 200, {'id': user}
        if url.path == '/v1/me/records' and self.command == 'GET':
            query = parse_qs(url.query)
            check(query.get('shared') == ['1'] and 'after' not in query, 404, 'unsupported')
            owned = [z for z in self.server.zones.values() if z.owner == user]
            items = [r for z in owned for r in z.docs.values()
                     if not r['deleted'] and r['type'] == query['type'][0]]
            return 200, dict(items=items, next=None, zones={},
                             latest={z.id: len(z.events) for z in owned},
                             checkpoints={z.id: z.marks[-1] for z in owned if z.marks})
        if url.path == '/v1/zones' and self.command == 'POST':
            zone = Zone(user)
            self.server.zones[zone.id] = zone
            return 201, {'id': zone.id, 'name': data['name']}
        zone = self.server.zones.get(self.headers.get('X-Zone-Id'))
        check(zone and zone.owner == user, 404, 'zone_not_found')
        check(url.path.startswith('/v1/'), 404, 'unsupported')
        return zone.route(self.command, url.path[4:], parse_qs(url.query), data)

    def handle_request(self):
        try:
            size = int(self.headers.get('Content-Length', '0'))
            check(0 <= size <= 2**20)
            data = json.loads(self.rfile.read(size)) if size else {}
            with self.server.lock:
                status, body = self.dispatch(data)
        except Failure as error:
            status, body = error.status, error.body
        except (ValueError, TypeError, KeyError, IndexError):
            status, body = 400, {'error': 'invalid_request'}
        result = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(result)))
        self.end_headers()
        self.wfile.write(result)

    do_GET = do_POST = do_PATCH = do_DELETE = handle_request


def experiment(tokens):
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    server.lock = threading.Lock()
    server.sessions = {'Bearer ' + token: uid() for token in tokens}
    server.zones = {}
    return server
