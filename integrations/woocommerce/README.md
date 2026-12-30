# Connect a WooCommerce booking site (GoCarClinic and others)

Many car-service booking sites run on WordPress with WooCommerce, where each booking is a WooCommerce order. GarageBabu reads those orders through WooCommerce's built-in REST API (v3) using a **read-only key**. Nothing is installed on the site.

This is the standard way outside tools such as Zapier, ShipStation and accounting software connect to WooCommerce shops.

## What you need

- WooCommerce 3.5 or newer, served over HTTPS.
- **Settings → Permalinks** set to anything except "Plain".
- An administrator or shop manager login for the site.

## Connect

In GarageBabu, open **Settings → Integrations → Add connection → WooCommerce**. This needs the *Settings edit* permission, which workshop Admins have by default. Platform staff with *workshops edit* can do it for any workshop from the workshop's page in **Platform**. Enter the shop address (e.g. `https://gocarclinic.com`), then use one of the two options below.

### Option 1: "Connect" button (easiest)

1. Click **Connect**. You're taken to the shop's own WooCommerce page asking whether **GarageBabu** may have **Read** access.
2. Log in if asked, then click **Approve**.
3. WooCommerce creates the key and sends it straight to GarageBabu, and you're brought back to GarageBabu. Nobody copies or sees the key.

### Option 2: Create the key yourself

1. On the shop, open **WooCommerce → Settings → Advanced → REST API → Add key**.
2. Fill in:
   - **Description:** GarageBabu
   - **User:** a shop manager or admin account. A dedicated "GarageBabu" user makes it easy to spot in logs.
   - **Permissions:** **Read**
3. Click **Generate API key**. Copy the **Consumer key** and **Consumer secret**; WooCommerce shows them only once.
4. Paste both into GarageBabu, then click **Test** and **Save**.

The first pull brings in all past bookings, unless you pick a start date. After that, GarageBabu checks every 30 minutes for new and changed orders.

## What comes across

- **Orders included by default:** `processing`, `on-hold`, `completed`, `cancelled`, `refunded` and `failed`. When an order becomes `cancelled`, `refunded`, `failed` or `trash`, its ticket in GarageBabu closes.
- **Left out by default:** `pending` and `checkout-draft` orders, which are unpaid carts. An admin can add them in the connection's status list if the shop takes bookings without payment in a way that leaves orders pending.
- **Read automatically from every WooCommerce shop:**
  - **Customer:** billing name, phone, email and address.
  - **Services:** the order's items, with quantity and amount.
  - **Totals and payment:** order total, discount, tax and payment method.
  - **Also:** the customer's note, and a link to the order in WooCommerce.
- **Shop-specific fields:** the appointment time, pickup or drop, and the car usually come from checkout fields that are different on every site. They are set up under **Extra fields** on the connection. GoCarClinic's ready-made setup is below.

## GoCarClinic's ready-made setup

[gocarclinic.json](gocarclinic.json) holds these settings. In the connection, choose **Preset → GoCarClinic**.

| GarageBabu field | GoCarClinic source |
|---|---|
| Appointment time | Checkout field `billing_date_time` (e.g. `2026-12-10T13:15`), falling back to `_billing_date_time`. Both are India time |
| Pickup or drop | `billing_mode` (e.g. `pickup`) |
| Registration number | `_gcc_vehicle_reg`. Only filled when a membership is involved, so often empty. Staff add it on the ticket |
| Pickup location | `_wcfmmp_user_location` (map address), `_wcfmmp_user_location_lat` / `_lng`, `_gcc_service_address_details` (flat number, landmark) |
| Car make, fuel, model | Taken from the service name, e.g. `AC GAS TOPUP – Ford – Diesel – Fiesta Classic` gives the service "AC GAS TOPUP", make Ford, fuel Diesel, model Fiesta Classic |
| Memberships | Items named "… Membership", or products 332600, 332605 and 332607, are marked as memberships, not services. Orders that are only a membership with no appointment time are skipped |

GoCarClinic's checkout uses the map location instead of a billing address. So for most bookings only the customer's name and phone are filled.

A read-only check against the live shop on 2026-12-30 showed:
- **340 bookings:** 312 processing, 8 completed, 14 cancelled, 5 failed and 1 on hold.
- **Abandoned checkouts:** the 3 unfinished checkouts were correctly left out.
- **Fields:** every field in the table above was present in the API response.

## Security ("only for GarageBabu")

- **Read-only:** the key can read the shop but cannot change orders, products or settings. Like any WooCommerce read key, it can see the whole shop (orders, customers and products), not only bookings.
- **Storage:** GarageBabu keeps the key encrypted and only shows its last 4 characters. It talks to the shop only over HTTPS.
- **Revoke any time:** on the shop, open **WooCommerce → Settings → Advanced → REST API**, then **Revoke** the GarageBabu key. GarageBabu stops at once and shows "Check the login" in Settings.
- **Optional:** your host or firewall can also allow `/wp-json/wc/v3/` only from GarageBabu's server address.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Check the login" (401) | The key was revoked or typed wrong. Create a new Read key, or click **Connect** again. Some hosts strip the `Authorization` header; ask the host to pass it through (GoCarClinic's host already does) |
| 404 on test | Permalinks are set to "Plain". Change them to "Post name" |
| Appointment time or car is empty | The shop uses different checkout fields. Open **Preview**, find the order's `meta_data`, and set the field names under **Extra fields** |
| Old orders flood the inbox | The Bookings page opens on **Upcoming**, which shows only appointments from today on. Older ones stay in the other tabs |
