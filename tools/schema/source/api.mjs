// What the API answers: events, errors, and the OpenAPI description of both servers.
import { readFileSync } from "node:fs";
import { hosts, keyPrefix, name, port, product } from "../names.mjs";
import { activityFields, widgetFields } from "./activity.mjs";
import { list, object, openChoice, root, text, whole } from "./parts.mjs";

/** conformance/differences.yaml, which is YAML of the plainest kind: `{ limits: { local, cloud }, differences: { name: text } }`. */
export function differences() {
  const found = { limits: {}, differences: {} };
  let part, server;
  for (const line of readFileSync(new URL("../../../conformance/differences.yaml", import.meta.url), "utf8").split("\n")) {
    const [, spaces, key, value] = /^( *(?:- )?)(\w+): *(.*)$/.exec(line) ?? [];
    if (!key) continue;
    if (!spaces) part = key;
    else if (part === "differences") found.differences[key] = JSON.parse(value);
    else if (!value) found.limits[server = key] = {};
    else found.limits[server][key] = Number(value);
  }
  return found;
}

// `required: true` here only says that null never stands for "left out": the servers leave out what they do not have.
const word = (description, more) => text(description, { required: true, ...more });
const stamp = (description) => word(description, { format: "date-time" });
const yes = (description) => ({ description, type: "boolean" });
const count = (description) => whole(description, { required: true });
const id = (what) => word(`The id of ${what}.`);

// Events ------------------------------------------------------------------------------------------------------------------

const message = (type, description, fields, { more } = {}) => object(description, { type: { description, const: type }, ...fields, ...more }, { required: ["type", ...Object.keys(fields)] });
const happened = (type, description, fields = {}, of = { activity: id("the card") }) => {
  const { required, properties, ...rest } = message(type, description, {
    ...of, ...fields, event_id: word("Different for each event. One event can arrive twice, so skip an id you have seen."), at: stamp("When it happened."),
  });
  return { ...rest, required, properties: { ...properties, device: word("From the cloud only: the Mac where it happened.") } };
};
const EVENTS = [
  happened("action", "The user pressed a button of a widget.", { action: id("the button") }, { widget: id("the widget") }),
  happened("action", "The user pressed a button of a card.", { action: id("the button") }),
  happened("dismiss", "The user ended the card."),
  happened("expired", "The time in ttl ran out."),
  happened("ended", "The card ended in any other way, such as by a request of yours."),
  message("hello", "The stream is open. Always the first message.", { stream: word("The id of this stream, for the header Inkbead-Hold."), api: count("The version of the API.") }, {
    more: { event_id: word("From the cloud only: where to go on from when the stream is lost before its first event.") },
  }),
  message("devices", "From the cloud only: the key may reach other Macs now. A stream hears one Mac, so ask for the list again and open one for each new Mac.", {}),
  message("reset", "The stream cannot go on from the event you named. Events may be missing, so ask for your cards again.", {}),
];
const types = [...new Set(EVENTS.map(({ properties }) => properties.type.const))];

export const event = root("event", "Event", {
  description: "What happened to a card of yours: the data of one message of GET /events, or the body of a callback.",
  type: "object",
  required: ["type"],
  properties: { type: { description: "What happened. More kinds may come, so skip one you do not know." } },
  anyOf: [...EVENTS, {
    description: "An event of a newer app.", type: "object",
    properties: { type: { description: "What happened.", type: "string", not: { enum: types }, errorMessage: `must be ${types.join(", ")} or a newer kind`, deprecationMessage: "Not a known event.", "x-code": "hint" } },
  }],
  examples: [
    { type: "action", activity: "agent-42", action: "allow", event_id: "evt_01JFK2", at: "2026-12-21T19:30:00Z" },
    { type: "action", widget: "servers", action: "restart", event_id: "evt_01JFK5", at: "2026-12-21T19:30:30Z" },
    { type: "ended", activity: "export", event_id: "evt_01JFK9", at: "2026-12-21T19:31:00Z", device: "mac_studio" },
    { type: "hello", stream: "s_9c41", api: 1, event_id: "evt_01JFK1" },
  ],
});

// Errors ------------------------------------------------------------------------------------------------------------------

