# Bringing bookings into GarageBabu

GarageBabu pulls bookings from other apps every 30 minutes, and whenever staff press **Sync now**. Each booking becomes a ticket on the workshop's **Bookings** page, where staff confirm it, correct the car details and turn it into a job card.

Pick the guide that fits the app:

| The booking app is… | Use | Work on the app's side |
|---|---|---|
| A WordPress + WooCommerce site (e.g. GoCarClinic) | [WooCommerce](woocommerce/README.md) | None. Approve a read-only key |
| An app you build or control (Node.js, FastAPI, Laravel, Django …) | [GarageBabu booking feed](booking-feed/README.md) | Add one read-only endpoint in the standard format. Samples for Express and FastAPI are included |
| Any other app with a REST/JSON API that you can't change | [REST connector](rest-connector/README.md) | None. Match its fields to ours in GarageBabu |

**Who sets up connections:** anyone with the *Settings edit* permission, which workshop Admins have by default, in **Settings → Integrations**. *Settings view* is enough to see them. Platform staff with *workshops edit* can also set them up for any workshop from **Platform**.

**Security, the same for all three:**
- Each app gives GarageBabu its own secret, read-only key, which travels only over HTTPS.
- GarageBabu stores keys encrypted and only ever shows their last 4 characters.
- To cut access, revoke the key on the app's side.
- An app can additionally accept requests only from GarageBabu's server address.

**Not supported in v1:** GraphQL, SOAP/XML, webhooks (apps pushing to GarageBabu), and sign-in-with-redirect logins (3-legged OAuth2).

**Hosting note:** GarageBabu's server sleeps when idle, so the 30-minute pull is triggered by an hPanel cron job. Until that's set up, bookings arrive whenever someone opens the Bookings page or presses **Sync now**.
