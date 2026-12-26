# Security Specification — বার্তা অটো (Barta Auto)

## 1. Data Invariants
1. **Owner-Only Isolation (Zero-Trust PII):** Every shop document (`/shops/{ownerId}`) and all subcollections (`products`, `orders`, `escalations`, `customers`, `logs`) contain private business data and customer PII (names, phone numbers, addresses). Access is strictly limited to the verified owner (`request.auth.uid == ownerId && request.auth.token.email_verified == true`) or the bootstrapped verified admin (`techpointitbd@gmail.com` with `email_verified == true`).
2. **Master Gate Sync:** Every subcollection write verifies the parent `/shops/{ownerId}` document exists (via `exists()` on create/update/delete, except batched initial bootstrap using `existsAfter()`).
3. **Strict Schema & No Shadow Fields:** Every `create` checks both `keys().hasAll(...)` and `keys().hasOnly(...)`. Every `update` validates `isValid[Entity](incoming())` AND `affectedKeys().hasOnly(...)`.
4. **Immutable Identity & Server Timestamps:** `ownerId`, `id` (or `key`), and `createdAt` (on `/shops/{ownerId}`) cannot be altered after creation. `updatedAt` must equal `request.time`.
5. **Bounded Strings & Arrays:** Every string has a strict `.size()` cap matching `firebase-blueprint.json`, and arrays (`Order.items`, `CustomerProfile.messages`) have hard `.size()` limits (≤ 30 and ≤ 40).
6. **Path Variable Hardening:** Every single-doc operation validates `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Attack Payloads (All MUST Return PERMISSION_DENIED)
1. **Unauthenticated read of orders:** `GET /shops/uid1/orders/ord-1` with `auth = null`.
2. **Cross-tenant PII read:** User `uid2` (`email_verified: true`) reads `/shops/uid1/orders/ord-1`.
3. **Unverified email admin spoof:** User with `email: "techpointitbd@gmail.com"` and `email_verified: false` reads `/shops/uid1`.
4. **Blanket collection list scraping:** User `uid2` lists `/shops/uid1/customers`.
5. **Owner ID spoofing on product create:** User `uid1` creates `/shops/uid1/products/p1` with `ownerId: "uid2"`.
6. **Shadow field injection on shop create:** User `uid1` creates `/shops/uid1` with extra field `isAdmin: true`.
7. **ID poisoning:** User `uid1` creates `/shops/uid1/products/bad..id$%20` (invalid chars or >128 chars).
8. **Value poisoning (type mismatch):** User `uid1` updates `/shops/uid1/products/p1` setting `price: "free"`.
9. **Denial of Wallet string bomb:** User `uid1` updates `/shops/uid1` with `knowledgeParagraph` > 8000 chars.
10. **Unbounded array bomb on order:** User `uid1` creates `/shops/uid1/orders/ord-9` with 50 items (> 30 max).
11. **Immutable ownerId hijack on update:** User `uid1` updates `/shops/uid1/orders/ord-1` changing `ownerId` to `"uid2"`.
12. **Client-forged timestamp:** User `uid1` updates `/shops/uid1/products/p1` setting `updatedAt` to a fake string instead of `request.time`.