const newer = (what) => `Not a known ${what}.`;
const errorFields = {
  code: openChoice("What went wrong, for a program. More codes may come.", {
    invalid_json: "The body is not a JSON object.",
    unauthorised: "The token or key is missing, wrong or revoked.",
    licence_required: "The trial of the app has ended.",
    forbidden: "Not allowed. reason says why.",
    not_found: "No live card of yours has this id, or there is no such address.",
    payload_too_large: "The body has more than limit bytes.",
    invalid_field: "A field is wrong. field says which.",
    no_delivery_route: "A button has no url, and nothing listens for its press.",
    rate_limited: "Too many requests. Wait as many seconds as the header Retry-After says.",
    too_many_live: "Too many cards at a time. Waiting does not help: end one.",
    allowance_exhausted: "This month's pushes are used up. From the cloud only.",
    refused: "The Mac refused the card. From the cloud only.",
    internal: "Something went wrong on the server's side.",
  }, "hint", newer("code")),
  field: word("The field that is wrong, such as actions[1].label."),
  message: word("What went wrong, for a person."),
  limit: count("The most that is allowed, where the error is about a limit."),
  reason: openChoice("With the code forbidden: why. More reasons may come.", {
    scope: "The key does not have the permission.",
    device: "The key cannot reach this Mac.",
    source_capped: "This kind of sender may not do it.",
    origin: "The request came from a web page.",
    host: "The header Host names another server.",
    owner_only: "Only the app's own command may do it.",
    revoked: "The user revoked this sender.",
    signature: "The signature of the webhook is missing, wrong or too old.",
  }, "hint", newer("reason")),
};
// Unlike what somebody writes, an answer never has null here.
for (const name of ["code", "reason"]) {
  const [known] = errorFields[name].anyOf;
  known.enum.pop();
  known.enumDescriptions.pop();
}

export const error = root("error", "Error", object("The body of every refusal, on the Mac and in the cloud.", {
  error: object("What went wrong.", {
    ...errorFields,
    errors: list("Every wrong field, when there are several.", object("One wrong field.", errorFields, { required: ["code", "message"] }), { required: true }),
    resets_at: stamp("With allowance_exhausted: when the next month begins."),
  }, { required: ["code", "message"] }),
}, {
  required: ["error"],
  examples: [{ error: { code: "invalid_field", field: "actions[1].label", message: "label must be 1 to 24 characters", limit: 24 } }],
}));

// OpenAPI -----------------------------------------------------------------------------------------------------------------

const at = (part, name) => ({ $ref: `#/components/${part}/${name}` });
const schema = (name) => at("schemas", name);
const json = (schema, more) => ({ "application/json": { schema, ...more } });
const body = (schema, examples) => ({ required: true, content: json(schema, examples && { examples: Object.fromEntries(Object.entries(examples).map(([name, value]) => [name, { value }])) }) });
const says = (description, schema, headers) => ({ description, headers: { "Inkbead-Api": at("headers", "Api"), ...headers }, ...(schema && { content: json(schema) }) });

const REFUSALS = {
  400: ["NotJSON", "The body is not a JSON object."],
  401: ["Unauthorised", "The token or key is missing, wrong or revoked."],
  402: ["LicenceRequired", "On the Mac: the trial has ended and there is no licence."],
  403: ["Forbidden", "Not allowed. `reason` says why: on the Mac also when a web page asks (`origin`), in the cloud when the key lacks the permission (`scope`) or cannot reach the Mac (`device`)."],
  404: ["NotFound", "Nothing of yours has this id. What another sender has is not found either."],
  413: ["TooLarge", "The body is too large. `limit` says how many bytes are allowed."],
  422: ["Invalid", "A field is wrong: `field` names it, and `errors` lists them all when there are several. Or a button has no `url` and nobody listens for its press (`no_delivery_route`)."],
  429: ["TooMany", "`rate_limited`: wait as many seconds as `Retry-After` says. `too_many_live`: end a card first, and do not try again before. `allowance_exhausted`, in the cloud: this month's pushes are used up."],
};
const refusals = (...statuses) => Object.fromEntries(statuses.map((status) => [status, at("responses", REFUSALS[status][0])]));

const LOCAL = `http://127.0.0.1:${port}/api`, CLOUD = `https://${hosts.api}`;
const onMac = { servers: [{ url: LOCAL, description: "Only the app on the Mac." }], security: [{ localToken: [] }] };
const inCloud = { servers: [{ url: CLOUD, description: "Only the cloud." }], security: [{ cloudKey: [] }] };
const query = (name, description, schema) => ({ name, in: "query", description, schema });
const header = (name, description) => ({ name, in: "header", description, schema: { type: "string" } });
const params = (...names) => names.map((name) => at("parameters", name));
const PERMISSION = (which) => `A cloud key needs the permission ${which}.`;

