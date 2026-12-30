# GarageBabu booking feed (v1)

Use this when you build or control the booking app (Node.js, FastAPI, Laravel, Django or anything else that serves JSON). You add one read-only endpoint that lists bookings in this format. GarageBabu then connects with no field matching.

If you can't change the app, use the [REST connector](../rest-connector/README.md) instead. It maps the app's own fields.

## How GarageBabu uses it

- **First connection:** GarageBabu asks for everything (`GET <your url>?page=1&per_page=100`, then page 2, 3 … up to `totalPages`).
- **Every 30 minutes after that, and when staff press "Sync now":** it asks only for what changed since the last pull (`GET <your url>?since=<nextSince from last time>&page=1&per_page=100` …).
- **On every request:** it sends `Authorization: Bearer <key>`.

A sync reads at most 200 pages. A bigger first pull carries on from where it stopped at the next sync. The `since` time only moves forward after a complete run.

Each booking becomes a ticket in the workshop's **Bookings** page, matched by `id`. A booking missing a required field is counted as failed and reported in GarageBabu's Settings, not skipped silently. When the same `id` comes again, GarageBabu updates the existing ticket rather than creating a new one. When a booking turns `cancelled`, the ticket closes. Staff then confirm the ticket, correct the car details and turn it into a job card. Fields that staff corrected are not overwritten by later pulls.

## The request

`GET https://your-app.example.com/garagebabu/bookings`. The path is up to you.

| Query | Meaning |
|---|---|
| `since` | Optional. Return bookings whose `modifiedAt` is **at or after** this time. ISO 8601 (`2026-12-01T00:00:00+05:30`) or Unix seconds. Absent means everything |
| `page` | 1, 2, 3 … |
| `per_page` | GarageBabu asks for 100. You may cap it lower |

Sort results by `modifiedAt` ascending, then by `id`. Sorting oldest first is what lets GarageBabu pick up where it stopped.

## The response

```json
{
  "version": 1,
  "page": 1,
  "perPage": 100,
  "total": 5,
  "totalPages": 1,
  "nextSince": "2026-12-29T10:05:00+05:30",
  "bookings": [
    {
      "id": "BK-1005",
      "number": "1005",
      "status": "confirmed",
      "createdAt": "2026-12-28T15:20:00+05:30",
      "modifiedAt": "2026-12-29T10:05:00+05:30",
      "url": "https://your-app.example.com/admin/bookings/BK-1005",
      "booking": { "dateTime": "2027-01-03T12:00:00+05:30", "mode": "pickup" },
      "customer": { "name": "Suresh Patil", "phone": "9800000005", "email": "", "address": "Vashi, Navi Mumbai" },
      "location": { "address": "", "details": "", "lat": null, "lng": null },
      "vehicle": { "registrationNumber": "MH43GH3456", "make": "Mahindra", "model": "XUV700", "fuelType": "Diesel", "year": 2023 },
      "items": [ { "name": "Wheel alignment", "kind": "service", "qty": 1, "total": 899 } ],
      "totals": { "total": 899, "currency": "INR" },
      "payment": { "method": "cod", "paid": false },
      "note": ""
    }
  ]
}
```

`nextSince` is optional. It is the `modifiedAt` of the last booking on the page. Without it, GarageBabu uses the largest `modifiedAt` it read.

### Booking fields

