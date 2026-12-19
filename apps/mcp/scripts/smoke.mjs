// Calls a running Tupa MCP server the way an assistant would: lists the tools,
// imports a small trip, adds an expense, and reads the card. Usage:
//   pnpm dev                      # in one terminal
//   pnpm smoke [url]              # in another; defaults to the local server
import assert from 'node:assert/strict';

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:8787/mcp');
const client = new Client({ name: 'tupa-smoke', version: '1.0.0' });
const transport = new StreamableHTTPClientTransport(url);
await client.connect(transport);
console.log(`connected to ${url}, protocol ${transport.protocolVersion ?? 'unknown'}`);

const { tools } = await client.listTools();
console.log('tools:', tools.map((tool) => `${tool.name} (${tool.title})`).join(', '));
for (const tool of tools) {
  assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} is read-only`);
  assert.ok(tool._meta?.ui?.resourceUri, `${tool.name} has a card`);
}

const result = await client.callTool({
  name: 'import_trip',
  arguments: {
    title: 'San Diego 🐋',
    start: '2027-02-12',
    end: '2027-02-14',
    tz: 'America/Los_Angeles',
    days: [
      {
        date: '2027-02-12',
        items: [
          { kind: 'flight', title: 'SEA to SAN', start: '09:15', end: '11:59', number: 'AS 1290' },
          { kind: 'activity', title: 'San Diego Zoo', status: 'maybe', timeOfDay: 'afternoon' },
        ],
      },
    ],
    ideas: [{ kind: 'activity', title: 'Whale watching', timeOfDay: 'morning' }],
  },
});
assert.notEqual(result.isError, true, JSON.stringify(result.content));
console.log(result.content[0].text);
assert.match(result._meta['one.tupa/link'], /^https?:\/\/[^#\s]+#3\.[\w-]+$/);

const expenses = await client.callTool({
  name: 'add_expenses',
  arguments: {
    trip: { title: 'San Diego 🐋' },
    expenses: [
      {
        title: 'Fish tacos',
        merchant: 'Oscar’s Mexican Seafood',
        amount: 38.6,
        currency: 'USD',
        date: '2027-02-13',
        category: 'food',
        paidBy: 'Sam',
        split: [{ name: 'Sam' }, { name: 'Riley' }],
      },
    ],
  },
});
assert.notEqual(expenses.isError, true, JSON.stringify(expenses.content));
console.log(expenses.content[0].text.split('\n')[0]);

const invalid = await client.callTool({
  name: 'import_trip',
  arguments: { title: 'Broken', start: '2027-11-20', end: '2027-11-19', days: [] },
});
assert.equal(invalid.isError, true);
console.log('invalid input is rejected:', invalid.content[0].text.split('\n')[0]);

const card = await client.readResource({ uri: tools[0]._meta.ui.resourceUri });
assert.match(card.contents[0].mimeType, /^text\/html;profile=mcp-app/);
console.log(`card: ${card.contents[0].uri}, ${card.contents[0].text.length} bytes`);

await client.close();
console.log('ok');