const { limits, differences: differ } = differences();
const LIMITS = {
  payload_bytes: "Bytes in one request", live_per_source: "Cards at a time", streams_per_source: "Open event streams", requests_per_second: "Requests a second", creates_per_minute: "New cards a minute",
};

const description = `Put a card into the notch of a Mac, change it, end it, and hear which button was pressed.

Two servers take the same requests. The app answers programs on its own Mac. The cloud answers from anywhere, and hands everything on to the Macs of an account.

- **On the Mac**, the user finds the token in Settings > API. A program of the same user needs none on the Unix socket, \`~/Library/Application Support/${product}/${name}.sock\`: \`curl --unix-socket <socket> http://localhost/api/activities\`. The app also has routes for its own command there. They can change at any time and are not described here.
- **In the cloud**, a key comes from the dashboard. A webhook address needs no account.

Fields, codes, events and templates may be added at any time, so skip what you do not know. A change that breaks something gets a new version number, which \`GET /health\` and the header \`Inkbead-Api\` say.

## Limits

| For each sender | On the Mac | In the cloud |
|---|---|---|
${Object.entries(limits.local).map(([key, value]) => `| ${LIMITS[key] ?? key} | ${value} | ${limits.cloud[key]} |`).join("\n")}

## Where the two differ

${Object.values(differ).map((text) => `- ${text}`).join("\n")}`;

const card = { title: "Export", progress: 0.64, status: "Rendering" };
const approval = {
  id: "agent-42", template: "approval", title: "Agent", subtitle: "Wants to run", detail: "npm test", state: "needs_action",
  actions: [{ id: "deny", label: "Deny" }, { id: "allow", label: "Allow once" }],
};
const field = (file, name) => ({ $ref: `./${file}.schema.json#/properties/${name}` });
const delivered = says("Taken. 200 whether it was shown at once or waits for the Mac, because the sender did its part.", schema("Delivery"));
const deliver = {
  tags: ["Webhooks"],
  description: "For services that can only call an address. The user makes the address in Settings > Cloud, and chooses what it takes: a card, or anything a service sends, for a recipe or plugin to read. A card may be 8 KB, anything else 256 KB.\n\nWithout the switch \"May alert\" a high priority becomes normal. Without \"Allow buttons\" a card with buttons is refused.",
  requestBody: { description: "A card, or whatever the service sends.", content: { ...json(schema("Activity"), { example: card }), "*/*": { schema: {} } } },
  responses: { 200: delivered, ...refusals(400, 401, 403, 413, 422, 429) },
};

