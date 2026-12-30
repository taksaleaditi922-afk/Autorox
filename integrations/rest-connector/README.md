# REST connector: pull bookings from any app with a REST API

Use this for booking apps you **can't change**: a third-party product, or an existing Node.js, FastAPI, Laravel or Django app with its own API. Tell GarageBabu where the bookings are, how to log in, how the pages work and which field is which. It then pulls every 30 minutes, just like the [standard feed](../booking-feed/README.md).

**What it covers in v1:** REST APIs that return JSON over HTTPS, with no login, a bearer token, an API-key header or a username and password.

**Not in v1:** GraphQL, SOAP/XML, webhooks (the app pushing to us), and logins that send you to the other app's sign-in page (3-legged OAuth2).

## Setting up a connection

**Where:** open **Settings → Integrations → Add connection → Any REST API**. Seeing connections needs the *Settings view* permission. Adding, changing, testing or syncing them needs *Settings edit*, which workshop Admins have by default. Platform staff can do the same for any workshop from **Platform → workshop → Connections**: seeing needs *workshops view*, changing needs *workshops edit*.

1. **Request:** the bookings URL, plus any fixed query parameters, such as `status=confirmed`.
2. **Login:** pick `none`, `bearer` (token), `header` (a header name such as `X-API-Key`, plus its value) or `basic` (username and password). Secrets are stored encrypted, and only their last 4 characters are shown afterwards.
3. **Records:** where the list of bookings sits in the response. Leave it empty if the response is itself a list. Otherwise give the path, e.g. `data` or `data.items`.
4. **Pages:** how to get the next page (see below).
5. **Changed since:** the query parameter the app uses to return only recent changes, and which field holds the "last changed" time.
6. **Fields:** match the app's fields to GarageBabu's.
7. Click **Preview**. GarageBabu fetches one page and shows the raw records next to the result. It flags records missing a required field: id, status, customer name or phone, plus the last-changed time when "changed since" is set. During a sync, such records are counted as failed and reported in Settings, never dropped silently.
8. Click **Save**. The first pull starts. By default it brings in everything; you can pick a start date instead.

## Settings reference

Below is the same configuration as JSON, for reference and for the GarageBabu team.

```json
{
  "type": "rest",
  "url": "https://api.example.com/v1/bookings",
  "auth": { "type": "header", "headerName": "X-API-Key" },
  "query": { "status": "all" },
  "records": { "path": "data" },
  "pagination": { "type": "page", "pageParam": "page", "sizeParam": "limit", "size": 100, "startPage": 1, "totalPagesPath": "meta.last_page" },
  "incremental": { "param": "updated_after", "format": "iso", "cursorFrom": "field" },
  "timezone": "Asia/Kolkata",
  "mapping": { "id": "id", "status": "state", "modifiedAt": "updated_at", "customer.name": "customer.full_name", "customer.phone": "customer.mobile" },
  "statusMap": { "booked": "new", "accepted": "confirmed", "done": "completed", "cancelled": "cancelled" }
}
```

The secret itself (token, key value or password) is never part of this JSON. It is entered separately and stored encrypted.

### Pages

| `pagination.type` | Use when the app… | Settings |
|---|---|---|
| `none` | returns everything in one response | — |
| `page` | takes `?page=2&per_page=100` | `pageParam`, `sizeParam`, `size`, `startPage` (0 or 1). Optional `totalPagesPath` (e.g. `meta.total_pages`) or `totalPagesHeader` (e.g. `X-Total-Pages`) |
| `offset` | takes `?offset=200&limit=100` | `offsetParam`, `limitParam`, `size` |
| `cursor` | returns a token for the next page | `cursorParam` (the query parameter), `cursorPath` (where the token is in the response, e.g. `meta.next_cursor`) |
| `nextUrl` | returns the full URL of the next page | `nextUrlPath` (e.g. `links.next`). A `Link: <…>; rel="next"` header is used when this is empty |

GarageBabu stops when a page comes back empty, when a page is smaller than `size`, at the last page, or when there is no next cursor or URL. It reads at most 200 pages in one sync. A bigger first pull continues from where it stopped at the next sync, and the "changed since" time only moves forward once a whole run has finished.

### Changed since

| Setting | Meaning |
|---|---|
| `incremental.param` | The query parameter that limits results to recent changes, e.g. `updated_after`, `modified_since` or `since`. Leave it empty if the app has none; then every sync reads everything, which is fine for small apps |
| `incremental.format` | `iso` (`2026-12-01T00:00:00Z`), `unix` (seconds) or `unix_ms` |
| `incremental.cursorFrom` | `field`: the next pull starts from the largest `modifiedAt` seen, and this is the usual choice. `response`: the app hands back its own value (give `responsePath`) |

GarageBabu asks from one second before the last pull's time, so a booking changed in that same second isn't missed. Repeats are harmless, because bookings are matched by id.

### Fields

Mapping keys are GarageBabu's fields. Values say where to find each one in the app's record.

| GarageBabu field | Required |
|---|---|
| `id` | **yes** |
| `status` | **yes**. Translate the app's words with `statusMap` |
| `modifiedAt` | **yes** when "changed since" is set |
| `customer.name` / `customer.phone` | **at least one** |
| `number`, `createdAt`, `url`, `booking.dateTime`, `booking.mode`, `customer.email`, `customer.address`, `customer.city`, `customer.state`, `customer.pincode`, `location.address`, `location.details`, `location.lat`, `location.lng`, `vehicle.registrationNumber`, `vehicle.make`, `vehicle.model`, `vehicle.fuelType`, `vehicle.year`, `vehicle.label`, `totals.total`, `totals.currency`, `payment.method`, `payment.paid`, `note` | no |
| `items` | no. See below |

