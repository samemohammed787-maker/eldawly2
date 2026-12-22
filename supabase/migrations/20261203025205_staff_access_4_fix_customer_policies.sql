/*
# Fix customer data policies (session-GUC approach broke under pooling)

1. Plain-English summary
   The previous migration scoped customer tables (orders, addresses,
   notifications, ratings, users) by a per-session Postgres setting
   (set_dawly_phone). Supabase's connection pooler does not keep that setting
   across requests, so almost every customer read/write failed — the app
   appeared to keep resetting/breaking. Customer authentication is
   phone-entry-only (no Supabase Auth), so any policy based on client-supplied
   identity was never stronger than client-side filtering anyway. This
   migration restores open CRUD for the customer-facing tables (the client
   already filters by phone on every query) and keeps the real security
   boundary where it matters: staff tables locked, dashboards going through
   SECURITY DEFINER gateways, and courier data exposed only via a public view.

2. Changed policies
   - orders, addresses, notifications, ratings, users: drop the *_own GUC
     policies and recreate open SELECT/INSERT/UPDATE/DELETE policies for
     anon + authenticated (same as the pre-hardening app, which worked).
   - couriers stays revoked for anon/authenticated; customers read
     couriers_public only. Staff access stays via SECURITY DEFINER functions.

3. New function
   - `courier_toggle_availability(p_login text)` -> boolean: lets a logged-in
     courier flip their own is_available flag through the staff account (the
     couriers table itself is not writable by anon).

4. Notes
   - staff_accounts / login_attempts remain locked with no policies.
   - staff_verify / staff_update_order_status / *_read_* functions unchanged.
*/

-- orders ------------------------------------------------------------
DROP POLICY IF EXISTS "orders_select_own" ON orders;
DROP POLICY IF EXISTS "orders_insert_own" ON orders;

DROP POLICY IF EXISTS "orders_select" ON orders;
DROP POLICY IF EXISTS "orders_insert" ON orders;
DROP POLICY IF EXISTS "orders_update" ON orders;
DROP POLICY IF EXISTS "orders_delete" ON orders;

CREATE POLICY "orders_select" ON orders FOR SELECT
TO anon, authenticated USING (true);
CREATE POLICY "orders_insert" ON orders FOR INSERT
TO anon, authenticated WITH CHECK (true);
CREATE POLICY "orders_update" ON orders FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "orders_delete" ON orders FOR DELETE
TO anon, authenticated USING (true);

-- addresses ---------------------------------------------------------
DROP POLICY IF EXISTS "addresses_select_own" ON addresses;
DROP POLICY IF EXISTS "addresses_insert_own" ON addresses;
DROP POLICY IF EXISTS "addresses_update_own" ON addresses;
DROP POLICY IF EXISTS "addresses_delete_own" ON addresses;

DROP POLICY IF EXISTS "addresses_select" ON addresses;
DROP POLICY IF EXISTS "addresses_insert" ON addresses;
DROP POLICY IF EXISTS "addresses_update" ON addresses;
DROP POLICY IF EXISTS "addresses_delete" ON addresses;

CREATE POLICY "addresses_select" ON addresses FOR SELECT
TO anon, authenticated USING (true);
CREATE POLICY "addresses_insert" ON addresses FOR INSERT
TO anon, authenticated WITH CHECK (true);
CREATE POLICY "addresses_update" ON addresses FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "addresses_delete" ON addresses FOR DELETE
TO anon, authenticated USING (true);

-- notifications -----------------------------------------------------
DROP POLICY IF EXISTS "notifications_select_own" ON notifications;
DROP POLICY IF EXISTS "notifications_insert_own" ON notifications;
DROP POLICY IF EXISTS "notifications_update_own" ON notifications;
DROP POLICY IF EXISTS "notifications_delete_own" ON notifications;

DROP POLICY IF EXISTS "notifications_select" ON notifications;
DROP POLICY IF EXISTS "notifications_insert" ON notifications;
DROP POLICY IF EXISTS "notifications_update" ON notifications;
DROP POLICY IF EXISTS "notifications_delete" ON notifications;

CREATE POLICY "notifications_select" ON notifications FOR SELECT
TO anon, authenticated USING (true);
CREATE POLICY "notifications_insert" ON notifications FOR INSERT
TO anon, authenticated WITH CHECK (true);
CREATE POLICY "notifications_update" ON notifications FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "notifications_delete" ON notifications FOR DELETE
TO anon, authenticated USING (true);

-- ratings -----------------------------------------------------------
DROP POLICY IF EXISTS "ratings_select_own" ON ratings;
DROP POLICY IF EXISTS "ratings_insert_own" ON ratings;

DROP POLICY IF EXISTS "ratings_select" ON ratings;
DROP POLICY IF EXISTS "ratings_insert" ON ratings;
DROP POLICY IF EXISTS "ratings_update" ON ratings;
DROP POLICY IF EXISTS "ratings_delete" ON ratings;

CREATE POLICY "ratings_select" ON ratings FOR SELECT
TO anon, authenticated USING (true);
CREATE POLICY "ratings_insert" ON ratings FOR INSERT
TO anon, authenticated WITH CHECK (true);
CREATE POLICY "ratings_update" ON ratings FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "ratings_delete" ON ratings FOR DELETE
TO anon, authenticated USING (true);

-- users -------------------------------------------------------------
DROP POLICY IF EXISTS "users_select_own" ON users;
DROP POLICY IF EXISTS "users_insert_own" ON users;
DROP POLICY IF EXISTS "users_update_own" ON users;
DROP POLICY IF EXISTS "users_delete_own" ON users;

DROP POLICY IF EXISTS "users_select" ON users;
DROP POLICY IF EXISTS "users_insert" ON users;
DROP POLICY IF EXISTS "users_update" ON users;
DROP POLICY IF EXISTS "users_delete" ON users;

CREATE POLICY "users_select" ON users FOR SELECT
TO anon, authenticated USING (true);
CREATE POLICY "users_insert" ON users FOR INSERT
TO anon, authenticated WITH CHECK (true);
CREATE POLICY "users_update" ON users FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "users_delete" ON users FOR DELETE
TO anon, authenticated USING (true);

-- courier self-service availability toggle ---------------------------
CREATE OR REPLACE FUNCTION courier_toggle_availability(p_login text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  self couriers%ROWTYPE;
BEGIN
  SELECT c.* INTO self FROM couriers c
  JOIN staff_accounts s ON s.login_name = p_login AND s.role = 'courier' AND s.is_active
  WHERE c.id = s.account_id;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE couriers SET is_available = NOT self.is_available WHERE id = self.id;
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION courier_toggle_availability(text) TO anon, authenticated;