export const openapi = {
  openapi: "3.1.0",
  info: { title: `${product} API`, version: "1", description, license: { name: "MIT", identifier: "MIT" } },
  servers: [{ url: LOCAL, description: "The app on this Mac" }, { url: CLOUD, description: "The cloud" }],
  security: [{ localToken: [] }, { cloudKey: [] }],
  tags: [
    { name: "Cards", description: "What is on the island." },
    { name: "Events", description: "What the user did." },
    { name: "Home", description: "Widgets on Home. On the Mac only." },
    { name: "Webhooks", description: "Addresses for services that can only post." },
    { name: "About", description: "Who you are and what you may do." },
  ],
  paths: {
    "/activities": {
      post: {
        operationId: "push", tags: ["Cards"], summary: "Show a card",
        description: `Shows a card, or replaces the one with the same \`id\`: what you leave out goes back to its default. To change some fields only, use PATCH. ${PERMISSION("Push")}`,
        parameters: params("Strict", "Device", "IdempotencyKey", "Hold"),
        requestBody: body(schema("Activity"), { progress: card, approval }),
        responses: {
          200: says("The card as the app stored it.", schema("Written")),
          202: says("From the cloud: no Mac is online. The card waits up to 24 hours, unless its `ttl` ends before.", schema("Written")),
          ...refusals(400, 401, 402, 403, 413, 422, 429),
        },
      },
      get: {
        operationId: "list", tags: ["Cards"], summary: "List your cards",
        description: `Your live cards, the newest first. You never see another sender's. ${PERMISSION("Read")}`,
        parameters: params("Device"),
        responses: { 200: says("Your cards.", schema("Cards")), ...refusals(401, 403, 429) },
      },
    },
    "/activities/{id}": {
      parameters: params("Id"),
      get: {
        operationId: "get", tags: ["Cards"], summary: "One card", description: PERMISSION("Read"), parameters: params("Device"),
        responses: { 200: says("The card.", schema("Card")), ...refusals(401, 403, 404, 429) },
      },
      patch: {
        operationId: "update", tags: ["Cards"], summary: "Change a card",
        description: `Changes the fields you send and keeps the rest. \`null\` puts a field back to its default. The whole card has to be right afterwards. ${PERMISSION("Push")}`,
        parameters: params("Strict", "Device", "IdempotencyKey", "Hold"),
        requestBody: body(schema("Patch"), { progress: { progress: 0.9, value: "90%" }, "take a field away": { detail: null } }),
        responses: {
          200: says("The whole card after the change.", schema("Written")),
          202: says("From the cloud: no Mac is online. The change waits. The answer has only `id`, `warnings` and `results`, because the cloud keeps no cards.", schema("Waiting")),
          ...refusals(400, 401, 402, 403, 404, 413, 422, 429),
        },
      },
      delete: {
        operationId: "end", tags: ["Cards"], summary: "End a card",
        description: `The card shows a tick or a cross for a moment and goes. Ending it again within 60 seconds is no error. ${PERMISSION("Push")}`,
        parameters: params("State", "Device"),
        responses: { 200: says("Ended.", schema("Done")), 202: says("From the cloud: no Mac is online. The end waits.", schema("Done")), ...refusals(401, 403, 404, 422, 429) },
      },
    },
    "/events": {
      get: {
        operationId: "events", tags: ["Events"], summary: "Hear what the user did",
        description: `A stream that stays open. Each message is one Event, and the first is always \`hello\`. A comment, \`: ping\`, comes every 30 seconds.\n\nOn the Mac, open it before you push a card with buttons: the app refuses buttons that nobody listens for. When the connection breaks, open it again with the last \`event_id\` as \`Last-Event-ID\` and nothing is lost. The cloud gives one with \`hello\` too.\n\nIn the cloud one stream is for one Mac, so give \`device\` when your key reaches several. An event \`devices\` says that it may reach other Macs now: ask \`GET /devices\` again. The cloud closes a stream on which nothing happened for 5 minutes: open it again in the same way. A WebSocket on the same address stays open. It gets the same events, one in each message, and answers the text \`ping\` with \`pong\`. ${PERMISSION("Actions")}`,
        parameters: params("Activity", "Types", "LastEventID", "LastEvent", "Device"),
        responses: {
          200: {
            description: "The stream. The `data` of each message is one Event.", headers: { "Inkbead-Api": at("headers", "Api") },
            content: { "text/event-stream": { schema: { type: "string" }, example: `event: hello\ndata: {"type":"hello","stream":"s_9c41","api":1,"event_id":"evt_01JFK1"}\n\nid: evt_01JFK2\nevent: action\ndata: ${JSON.stringify(event.examples[0])}\n\n` } },
          },
          101: { description: "From the cloud: the WebSocket is open." },
          ...refusals(401, 403, 422, 429),
        },
      },
    },
    "/widgets": {
      servers: onMac.servers,
      get: {
        operationId: "listWidgets", tags: ["Home"], summary: "List your widgets", security: onMac.security,
        description: "Every widget you offered, whether the user has placed it or not.",
        responses: { 200: says("Your widgets.", object("Your widgets.", { widgets: list("Each widget.", schema("Widget"), { required: true }) }, { required: ["widgets"] })), ...refusals(401, 403) },
      },
      put: {
        operationId: "setWidgetByBody", tags: ["Home"], summary: "Offer a widget, with its id in the body", security: onMac.security,
        description: "The same as `PUT /widgets/{id}`, with the `id` beside the other fields.",
        parameters: params("Strict"),
        requestBody: body(schema("Widget")),
        responses: { 200: says("The widget as the app stored it.", schema("WrittenWidget")), ...refusals(400, 401, 402, 403, 413, 422, 429) },
      },
      delete: {
        operationId: "removeWidgets", tags: ["Home"], summary: "Take all your widgets back", security: onMac.security, description: "None is there any more, on Home or in the list.",
        responses: { 200: says("Gone, or there were none.", schema("Done")), ...refusals(401, 403) },
      },
    },
    "/widgets/{id}": {
      servers: onMac.servers,
      parameters: params("Id"),
      get: {
        operationId: "getWidget", tags: ["Home"], summary: "One widget", security: onMac.security, description: "As the app stored it.",
        responses: { 200: says("The widget.", schema("Widget")), ...refusals(401, 403, 404) },
      },
      put: {
        operationId: "setWidget", tags: ["Home"], summary: "Offer a widget, or change it", security: onMac.security,
        description: "The widget appears in the list of widgets, and on Home once the user has placed it: a sender cannot put itself there. It stays until you take it back. Sending the same id again replaces all of it. At most 10 for each sender.",
        parameters: params("Strict"),
        requestBody: body(schema("Widget")),
        responses: { 200: says("The widget as the app stored it.", schema("WrittenWidget")), ...refusals(400, 401, 402, 403, 413, 422, 429) },
      },
      delete: {
        operationId: "removeWidget", tags: ["Home"], summary: "Take a widget back", security: onMac.security, description: "It goes from Home and from the list of widgets.",
        responses: { 200: says("Gone.", schema("Done")), ...refusals(401, 403, 404) },
      },
    },
    "/hooks/{plugin}": {
      servers: onMac.servers,
      parameters: [{ name: "plugin", in: "path", required: true, description: "The id of the plugin, such as example.build-status.", schema: { type: "string" } }],
      post: {
        operationId: "deliverLocally", tags: ["Webhooks"], summary: "Hand a webhook to a plugin on this Mac", security: onMac.security,
        description: "The plugin gets the body and headers as if the service had sent them through the cloud, so a webhook can be tried without one. It checks a signature here too: send the headers of the service with the body.",
        requestBody: { description: "What the service would send.", required: true, content: json({}) },
        responses: { 200: says("The plugin has it, or had it before.", schema("Done")), ...refusals(400, 401, 402, 403), 404: says("No plugin of this id takes webhooks now.", schema("Error")), ...refusals(413, 429) },
      },
    },
    "/h/{secret}": {
      servers: [{ url: `https://${hosts.ingress}`, description: "The address for webhooks." }],
      parameters: [{ name: "secret", in: "path", required: true, description: `The secret of the webhook. It starts with ${keyPrefix}wh_. Whoever has the address can post, so keep it to yourself.`, schema: { type: "string" } }],
      post: { operationId: "deliver", summary: "Post to a webhook address", security: [], ...deliver },
    },
    "/h": {
      servers: [{ url: `https://${hosts.ingress}`, description: "The address for webhooks." }],
      post: { operationId: "deliverWithHeader", summary: "Post to a webhook, with the secret in a header", security: [{ webhookSecret: [] }], ...deliver, description: "The same as `/h/{secret}`, for services that can set a header. Better where you have the choice, because addresses end up in logs." },
    },
    "/health": {
      get: {
        operationId: "health", tags: ["About"], summary: "Who you are and what you may send",
        description: "Without a token it only says that the server is there. With one it also says as whom you send, and what this server can draw and takes.",
        security: [{}, { localToken: [] }, { cloudKey: [] }],
        responses: { 200: says("The server is there.", schema("Health")), ...refusals(401, 403) },
      },
    },
    "/sources": {
      servers: onMac.servers,
      get: {
        operationId: "sources", tags: ["About"], summary: "What the user set for you", security: onMac.security,
        description: "Your own entry in Settings > Sources: whether the user muted you, and how many cards you have.",
        responses: { 200: says("Your entry.", object("Your entry.", { sources: list("One entry, yours.", schema("SourceRecord"), { required: true }) }, { required: ["sources"] })), ...refusals(401, 403) },
      },
    },
    "/devices": {
      servers: inCloud.servers,
      get: {
        operationId: "devices", tags: ["About"], summary: "The Macs your key reaches", security: inCloud.security, description: "Any key may ask.",
        responses: { 200: says("The Macs.", object("The Macs.", { devices: list("Each Mac.", schema("Device"), { required: true }) }, { required: ["devices"] })), ...refusals(401, 429) },
      },
    },
  },
  webhooks: {
    callback: {
      post: {
        operationId: "callback", tags: ["Events"], summary: "The cloud calls you",
        description: "For a key or a webhook with a callback address. The cloud posts every press of a button, and every card that the user dismissed or that ran out of time. It is signed as Standard Webhooks says: the header `webhook-signature` has `v1,` and the HMAC-SHA256, in base64, of the id, the timestamp and the body with a dot between them. The key is what follows `whsec_` in the callback secret, which is base64 too. Refuse a timestamp older than five minutes.\n\nAnswer with any 2xx within 5 seconds. Otherwise the cloud tries twice more, after 8 and 12 seconds. It gives up on an address that failed for 20 events in a row, until somebody switches it on again in the dashboard.",
        security: [],
        parameters: [
          { ...header("webhook-id", "The id of the event. The same for each try."), required: true },
          { ...header("webhook-timestamp", "When it was sent, in seconds since 1970."), required: true },
          { ...header("webhook-signature", "One signature, or two with a space between while the secret is being changed."), required: true },
        ],
        requestBody: body(schema("Event"), { action: { ...event.examples[0], device: "mac_studio" } }),
        responses: { "2XX": { description: "You have it." } },
      },
    },
  },
  components: {
    securitySchemes: {
      localToken: { type: "http", scheme: "bearer", description: `The token of the app, ${keyPrefix}local_…, from Settings > API. It works on that Mac only.` },
      cloudKey: { type: "http", scheme: "bearer", description: `A key from the dashboard. ${keyPrefix}live_… reaches Macs, ${keyPrefix}test_… only the preview in the dashboard.` },
      webhookSecret: { type: "http", scheme: "bearer", description: `The secret of a webhook, ${keyPrefix}wh_….` },
    },
    headers: { Api: { description: "The version of the API.", schema: { type: "integer", const: 1 } }, RetryAfter: { description: "Seconds to wait. Only with `rate_limited` and `allowance_exhausted`.", schema: { type: "integer" } } },
    parameters: {
      Id: { name: "id", in: "path", required: true, description: "The id you gave it.", schema: { type: "string", pattern: activityFields.id.pattern } },
      Strict: query("strict", "`1` refuses with a 422 what would otherwise be a warning, such as a field name with a slip. For while you are writing.", { type: "string", enum: ["1"] }),
      State: query("state", "How it ended. `none` takes it away with no tick or cross.", { type: "string", enum: ["done", "failed", "none"], default: "done" }),
      Device: query("device", "In the cloud only: the id or name of one Mac. All of them unless you say otherwise.", { type: "string" }),
      Activity: query("activity", "Only events of this card.", { type: "string" }),
      Types: query("types", "Only these events, with commas between, such as `action,dismiss`. In the cloud `devices` has to be named too, or you do not hear of a new Mac.", { type: "string" }),
      LastEvent: query("last_event_id", "In the cloud only: the same as the header `Last-Event-ID`, for a client that cannot set headers.", { type: "string" }),
      LastEventID: header("Last-Event-ID", "The last event you saw. You get those that came after it, as long as they are kept: 10 minutes on the Mac, 24 hours in the cloud, and at most 100. Otherwise the first event is `reset`."),
      IdempotencyKey: header("Idempotency-Key", "Any text of yours for this one push. For 10 minutes the same text gets the first answer again and changes nothing, so a push can safely be tried twice."),
      Hold: header("Inkbead-Hold", "On the Mac only: the id of a stream, from its `hello`. The card ends when that stream has been closed for 10 seconds, so none stays behind when your program dies."),
    },
    responses: Object.fromEntries(Object.entries(REFUSALS).map(([status, [name, what]]) => [name, says(what, schema("Error"), status === "429" && { "Retry-After": at("headers", "RetryAfter") })])),
    schemas: {
      Activity: { $ref: "./activity.schema.json" },
      Widget: { $ref: "./widget.schema.json" },
      Event: { $ref: "./event.schema.json" },
      Error: { $ref: "./error.schema.json" },
      Patch: {
        description: "The fields to change. null puts a field back to its default.", type: "object",
        properties: Object.fromEntries(Object.keys(activityFields).filter((name) => !["id", "source", "created_at", "updated_at"].includes(name)).map((name) => [name, field("activity", name)])),
      },
      Card: {
        description: "A card as the app stored it: what you sent, what the app filled in, and who you are.",
        allOf: [schema("Activity"), {
          type: "object", required: ["id", "title", "state", "template", "source", "created_at", "updated_at"],
          properties: { source: schema("Source"), created_at: stamp("When the card was made."), updated_at: stamp("When it last changed."), device: word("From the cloud, in a list: the Mac that shows it.") },
        }],
      },
      Written: { description: "The card, and what the server has to say about your request.", allOf: [schema("Card"), schema("Remarks")] },
      WrittenWidget: { description: "The widget, and what the app has to say about your request.", allOf: [schema("Widget"), object("Remarks.", { warnings: list("What the app skipped or replaced. Empty when all is well.", schema("Warning"), { required: true }) }, { required: ["warnings"] })] },
      Waiting: { description: "What the cloud knows of a change that waits.", allOf: [object("The card.", { id: id("the card") }, { required: ["id"] }), schema("Remarks")] },
      Remarks: object("What the server has to say about your request.", {
        warnings: list("What the app skipped or replaced. Empty when all is well.", schema("Warning"), { required: true }),
        suppressed: yes("true when the user dismissed this card. What you send is kept but not shown, until you end the card or send nothing for 15 minutes."),
        results: list("From the cloud only: what happened on each Mac.", schema("Result"), { required: true }),
      }, { required: ["warnings"] }),
      Warning: object("Something the app skipped or replaced.", {
        code: openChoice("What it is about. More codes may come.", {
          unknown_field: "A field nobody knows. Often a slip.", ignored_field: "A field that means nothing here, or a value that is not known.", unknown_template: "Drawn as status.",
          unknown_block: "Its fallback text is drawn, or nothing.", unknown_icon: "The template's own icon is drawn.", image_skipped: "An image that a rule keeps from being loaded: a link sent it, the user has not switched pictures on for this sender, or it is a fifth address in one run of a card.",
          newer_schema: "The card is for a newer app.",
        }, "hint", newer("warning")),
        field: word("The field it is about."), message: word("In words."),
      }, { required: ["code"] }),
      Result: object("What happened on one Mac.", {
        device: word("The name of the Mac."),
        status: { description: "delivered; queued, because the Mac is away; dropped, because it is away and may not keep cards; failed, with the error; offline, in a list.", type: "string" },
        error: { ...error.properties.error, description: "Why it failed.", required: ["code"] },
      }, { required: ["device", "status"] }),
      Cards: object("Your cards.", { activities: list("Each card.", schema("Card"), { required: true }), results: list("From the cloud only: which Macs answered.", schema("Result"), { required: true }) }, { required: ["activities"] }),
      Done: object("It worked.", { ok: { description: "true.", const: true }, results: list("From the cloud only: what happened on each Mac.", schema("Result"), { required: true }) }, { required: ["ok"] }),
      Delivery: object("What became of a delivery.", {
        ok: { description: "true.", const: true },
        status: word("sent, queued while the Mac is away, or dropped."),
        id: id("the card. Only for a webhook that takes cards"),
        warnings: list("What the cloud skipped or replaced. Only for a webhook that takes cards.", schema("Warning"), { required: true }),
        code: word("allowance_exhausted when this month's pushes are used up. Still a 200: a service that sees errors stops sending."),
        resets_at: stamp("With allowance_exhausted: when the next month begins."),
      }, { required: ["status"] }),
      Source: object("Who sent it. The app sets this and shows it on the card.", {
        id: word("The sender, such as cli, token:default or plugin:example.weather."), kind: word("What kind of sender: cli, token, plugin, recipe, script, cloud_key, webhook, url_app, automation or builtin."), name: word("The name the user sees."),
      }, { required: ["id", "kind", "name"] }),
      SourceRecord: object("One sender.", { source: schema("Source"), muted: yes("true when the user muted it."), live: count("Its cards right now.") }, { required: ["source", "muted", "live"] }),
      Device: object("One Mac.", {
        id: word("Its id for ever."), slug: word("Its name in requests. The user can change it."), name: word("Its name for people."), online: yes("true while it is connected."),
        agreement_key: { description: "Its public X25519 key in base64, or null for the preview.", type: ["string", "null"] },
      }, { required: ["id", "slug", "name", "online", "agreement_key"] }),
      Health: object("What the server says about itself, and with a token about you.", {
        ok: { description: "true.", const: true }, api: count("The version of the API."), version: word("The version of the app. Only from a Mac."), source: schema("Source"),
        schema: count("The newest version of the card, v, that it knows."), templates: list("The templates it can draw.", { type: "string" }, { required: true }), blocks: list("The blocks it can draw.", { type: "string" }, { required: true }),
        limits: object("The limits for you.", Object.fromEntries(Object.entries(LIMITS).map(([key, what]) => [key, count(`${what}.`)])), { required: Object.keys(LIMITS) }),
      }, { required: ["ok", "api"] }),
    },
  },
};
