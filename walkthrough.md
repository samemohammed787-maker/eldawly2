# Security Summary

A comprehensive security and cross-account isolation audit was completed across customer tracking, live support chat, WebSocket rooms, authentication/session lifecycles, browser storage/caches, and custom-order workflows.

## Reviewed Files

- `server.ts` (Support REST endpoints, RFC-6455 WebSocket upgrade & broadcast hub, OTP session token verification)
- `src/lib/support-api.ts` (Unified customer/admin support HTTP & WebSocket client)
- `src/lib/app-context.tsx` (Account session restoration, Firebase/OTP account switching, logout, and account deletion)
- `src/lib/platform.ts` (Multi-tier cache, idempotency guard, and persistent outbox queue)
- `src/lib/firebase.ts` (Admin user directory caching & Firestore query/subscription helpers)
- `src/screens/Tracking.tsx`, `src/screens/Support.tsx`, `src/screens/Account.tsx`, `src/screens/AdminDashboard.tsx`, `src/screens/Auth.tsx`
- `src/screens/OrderAnywhere.tsx`, `src/screens/Home.tsx`, `src/screens/Cart.tsx`, `src/screens/Orders.tsx`, `src/screens/CourierDashboard.tsx`
- `firestore.rules`, `firebase-blueprint.json`, `src/lib/excel.ts`

## Issues Resolved

1. **Cross-Account Order Tracking & Realtime Subscription Isolation**
   - **Issue**: `TrackingScreen` previously permitted fallback display if an order record lacked `user_id` and applied realtime Firestore/Supabase payload updates without verifying strict ownership against the active `user.uid`.
   - **Fix**: Enforced strict `candidate.user_id === user.uid` checks on initial load and inside both realtime subscription handlers, and synchronously reset order, courier, route, and error state whenever `orderId` or `user.uid` changes.

2. **Customer-Mode vs. Admin-Mode Support & Live Chat Scope Separation**
   - **Issue**: When the admin email signed into the main customer app (`/support` or `/account`), backend support endpoints and WebSocket broadcasts evaluated `actor.role === 'admin'` unconditionally, allowing customer views to receive admin-scoped tickets or messages, and `createTicket` lacked a conflict rejection if an ID collided across users.
   - **Fix**: Added explicit `scope=admin` gating across `GET /api/support/tickets`, `GET /api/support/tickets/:ticketId/messages`, `POST /api/support/tickets/:ticketId/messages`, `PATCH /api/support/tickets/:ticketId`, and WebSocket `{ type: 'auth', token, scope }` frames. Customer routes now always restrict actors to `ticket.userId === actor.uid`, and `createTicket` rejects cross-user ID collisions with HTTP `409 Conflict`. `SupportScreen` and `AccountScreen` synchronously clear all ticket, chat, composer, and unread-badge state on `uid` transitions and defensively filter records by `userId === uid`.

3. **Account Switch Token, PII Cache & Phone Prefill Hygiene**
   - **Issue**: Sensitive admin user directory records cached via `PlatformCache` could persist into `localStorage`, stale OTP session tokens or prefill phone values could linger briefly across account switches, and outbox/admin cache keys were not invalidated upon sign-out.
   - **Fix**: Added `l1Only: true` for `admin:users_list` so customer PII remains strictly in RAM, cleared in-memory OTP session tokens synchronously at the start of Google/Apple sign-in and logout/deletion flows, cleared `PREFILL_PHONE_KEY` on unauthenticated state restoration and when backing out of phone entry, and added `MessageQueue.clearTopic` / `clear` + `PlatformCache.invalidatePrefix('admin:')` on sign-out and account deletion.

4. **Prior Hardening Preserved**
   - Session-token verification across all staff/admin RPCs (`p_session_token`), strict Firestore order total & delivery state-machine enforcement (`firestore.rules`), promo lookup restrictions, safe media/telephone URI sanitization (`SafeImage`, `sanitizeTelHref`), and spreadsheet formula neutralization (`src/lib/excel.ts`).

## Safeguards Verified

- Dependency security check (`npm audit --omit=dev --json`): **0 production runtime advisories**.
- TypeScript static typecheck (`npx tsc --noEmit`) & full production Vite bundle (`compile_applet`): **Passed with 0 errors**.
- Codebase linter (`lint_applet`): **Passed with 0 errors**.
- Compiled CSS utility audit (`Home.tsx`, `OrderAnywhere.tsx`, `Cart.tsx`): **Verified all spacing classes compile in Tailwind CSS v3 and fixed desktop floating bar spacing**.

---

## PoC Verification

| Check | Test Scenario | Outcome |
| :--- | :--- | :--- |
| Unauthenticated Support Access | Request `GET /api/support/tickets` or `GET /api/support/tickets?scope=admin` without credentials | Rejected with HTTP `401 Unauthorized` |
| Cross-User Ticket ID Collision | Customer B calls `POST /api/support/tickets` reusing Customer A's `ticketId` | Blocked with HTTP `409 Conflict` |
| Customer-UI Admin Scope Leak | Admin token queries `/api/support/tickets` or connects WS without `scope=admin` | Restricted strictly to `ticket.userId === actor.uid` and `senderRole: 'customer'` |
| Cross-Account Order Tracking | User B opens `/tracking` with User A's `orderId` or missing `user_id` | Blocked (`هذا الطلب غير تابع لهذا الحساب`) and realtime listeners ignore mismatched `user_id` |
| Account Switch & Sign-Out State | Logout or switch Google / Apple / OTP user accounts | Sync reset of `uid`-scoped caches, OTP memory tokens, prefill phone, tickets, and cart/addresses |
| Custom "Order Anywhere" Validation | Submit `orderType: 'custom'` order with place name, place address, requested items, and delivery address | Distance-based fee computed accurately; adheres to `firestore.rules` `isValidOrder` schema and renders on Tracking, Orders, Courier, and Admin views |
| Production Build & Runtime Health | Verify live HTTP endpoints (`/`, `/api/health`, `/api/otp/status`, `/logo.jpeg`, `/icon.svg`, `/favicon.ico`) | All return expected HTTP `200` and strict `401` on protected endpoints |
