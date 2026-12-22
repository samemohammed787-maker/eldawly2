# Security Specification & Payload-First TDD — El Dawly

## 1. Data Invariants
1. **PII Isolation**: User profiles (`/users/{userId}`), saved addresses (`/users/{userId}/addresses/{addressId}`), notifications (`/users/{userId}/notifications/{notificationId}`), favorites (`/users/{userId}/favorites/{itemId}`), private courier records (`/couriers/{courierId}`), and portal auth mappings (`/courier_auth/{phoneKey}`, `/restaurant_auth/{emailKey}`, `/restaurant_owners/{vendorId}`) contain PII (`email`, `phone`, `address`) and are strictly restricted to the verified owner, verified matching staff user, or admin (`isAdmin()`).
2. **Verified Multi-Factor Auth Support**: `isVerifiedUser()` accepts either verified email tokens (`email_verified == true`) OR verified SMS Phone OTP tokens (`request.auth.token.phone_number` string). `isAdmin()` strictly requires a verified email token (`email_verified == true`) matching the authorized admin email or `/admins/{uid}`.
3. **No Self-Assigned Privileges**: A user creating `/users/{userId}` must have `role == 'customer'`, `points == 0`, and `blocked == false`. Users cannot modify `role`, `points`, `blocked`, `uid`, `email`, or `createdAt` on updates.
4. **Immutable Ownership & Timestamps**: `uid` / `userId` and `createdAt` must equal `request.auth.uid` and `request.time` on creation and never change on update. `updatedAt` must equal `request.time` on every mutation.
5. **Courier-Only Delivery Confirmation**: Customers can ONLY cancel their own `pending` order or rate a `delivered` order once. Only the assigned active courier (verified by phone number against `/couriers/{courierId}.authPhone`) or an admin can mark an order `delivered`.
6. **Zero Blanket List Queries on PII & Promos**: `allow list` on `/orders` requires `isAdmin()`, `resource.data.userId == request.auth.uid`, matching assigned/offered courier, or matching owning restaurant. `allow list` on `/users`, `/couriers`, `/courier_auth`, `/restaurant_auth`, `/restaurant_owners`, `/promos`, and `/settings` is strictly restricted to `isAdmin()`.
7. **Order Total & State-Machine Integrity**: On order creation, `total + 1 >= subtotal + deliveryFee - discount` and `discount <= subtotal + deliveryFee`. On updates, couriers and restaurants advance strictly forward along allowed status transitions, and unsafe media URI schemes (`javascript:`, `data:text/html`) are blocked by `isSafeMediaUrl()`.
8. **Support Ticket & Live Chat Isolation**: `/support_tickets/{ticketId}` and `/support_tickets/{ticketId}/messages/{messageId}` strictly enforce `isOwner` (parent ticket `userId == request.auth.uid`) or `isAdmin()` via Master Gate `get()`. Messages are immutable (`allow update: if false`), customers cannot spoof `senderRole: 'admin'` or post into `closed` tickets, and non-admins cannot tamper with ticket ownership or arbitrarily close/reopen resolved tickets except adding a customer reply.

## 2. The "Dirty Dozen+" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Profile Read**: Anonymous `get /users/user_1` -> `PERMISSION_DENIED`.
2. **Cross-User PII Read**: Authenticated `uid_A` attempts `get /users/uid_B` -> `PERMISSION_DENIED`.
3. **Blanket User List Scrape**: Authenticated `uid_A` attempts `list /users` -> `PERMISSION_DENIED`.
4. **Privilege Escalation on Signup**: Authenticated `uid_A` attempts `create /users/uid_A` with `{ role: 'admin', points: 99999 }` -> `PERMISSION_DENIED`.
5. **Shadow Field Injection**: Authenticated `uid_A` attempts `create /users/uid_A` with extra ghost field `{ isVerifiedVip: true }` -> `PERMISSION_DENIED`.
6. **Spoofed Unverified Email Admin Claim**: Unverified token (`email_verified: false`) with admin email attempts `list /orders` -> `PERMISSION_DENIED`.
7. **Points Tampering Update**: Authenticated `uid_A` attempts `update /users/uid_A` changing `points` -> `PERMISSION_DENIED`.
8. **Backdated Timestamp Injection**: Authenticated `uid_A` creates `/orders/ord_1` with fake `createdAt` in the past instead of `request.time` -> `PERMISSION_DENIED`.
9. **ID Poisoning Attack**: Authenticated `uid_A` attempts `create /orders/${'a'.repeat(500)}` or invalid characters -> `PERMISSION_DENIED`.
10. **Order Hijacking**: Authenticated `uid_A` attempts `create /orders/ord_2` with `userId: 'uid_B'` -> `PERMISSION_DENIED`.
11. **Customer Unauthorized Delivery Confirmation / Status Reversal**: Customer `uid_A` attempts `update /orders/ord_enroute` setting `status: 'delivered'` or reversing a delivered order back to `'pending'` -> `PERMISSION_DENIED`.
12. **Type Poisoning on Rating**: Authenticated `uid_A` attempts `update /orders/ord_delivered` setting `rating: "five"` or `rating: 99` -> `PERMISSION_DENIED`.
13. **Order Pricing Tampering**: Authenticated `uid_A` creates `/orders/ord_free` with `{ subtotal: 500, deliveryFee: 25, discount: 0, total: 1 }` -> `PERMISSION_DENIED`.
14. **Non-Admin Promo List Scrape**: Authenticated customer `uid_A` attempts `list /promos` -> `PERMISSION_DENIED`.
15. **Non-Admin Pricing Write**: Authenticated customer `uid_A` attempts `update /settings/delivery_pricing` with `{ basePrice: 0, pricePerKm: 0, minFee: 0 }` -> `PERMISSION_DENIED`.
16. **Cross-User Support Ticket Snooping**: Authenticated `uid_A` attempts `get /support_tickets/tkt_userB` or `list /support_tickets/tkt_userB/messages` -> `PERMISSION_DENIED`.
17. **Support Agent Role Spoofing**: Customer `uid_A` creates `/support_tickets/tkt_A/messages/msg_1` with `senderRole: 'admin'` -> `PERMISSION_DENIED`.
18. **Support Message Tampering**: Authenticated `uid_A` attempts `update /support_tickets/tkt_A/messages/msg_1` -> `PERMISSION_DENIED`.
19. **Closed Ticket Reply Injection**: Customer `uid_A` posts message to a ticket with `status == 'closed'` -> `PERMISSION_DENIED`.
20. **Blanket Support Ticket Scrape**: Customer `uid_A` attempts `list /support_tickets` without owner constraint -> `PERMISSION_DENIED`.

