# Customer Module-only update — 23 November 2026

This update starts from `SwiftDrop-main 2.zip` supplied by the team. No Admin, Merchant, Courier, Dispatcher, shared Pricing, authentication, or deployment source files were changed.

## What changed

1. **Google Places (New) address selection** is now available on both pickup and delivery addresses in **Customer > Send a parcel**. When an address is selected, the existing customer address fields fill automatically and a Google map preview shows the place. The text fields remain editable because some Sri Lankan addresses are incomplete in Google Places.
2. **Manual address entry still works** when Google Maps is not configured, the request fails, or the user prefers manual entry.
3. **Pricing remains server-owned**. The shared backend Google Routes + Admin tariff service is reused without changing its endpoints or rates. The customer review page explicitly identifies when the backend returned district fallback pricing (`distanceKm === null`).
4. **Price-change protection**. If the saved booking price differs from the previewed quote, the UI requires a second, explicit confirmation of the updated amount. This protects customers if Admin publishes a new tariff during the booking review.
5. **Help & Support pricing FAQ** now describes the actual shared pricing logic rather than the old district-only model.
6. **Customer Playwright tests** cover Google Places address parsing and the booking quote/confirmation flow with mocked services.

## Enable Google address search (optional)

The backend already has the server-side Google Routes API integration using `GOOGLE_MAPS_API_KEY`. Do **not** put that unrestricted server key in the frontend.

Create a **separate** Google Maps browser key with **HTTP referrer restrictions** and API restrictions allowing the **Maps JavaScript API**, **Places API (New)** and **Geocoding API** (the map pin turns a clicked point into an address, and a typed address into a pin). Enable billing in the relevant Google Cloud project. The browser key is intentionally sent to Google from the browser and is *not* a secret: limit its allowed referrers (e.g. `http://localhost:5173/*` in development) and restrict its allowed APIs.

Create `frontend/.env.local` locally (do not commit it) and add:

```
VITE_GOOGLE_MAPS_BROWSER_KEY=YOUR_RESTRICTED_BROWSER_KEY
```

Restart Vite (`npm run dev`). The existing backend can still be configured with:

```
GOOGLE_MAPS_API_KEY=YOUR_SERVER_ONLY_ROUTES_API_KEY
```

**Important:** These are two different use cases. The browser key provides interactive Google address search and map previews; the server key lets the shared backend calculate road distance for the fee. The customer never sends a price, route distance, or unchecked coordinates to the backend. Selecting an address fills the existing `street`, `city`, `district`, and `postalCode` fields; the backend still independently resolves and validates the route.

Google Places may return a province but not a district for some Sri Lankan addresses. Customers must then fill the correct district manually before estimating. Not all map pins correspond to a deliverable street address.

## How to verify

From `frontend/`:

```
npm ci
npm run build
npx playwright test e2e/customer-location.spec.ts e2e/customer-booking.spec.ts
```

**Manual checks with a real backend and test accounts:**

- Test a Google-selected pickup and destination in Sri Lanka; confirm the address fields show the intended street, city, district, and postal code.
- Check the **road distance** and displayed **LKR price breakdown** against the estimate response in browser DevTools, and verify the result uses the Admin-published tariff.
- Confirm booking; verify the saved `delivery.estimated_fee` matches the price shown at confirmation.
- If the Admin changes the tariff between quote and booking, verify the customer sees **Confirm updated price** before confirmation.
- With the Maps browser key absent, verify that manual addresses and booking still work.
- With the server Routes key absent or unavailable, verify the customer sees the district-based fallback notice.
- Verify customer privacy, delivery history, tracking, cancellations, PDF receipts and support using the existing team integration environment.

### Integration/testing limits

Automated browser tests mock the identity and delivery APIs. Real Google Maps billing, external authentication, PostgreSQL, live courier/dispatcher status changes, notification delivery, and the full application build must also be tested in your team's environment. This update **does not** modify the shared Admin pricing rules, backend price logic, existing DB schema, or existing API contracts.

**Scope:** Only `frontend/src/features/customer/**` and new customer-specific Playwright specifications under `frontend/e2e/customer-*.spec.ts` were changed.

## Applying to an existing Git branch

Use the separate `SwiftDrop_Customer_Only_Changed_Files_2026-11-23.zip` to copy only the scoped changes into a *new* branch based on the latest `main`. Do not replace the repository with the full ZIP, and review `git diff` before creating a Pull Request. This update makes no changes to other modules.


## Additional Customer-only reliability fixes — 23 November 2026

