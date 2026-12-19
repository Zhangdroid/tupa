// The MCP server definition. A fresh instance serves each request; it holds no
// state, so the Worker can run anywhere and scale to zero.

import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/server';
import {
  AdditionsSchema,
  DEFAULT_CONFIG,
  ExpensesSchema,
  TripSchema,
  type DeploymentConfig,
} from '@tupa/core';

import { CARD_URI, cardHtml } from './card/card';
import { ImportResultSchema, addExpenses, addToTrip, importTrip } from './tools';

export function serverInfo(config: DeploymentConfig) {
  return { name: 'tupa', title: config.appName, version: '0.1.0', websiteUrl: config.linkOrigin };
}

function instructions(app: string): string {
  return `${app} is a travel app that keeps the user's trips and trip expenses on their own devices.
These tools never save anything themselves. Each one checks what you send and returns a link; the user opens it to preview the import in ${app} and saves it there.
- import_trip: a new trip, planned in this chat or elsewhere. Partly planned is fine: put things that have no day yet (such as "whale watching" or "the zoo") in ideas, and mark undecided plans on a day with status "maybe". Leave out the dates if they are not decided.
- add_to_trip: bookings, plans or ideas for a trip the user already has in ${app}, such as booking confirmations. Items with a date go on that day; items without one become ideas.
- add_expenses: money spent on a trip, such as receipts the user photographs or forwards. Read the receipt yourself and send the merchant, date, total, currency, tax, tip and lines, plus who paid and how it is split if the user says so.
Call a tool only when the user asks to put something into ${app}, or agrees when you offer. Use only details you have from the user; leave out anything you do not know rather than guessing. Times are local wall-clock times with IANA time zones.
After a call, show the user the link (the card has an "Open in ${app}" button too). If a tool returns an error, fix the fields it names and call it again.`;
}

// The tools only build a link, so they are read-only and safe to retry.
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** Metadata on each tool: the card, plus ChatGPT's status lines while it runs. */
function toolMeta(invoking: string, invoked: string) {
  return {
    ui: { resourceUri: CARD_URI },
    // ChatGPT reads ui.resourceUri; this alias serves its older clients.
    'openai/outputTemplate': CARD_URI,
    'openai/toolInvocation/invoking': invoking,
    'openai/toolInvocation/invoked': invoked,
  };
}

/**
 * Metadata on the card. It has no network access at all and only talks to
 * its host. ChatGPT also needs the app's domain and the domains the card may
 * open; it reads those from its own keys. Claude derives the card's sandbox
 * domain itself and rejects any other ui.domain, so that key stays unset.
 */
function cardMeta(config: DeploymentConfig) {
  return {
    ui: { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: false },
    'openai/widgetDomain': config.linkOrigin,
    'openai/widgetCSP': {
      connect_domains: [],
      resource_domains: [],
      redirect_domains: [config.linkOrigin],
    },
    'openai/widgetDescription': `Shows what will be imported into ${config.appName}, with a button that opens it in the app. The user still has to open it; nothing is saved yet.`,
  };
}

export function createServer(config: DeploymentConfig = DEFAULT_CONFIG): McpServer {
  const app = config.appName;
  const server = new McpServer(serverInfo(config), { instructions: instructions(app) });
  // The SDK checks tool input against the same schemas before calling a handler.
  const options = { config, validated: true };

  registerAppTool(
    server,
    'import_trip',
    {
      title: `Import a trip to ${app}`,
      description: `Send a new trip to ${app}, the user's travel app. Use it when the user asks to save, send or import an itinerary to ${app}. Pass everything known: each day with its items in order, ideas without a day, confirmation codes, addresses, local times, time zones and prices. Returns a link that opens the trip in ${app} for the user to review and save.`,
      inputSchema: TripSchema,
      outputSchema: ImportResultSchema,
      annotations: { title: `Import a trip to ${app}`, ...annotations },
      _meta: toolMeta(`Preparing your trip for ${app}…`, `Trip ready to open in ${app}`),
    },
    (args) => importTrip(args, options),
  );

  registerAppTool(
    server,
    'add_to_trip',
    {
      title: `Add plans or bookings to a ${app} trip`,
      description: `Add bookings, plans or ideas to a trip the user already has in ${app}, the user's travel app. Use it for confirmations of flights, stays, trains, car rentals, tickets and restaurant reservations that the user shares or asks you to add, and for single plans or ideas. Name the trip in trip.title when you know it. Returns a link that opens ${app}, which merges the items into that trip after the user reviews them and updates items it already has instead of duplicating them.`,
      inputSchema: AdditionsSchema,
      outputSchema: ImportResultSchema,
      annotations: { title: `Add plans or bookings to a ${app} trip`, ...annotations },
      _meta: toolMeta(`Preparing items for ${app}…`, `Items ready to open in ${app}`),
    },
    (args) => addToTrip(args, options),
  );

  registerAppTool(
    server,
    'add_expenses',
    {
      title: `Add expenses to a ${app} trip`,
      description: `Add trip expenses to ${app}, the user's travel app, for example from receipt photos the user shares with you. Read each receipt and pass one expense per receipt: title, merchant, total in major units with its currency, date and time, category, tax, tip and the receipt lines. Add who paid and how it is split only if the user says so. Returns a link that opens ${app}, which adds the expenses to the trip after the user reviews them and skips any it already has.`,
      inputSchema: ExpensesSchema,
      outputSchema: ImportResultSchema,
      annotations: { title: `Add expenses to a ${app} trip`, ...annotations },
      _meta: toolMeta(`Preparing expenses for ${app}…`, `Expenses ready to open in ${app}`),
    },
    (args) => addExpenses(args, options),
  );

  const html = cardHtml(config);
  registerAppResource(
    server,
    `${app} import card`,
    CARD_URI,
    { description: `Shows what will be imported, with a button that opens ${app}.` },
    () => ({
      contents: [
        { uri: CARD_URI, mimeType: RESOURCE_MIME_TYPE, text: html, _meta: cardMeta(config) },
      ],
    }),
  );

  return server;
}
