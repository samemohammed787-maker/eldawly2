/*
# Customer RLS scoping + public courier view (part 3 of staff-access split)

1. Security changes
   - `couriers_public` view: safe public columns (id, name, photo_url, vehicle,
     rating, is_available, lat, lng) for the customer tracking map.
   - Direct table access to `couriers` revoked from anon/authenticated: the
     customer app can no longer read courier phones or earnings.
   - `orders`, `addresses`, `notifications`, `ratings`, `users`: recreate all
     policies scoped by `user_phone = current_setting('dawly.phone', true)`,
     a session GUC the client sets via set_dawly_phone(). Orders have NO
     UPDATE/DELETE policies for anon — staff status changes go through the
     role-checked staff_update_order_status gateway. Ratings are additionally
     validated against the caller's own orders.
   - Grants: SELECT on couriers_public to anon, authenticated.
*/

CREATE OR REPLACE VIEW couriers_public AS
SELECT id, name, photo_url, vehicle, rating, is_available, lat, lng
FROM couriers;

GRANT SELECT ON couriers_public TO anon, authenticated;

REVOKE ALL ON couriers FROM anon, authenticated;

DROP POLICY IF EXISTS "orders_select_own" ON orders;
DROP POLICY IF EXISTS "orders_insert_own" ON orders;
DROP POLICY IF EXISTS "orders_update_any" ON orders;
DROP POLICY IF EXISTS "orders_delete_any" ON orders;
DROP POLICY IF EXISTS "orders_select" ON orders;
DROP POLICY IF EXISTS "orders_insert" ON orders;
DROP POLICY IF EXISTS "orders_update" ON orders;
DROP POLICY IF EXISTS "orders_delete" ON orders;

CREATE POLICY "orders_select_own"
ON orders FOR SELECT
TO anon, authenticated
USING (user_phone = current_setting('dawly.phone', true));

CREATE POLICY "orders_insert_own"
ON orders FOR INSERT
TO anon, authenticated
WITH CHECK (user_phone = current_setting('dawly.phone', true));

DROP POLICY IF EXISTS "addresses_select_own" ON addresses;
DROP POLICY IF EXISTS "addresses_insert_own" ON addresses;
DROP POLICY IF EXISTS "addresses_update_own" ON addresses;
DROP POLICY IF EXISTS "addresses_delete_own" ON addresses;

CREATE POLICY "addresses_select_own" ON addresses FOR SELECT
TO anon, authenticated USING (user_phone = current_setting('dawly.phone', true));
CREATE POLICY "addresses_insert_own" ON addresses FOR INSERT
TO anon, authenticated WITH CHECK (user_phone = current_setting('dawly.phone', true));
CREATE POLICY "addresses_update_own" ON addresses FOR UPDATE
TO anon, authenticated USING (user_phone = current_setting('dawly.phone', true)) WITH CHECK (user_phone = current_setting('dawly.phone', true));
CREATE POLICY "addresses_delete_own" ON addresses FOR DELETE
TO anon, authenticated USING (user_phone = current_setting('dawly.phone', true));

DROP POLICY IF EXISTS "notifications_select_own" ON notifications;
DROP POLICY IF EXISTS "notifications_insert_own" ON notifications;
DROP POLICY IF EXISTS "notifications_update_own" ON notifications;
DROP POLICY IF EXISTS "notifications_delete_own" ON notifications;

CREATE POLICY "notifications_select_own" ON notifications FOR SELECT
TO anon, authenticated USING (user_phone = current_setting('dawly.phone', true));
CREATE POLICY "notifications_insert_own" ON notifications FOR INSERT
TO anon, authenticated WITH CHECK (user_phone = current_setting('dawly.phone', true));
CREATE POLICY "notifications_update_own" ON notifications FOR UPDATE
TO anon, authenticated USING (user_phone = current_setting('dawly.phone', true)) WITH CHECK (user_phone = current_setting('dawly.phone', true));
CREATE POLICY "notifications_delete_own" ON notifications FOR DELETE
TO anon, authenticated USING (user_phone = current_setting('dawly.phone', true));

DROP POLICY IF EXISTS "ratings_select_own" ON ratings;
DROP POLICY IF EXISTS "ratings_insert_own" ON ratings;

CREATE POLICY "ratings_select_own" ON ratings FOR SELECT
TO anon, authenticated
USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id AND o.user_phone = current_setting('dawly.phone', true)));
CREATE POLICY "ratings_insert_own" ON ratings FOR INSERT
TO anon, authenticated
WITH CHECK (EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id AND o.user_phone = current_setting('dawly.phone', true)));

DROP POLICY IF EXISTS "users_select_own" ON users;
DROP POLICY IF EXISTS "users_insert_own" ON users;
DROP POLICY IF EXISTS "users_update_own" ON users;
DROP POLICY IF EXISTS "users_delete_own" ON users;

CREATE POLICY "users_select_own" ON users FOR SELECT
TO anon, authenticated USING (phone = current_setting('dawly.phone', true));
CREATE POLICY "users_insert_own" ON users FOR INSERT
TO anon, authenticated WITH CHECK (phone = current_setting('dawly.phone', true));
CREATE POLICY "users_update_own" ON users FOR UPDATE
TO anon, authenticated USING (phone = current_setting('dawly.phone', true)) WITH CHECK (phone = current_setting('dawly.phone', true));
CREATE POLICY "users_delete_own" ON users FOR DELETE
TO anon, authenticated USING (phone = current_setting('dawly.phone', true));