**How to point at a value:**

| Write | Means |
|---|---|
| `"customer.mobile"` | Follow the dots: `record.customer.mobile` |
| `"services.0.title"` | First element of a list |
| `"meta[key=car_reg].value"` | In the list `meta`, the element whose `key` is `car_reg`, then its `value` |
| `{ "first": ["mobile", "customer.phone"] }` | The first of these that isn't empty |
| `{ "join": ["first_name", "last_name"], "sep": " " }` | Join several values |
| `{ "split": "service_name", "sep": " - ", "index": 1 }` | Split a value at a piece of text and take one part. `"Oil change - Honda - City"` with index 1 gives `Honda`. `sep` is plain text, not a pattern: one text or a list of up to 5 (e.g. `[" - ", " – "]`), each 1–10 characters. A space in `sep` matches any run of spaces |
| `{ "const": "INR" }` | A fixed value |
| `{ "template": "https://app.example.com/bookings/{id}" }` | Build text from other fields of the record |

**Items:** a list inside each record.

```json
"items": { "path": "services", "fields": { "name": "title", "qty": "quantity", "total": "price", "category": "type" } }
```

**Times without an offset** (`"2026-12-31 10:30:00"`) are read in the connection's `timezone`, which defaults to `Asia/Kolkata`. Numbers are read as Unix time: seconds, or milliseconds when the number is that large.

## Examples

### A Node.js app

The app answers `GET /api/bookings?cursor=…&updatedSince=…` with:

```json
{ "data": [ { "_id": "65a1…", "state": "BOOKED", "updatedAt": "2026-12-29T04:35:00.000Z",
    "client": { "firstName": "Anita", "lastName": "Shah", "phone": "+919800000002" },
    "car": { "plate": "MH04CD5678", "brand": "Hyundai", "model": "i20" },
    "slotStart": 1798873200000, "services": [ { "label": "AC gas top-up", "amount": 1299 } ], "grandTotal": 1299 } ],
  "nextCursor": "eyJpZCI6…" }
```

```json
{
  "type": "rest",
  "url": "https://bookings.example.com/api/bookings",
  "auth": { "type": "bearer" },
  "records": { "path": "data" },
  "pagination": { "type": "cursor", "cursorParam": "cursor", "cursorPath": "nextCursor" },
  "incremental": { "param": "updatedSince", "format": "iso", "cursorFrom": "field" },
  "mapping": {
    "id": "_id",
    "status": "state",
    "modifiedAt": "updatedAt",
    "booking.dateTime": "slotStart",
    "customer.name": { "join": ["client.firstName", "client.lastName"], "sep": " " },
    "customer.phone": "client.phone",
    "vehicle.registrationNumber": "car.plate",
    "vehicle.make": "car.brand",
    "vehicle.model": "car.model",
    "items": { "path": "services", "fields": { "name": "label", "total": "amount" } },
    "totals.total": "grandTotal"
  },
  "statusMap": { "BOOKED": "new", "CONFIRMED": "confirmed", "DONE": "completed", "CANCELLED": "cancelled" }
}
```

### A FastAPI app

The app answers `GET /v1/appointments?offset=0&limit=100&modified_after=…` with a plain list:

```json
[ { "appointment_id": 812, "status": "confirmed", "modified_on": "2026-12-29 10:05:00",
    "customer_name": "Suresh Patil", "customer_mobile": "9800000005", "vehicle_no": "MH43GH3456",
    "vehicle": "Mahindra XUV700 Diesel", "scheduled_for": "2027-01-03 12:00:00", "service": "Wheel alignment", "amount": "899.00" } ]
```

```json
{
  "type": "rest",
  "url": "https://garage-api.example.com/v1/appointments",
  "auth": { "type": "header", "headerName": "X-API-Key" },
  "records": { "path": "" },
  "pagination": { "type": "offset", "offsetParam": "offset", "limitParam": "limit", "size": 100 },
  "incremental": { "param": "modified_after", "format": "iso", "cursorFrom": "field" },
  "timezone": "Asia/Kolkata",
  "mapping": {
    "id": "appointment_id",
    "status": "status",
    "modifiedAt": "modified_on",
    "booking.dateTime": "scheduled_for",
    "customer.name": "customer_name",
    "customer.phone": "customer_mobile",
    "vehicle.registrationNumber": "vehicle_no",
    "vehicle.label": "vehicle",
    "items": { "path": "", "fields": { "name": "service", "total": "amount" } },
    "totals.total": "amount"
  }
}
```

`"path": ""` for items means the record itself is the single item. `"899.00"` is read as the number 899.

## Safety on GarageBabu's side

Workshop admins can type any URL here, so GarageBabu protects itself:

- HTTPS only, and redirects are not followed.
- Addresses inside private networks or on the server itself are refused (checked after the name is looked up).
- Each request has 15 seconds to answer, and each page can be at most 8 MB.
- At most 200 pages are read in one sync.
- Progress is saved page by page, and overlapping syncs are prevented.
- Every change to a connection is recorded in the audit log, without its secrets.

## When something goes wrong

| Message in Settings | What to check |
|---|---|
| "Check the login" | The token or key is wrong or expired (401/403). Enter it again |
| "Couldn't find the bookings list" | **Records path**. Open Preview and look at the raw response |
| "Bookings have no id / status / changed time" | The **Fields** mapping. Missing required fields are highlighted in Preview |
| "Too slow" or "Too big" | Ask the app for fewer per page (`size`), or use "changed since" |
| Same booking appears twice | Two different records share one id, or the `id` mapping points at something that isn't unique |