- On the review screen, an already-saved **PENDING** booking can now be **cancelled** before editing. If the saved price differs from the estimate, the user can explicitly decline the new price and cancel the pending booking instead of leaving it behind.
- If confirmation succeeds on the server but its HTTP response is lost, the Customer Module checks the saved delivery status and shows the confirmed result rather than creating a duplicate booking.
- If booking creation loses its response, the interface reminds customers to check **My deliveries** before trying again. **The backend does not currently offer an idempotency key** for creation, so automatic duplicate-proof retry is not possible with a frontend-only change.
- The Google map preview is hidden if a customer manually edits the selected address, so an outdated pin is not presented as the final booking address.
- Rapid Google address selections no longer allow a slower, older place-detail request to overwrite the newer selection.
- Cleared stale delivery-list errors after a successful reload.
- Added Customer-only Playwright regression cases for cancelled repricing, lost confirmation acknowledgments and district fallback messages.

### Google API configuration — not a source-code bug

**Your backend key must come from Google Cloud or the teammate managing Google Cloud. This ZIP cannot supply it.** It is separate from the Customer Module UI code.

On macOS, configure it in **the shell that actually launches the backend**:

```bash
export GOOGLE_MAPS_API_KEY='YOUR_SERVER_ONLY_ROUTES_API_KEY'
./mvnw spring-boot:run
```

Or put this in the existing, Git-ignored `backend/src/main/resources/application-local.properties`:

```properties
swiftdrop.maps.google.api-key=YOUR_SERVER_ONLY_ROUTES_API_KEY
```

The backend's `application.properties` already imports `application-local.properties` and maps `${GOOGLE_MAPS_API_KEY:}` to the Google Routes setting; **don't edit the shared committed application.properties**. You must restart Spring Boot after changing the key. Test with real, full street/city/district addresses and an API key with Routes API enabled, billing, and server-appropriate API restrictions. A missing/invalid key (or unrouteable address) makes the shared backend deliberately use the district fallback rate. You can check the backend logs for the reason, but do not share the key itself.

For optional Google Places search and map preview in the **Customer frontend**, put a **different, HTTP-referrer-restricted** key in the Git-ignored `frontend/.env.local`:

```properties
VITE_GOOGLE_MAPS_BROWSER_KEY=YOUR_RESTRICTED_BROWSER_KEY
```

Restart Vite afterwards. Maps JavaScript API, Places API (New) and Geocoding API must be enabled for that key. **Never share or commit real keys**.

### Limitations

These changes are isolated to Customer Module UI and Customer-only browser tests. They do not change Admin, Merchant, Courier, Dispatcher, shared tariff or Google Routes implementation. Complete end-to-end verification requires running your own services and real credentials. If a server saves a delivery but loses the **create** response, the frontend cannot know its new ID; check My deliveries before retrying.

## Additional Customer-only review and fixes — 1 December 2026

Review basis: the uploaded `SwiftDrop_Full_Project_Customer_Bugfixes_2026-11-23(1).zip` (a 23 November source snapshot). This review does not claim that the ZIP is identical to today's GitHub `main`.

Customer-only updates:

- **Invalid quote/NaN guard:** The Customer booking page now checks that the server quote contains a finite non-negative road distance (or an explicit `null` fallback), finite amounts, a matching fee breakdown, and the route strings. Unexpected responses cause an error **before booking**, not an unusable `NaN km` or confirmation screen. This is defensive UI validation, not a fix to the shared Google Routes API implementation.
- **Booking details confirmation:** A lost confirmation/cancellation HTTP response now triggers a read-back from the customer's own delivery before the UI reports failure. This reduces duplicate action confusion.
- **Safer live refresh:** Booking-detail polling cannot overwrite a just-confirmed or cancelled status with an in-flight older response. Opening a different booking resets the detail component to prevent showing another delivery's data.
- **Location failures:** Google Places `gmp-requesterror` now offers a useful browser-key/billing diagnostic and manual address fallback. Event listeners are cleaned up on unmount. Google Places event usage was checked against Google documentation.
- **Customer dashboard/history:** Cancelled deliveries are represented in the status chart; failed filtered delivery-list requests no longer show stale rows as if they matched the filter.
- **Tests:** Added isolated Node.js quote-validation tests and Playwright browser regression cases for malformed quotes and interrupted confirmation.

To run fast, dependency-free tests (requires Node 22 or later):

```
cd frontend
node --experimental-strip-types --test e2e/customer-quote-validation.node.test.mjs
```

To run the full frontend build and browser tests **on your Mac after installing dependencies**:

```
cd frontend
npm ci
npm run build
npx playwright test e2e/customer-location.spec.ts e2e/customer-booking.spec.ts
```

Important limits: this review could not run npm/Playwright or the Spring Boot + PostgreSQL/auth integration end-to-end in the isolated environment. The shared backend Google Routes key is never bundled with source code. The API key visible in the earlier group-chat screenshot should be rotated/restricted by the team's Google Cloud owner, and the replacement should be configured locally rather than pasted into a file that will be committed. No Admin, Merchant, Courier, Dispatcher, shared Pricing, or migration files were edited.
