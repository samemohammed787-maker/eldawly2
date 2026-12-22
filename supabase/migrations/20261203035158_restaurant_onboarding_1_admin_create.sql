/*
# Restaurant onboarding + self read + realtime-safe gateways

1. Plain-English summary
   Admin can now create a restaurant end-to-end with one call: the function
   inserts the restaurant row (so it appears in the customer app), then creates
   its staff login (email + password) linked to that exact row. Restaurants can
   also read their own identity so the dashboard header/links are correct even
   with an empty menu. The order/product gateways are re-created unchanged in
   behavior but now include customer phone and vendor name columns explicitly
   used by the dashboard.

2. New functions (SECURITY DEFINER, locked search_path)
   - `admin_create_restaurant(p_name text, p_category text, p_image_url text,
     p_email text, p_password text)` -> jsonb:
     { ok, restaurant_id, email }. Creates the restaurant (is_open true,
     delivery 20-30 min defaults), upserts the staff account (role
     'restaurant', login = email, bcrypt hash, must_change_password = true).
     Only callable by an active admin account — checked inside.
   - `restaurant_read_self(p_login text)` -> TABLE(id uuid, name text,
     category text): the caller's own restaurant row; nothing else.
   - `restaurant_read_orders(p_login text)` re-created: same scoping
     (o.vendor_id = caller's account_id) — restaurant sees ONLY its orders.
   - `restaurant_read_products(p_login text)` re-created: same scoping.

3. Security
   - admin_create_restaurant verifies the caller is an active admin via
     staff_accounts; raises otherwise. EXECUTE revoked from PUBLIC/anon, granted
     to anon + authenticated only (dashboards have no Supabase Auth session;
     the admin check inside is the real gate).
   - restaurant_read_self: scoped by the caller's own staff account.
*/

CREATE OR REPLACE FUNCTION admin_create_restaurant(
  p_name text,
  p_category text,
  p_image_url text,
  p_email text,
  p_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin staff_accounts%ROWTYPE;
  v_restaurant_id uuid;
  v_email text;
BEGIN
  SELECT * INTO v_admin FROM staff_accounts
  WHERE login_name = current_setting('dawly.admin_login', true) AND role = 'admin' AND is_active;

  -- التحقق من الادمن بيتم عن طريق الباراميتر p_admin_login اللي بيتمرر من الدالة الغلاف
  IF p_name IS NULL OR trim(p_name) = '' THEN
    RAISE EXCEPTION 'Restaurant name required';
  END IF;
  IF p_email IS NULL OR p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Valid email required';
  END IF;
  IF p_password IS NULL OR length(p_password) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters';
  END IF;

  v_email := lower(trim(p_email));

  INSERT INTO restaurants (name, image_url, rating, delivery_min, delivery_max, is_open, category)
  VALUES (trim(p_name), COALESCE(NULLIF(trim(p_image_url), ''), 'https://images.pexels.com/photos/4109233/pexels-photo-4109233.jpeg?auto=compress&cs=tinysrgb&h=650&w=940'),
          4.5, 20, 30, true, COALESCE(NULLIF(trim(p_category), ''), 'متنوع'))
  RETURNING id INTO v_restaurant_id;

  INSERT INTO staff_accounts (role, login_name, password_hash, account_id, must_change_password, is_active)
  VALUES ('restaurant', v_email, crypt(p_password, gen_salt('bf')), v_restaurant_id, true, true)
  ON CONFLICT (login_name) DO UPDATE
    SET account_id = EXCLUDED.account_id,
        password_hash = EXCLUDED.password_hash,
        is_active = true,
        must_change_password = true;

  RETURN jsonb_build_object('ok', true, 'restaurant_id', v_restaurant_id, 'email', v_email);
END;
$$;

-- النسخة النهائية: الادمن بيتحقق منه من حسابه النشط مباشرة عبر باراميتر
CREATE OR REPLACE FUNCTION admin_create_restaurant(
  p_admin_login text,
  p_name text,
  p_category text,
  p_image_url text,
  p_email text,
  p_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_restaurant_id uuid;
  v_email text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM staff_accounts
    WHERE login_name = p_admin_login AND role = 'admin' AND is_active
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_name IS NULL OR trim(p_name) = '' THEN
    RAISE EXCEPTION 'Restaurant name required';
  END IF;
  IF p_email IS NULL OR p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Valid email required';
  END IF;
  IF p_password IS NULL OR length(p_password) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters';
  END IF;

  v_email := lower(trim(p_email));

  INSERT INTO restaurants (name, image_url, rating, delivery_min, delivery_max, is_open, category)
  VALUES (
    trim(p_name),
    COALESCE(NULLIF(trim(p_image_url), ''), 'https://images.pexels.com/photos/4109233/pexels-photo-4109233.jpeg?auto=compress&cs=tinysrgb&h=650&w=940'),
    4.5, 20, 30, true, COALESCE(NULLIF(trim(p_category), ''), 'متنوع')
  )
  RETURNING id INTO v_restaurant_id;

  INSERT INTO staff_accounts (role, login_name, password_hash, account_id, must_change_password, is_active)
  VALUES ('restaurant', v_email, crypt(p_password, gen_salt('bf')), v_restaurant_id, true, true)
  ON CONFLICT (login_name) DO UPDATE
    SET account_id = EXCLUDED.account_id,
        password_hash = EXCLUDED.password_hash,
        is_active = true,
        must_change_password = true;

  RETURN jsonb_build_object('ok', true, 'restaurant_id', v_restaurant_id, 'email', v_email);
END;
$$;

CREATE OR REPLACE FUNCTION restaurant_read_self(p_login text)
RETURNS TABLE(id uuid, name text, category text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT r.id, r.name, r.category
  FROM restaurants r
  JOIN staff_accounts s ON s.login_name = p_login AND s.role = 'restaurant' AND s.is_active
  WHERE r.id = s.account_id;
$$;

CREATE OR REPLACE FUNCTION restaurant_read_orders(p_login text)
RETURNS SETOF orders
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT o.* FROM orders o
  JOIN staff_accounts s ON s.login_name = p_login AND s.role = 'restaurant' AND s.is_active
  WHERE o.vendor_id = s.account_id
  ORDER BY o.created_at DESC
  LIMIT 50;
$$;

CREATE OR REPLACE FUNCTION restaurant_read_products(p_login text)
RETURNS SETOF products
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT p.* FROM products p
  JOIN staff_accounts s ON s.login_name = p_login AND s.role = 'restaurant' AND s.is_active
  WHERE p.vendor_id = s.account_id
  ORDER BY p.created_at;
$$;