| Field | Required | Notes |
|---|---|---|
| `id` | **yes** | Your booking id, as a string. Never changes and is never reused |
| `status` | **yes** | `new`, `confirmed`, `completed` or `cancelled`. `refunded`, `failed` and `rejected` also close the ticket. Other values are stored as they are |
| `modifiedAt` | **yes** | When anything in the booking last changed, with an offset (`+05:30` or `Z`). It must move forward on every change, cancellations included |
| `customer.name` or `customer.phone` | **at least one** | Phone is what staff call. Send it whenever you have it |
| `number` | no | The reference people see. Defaults to `id` |
| `createdAt` | no | With an offset |
| `url` | no | A link to the booking in your admin, so staff can open it from the ticket |
| `booking.dateTime` | no | Appointment start, with an offset. Bookings for today and later appear under **Upcoming** |
| `booking.mode` | no | For example `pickup`, `walk-in` or `doorstep` |
| `customer.email`, `address`, `city`, `state`, `pincode` | no | |
| `location.address`, `details`, `lat`, `lng` | no | Pickup or service location, if different from the customer's address |
| `vehicle.registrationNumber`, `make`, `model`, `fuelType`, `year`, `label` | no | Use `label` if you only have free text such as "Swift VXi petrol" |
| `items[]` | no | `name` (required in each item), `category`, `kind` (`service`, `membership` or `other`), `sku`, `qty`, `total` |
| `totals.subtotal`, `discount`, `tax`, `total`, `currency` | no | Numbers, not strings. `currency` defaults to `INR` |
| `payment.method`, `title`, `paid`, `transactionId` | no | |
| `note` | no | The customer's note |

Leave out anything you don't have. Don't send placeholder text such as "N/A".

The full schema is in [openapi.yaml](openapi.yaml).

## Rules that matter

1. **"At or after", not "after".** `since` is inclusive. The last booking of one pull comes back at the start of the next one, and that's expected.
2. **Keep cancelled bookings in the feed.** If a cancelled booking disappears from the feed, GarageBabu never learns it was cancelled.
3. **Times carry an offset.** A time without an offset is ambiguous. If you store local India time, add `+05:30`.
4. **Index `(updated_at, id)`** so the query stays fast as bookings grow.
5. **Respond within 15 seconds and under 8 MB per page.** Otherwise GarageBabu gives up and tries again at the next sync.
6. **No redirects.** Give GarageBabu the final URL.

## Security ("only for GarageBabu")

- **Key:** create a long random key (`openssl rand -hex 24`), keep it in your app's environment, and paste it into GarageBabu. Compare keys in constant time; both samples do. Answer `401` for a missing or wrong key.
- **HTTPS only:** GarageBabu refuses plain `http://`.
- **Read-only:** the endpoint only lists bookings. GarageBabu never writes back.
- **Optional IP allowlist:** also accept requests only from GarageBabu's server address (ask us for it). This is the server-to-server version of what CORS does in browsers. CORS itself doesn't apply here, because no browser is involved.
- **No caching:** send `Cache-Control: no-store`, because the response contains customer details.
- **To revoke access:** change the key in your app.

## Ready-made examples

Both serve the same 5 sample bookings. Replace the sample data function and the mapping function with your own database and fields.

| | Run |
|---|---|
| [Node.js / Express](examples/node-express/server.js) | `cd examples/node-express && npm install && GARAGEBABU_FEED_KEY=<key> node server.js`, then open port 4100 |
| [Python / FastAPI](examples/fastapi/main.py) | `cd examples/fastapi && pip install -r requirements.txt && GARAGEBABU_FEED_KEY=<key> uvicorn main:app --port 4200` |

## Check your feed before connecting

[check-feed.mjs](check-feed.mjs) pulls your feed the way GarageBabu does and lists anything that will cause trouble: missing key check, unsorted results, times without offsets, "after" instead of "at or after", and so on. It needs Node 18+ and nothing else.

```sh
read -rs GARAGEBABU_FEED_KEY && export GARAGEBABU_FEED_KEY    # paste the key; nothing is shown
node check-feed.mjs https://your-app.example.com/garagebabu/bookings
```

It ends with `READY` or `NOT READY`. Both examples above pass.

## Connect it in GarageBabu

1. In GarageBabu, open **Settings → Integrations → Add connection → GarageBabu booking feed**. This needs the *Settings edit* permission, which workshop Admins have by default. Platform staff with *workshops edit* can do the same from the workshop's page in **Platform**.
2. Paste the feed URL and the key, then click **Test**. You'll see the first few bookings as GarageBabu reads them.
3. Choose how far back the first pull goes (default: everything), then click **Save**.

The key is stored encrypted, and afterwards only its last 4 characters are shown.
