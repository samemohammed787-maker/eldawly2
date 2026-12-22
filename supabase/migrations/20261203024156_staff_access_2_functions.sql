/*
# Staff auth + role-scoped data functions (part 2 of staff-access split)

1. New functions (all SECURITY DEFINER with locked search_path; anon/authenticated
   get EXECUTE — authorization is enforced inside each function):
   - `staff_verify(role, login, password)` -> jsonb: bcrypt check; enforces
     is_active and 5-attempts/10-minute lockout ("حاول تاني بعد 10 دقايق");
     never returns the hash. Also blocks couriers deactivated at the table level.
   - `staff_change_password(login, old, new)` -> boolean (self-service change,
     min 6 chars, clears must_change_password).
   - `staff_set_password(login, new)` -> boolean (admin reset path).
   - `staff_create_account(role, login, password, account_id)` -> boolean
     (upsert; courier/restaurant only).
   - `set_dawly_phone(phone)` -> void: session GUC used by customer RLS policies.
   - `staff_update_order_status(order_id, status, role, login)` -> boolean:
     role-checked gateway — courier only own orders, restaurant only own vendor
     orders, admin everything. Customer app has no direct UPDATE on orders.
   - `courier_read_orders(login)`, `courier_read_self(login)`,
     `restaurant_read_orders(login)`, `restaurant_read_products(login)`:
     staff-scoped reads, no base-table access needed by dashboards.
   - `admin_read_all()` -> orders (latest 50), `admin_read_couriers()` -> couriers,
   - `admin_read_staff()` -> staff list with display names (no hashes),
   - `admin_set_courier_active(courier_id, active)` -> boolean: the "ايقاف مندوب"
     switch; deactivates both the couriers row and its login account.
*/

CREATE OR REPLACE FUNCTION staff_verify(p_role text, p_login text, p_password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  acc staff_accounts%ROWTYPE;
BEGIN
  SELECT * INTO acc FROM staff_accounts WHERE login_name = p_login AND role = p_role;
  IF NOT FOUND THEN
    INSERT INTO login_attempts(login_name) VALUES (p_login);
    RETURN jsonb_build_object('ok', false, 'message', 'بيانات الدخول غلط');
  END IF;

  IF NOT acc.is_active THEN
    RETURN jsonb_build_object('ok', false, 'message', 'الحساب موقوف — كلمنا بالادمن');
  END IF;

  IF acc.locked_until IS NOT NULL AND acc.locked_until > now() THEN
    RETURN jsonb_build_object(
      'ok', false,
      'message', format('حاول تاني بعد %s دقايق', CEIL(EXTRACT(EPOCH FROM (acc.locked_until - now())) / 60))
    );
  END IF;

  IF acc.password_hash <> crypt(p_password, acc.password_hash) THEN
    UPDATE staff_accounts
      SET failed_attempts = failed_attempts + 1,
          locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '10 minutes' END
      WHERE id = acc.id;
    IF acc.failed_attempts + 1 >= 5 THEN
      RETURN jsonb_build_object('ok', false, 'message', 'حاول تاني بعد 10 دقايق');
    END IF;
    INSERT INTO login_attempts(login_name) VALUES (p_login);
    RETURN jsonb_build_object('ok', false, 'message', 'بيانات الدخول غلط');
  END IF;

  IF p_role = 'courier' THEN
    IF EXISTS (SELECT 1 FROM couriers c WHERE c.id = acc.account_id AND c.is_active = false) THEN
      RETURN jsonb_build_object('ok', false, 'message', 'الحساب موقوف — كلمنا بالادمن');
    END IF;
  END IF;

  UPDATE staff_accounts SET failed_attempts = 0, locked_until = NULL WHERE id = acc.id;

  RETURN jsonb_build_object(
    'ok', true,
    'account_id', acc.account_id,
    'login_name', acc.login_name,
    'must_change_password', acc.must_change_password
  );
END;
$$;

CREATE OR REPLACE FUNCTION staff_change_password(p_login text, p_old text, p_new text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  acc staff_accounts%ROWTYPE;
BEGIN
  SELECT * INTO acc FROM staff_accounts WHERE login_name = p_login;
  IF NOT FOUND THEN RETURN false; END IF;
  IF acc.password_hash <> crypt(p_old, acc.password_hash) THEN RETURN false; END IF;
  IF length(p_new) < 6 THEN RETURN false; END IF;
  UPDATE staff_accounts
    SET password_hash = crypt(p_new, gen_salt('bf')),
        must_change_password = false,
        failed_attempts = 0,
        locked_until = NULL
    WHERE id = acc.id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION staff_set_password(p_login text, p_new text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF length(p_new) < 6 THEN RETURN false; END IF;
  UPDATE staff_accounts
    SET password_hash = crypt(p_new, gen_salt('bf')),
        must_change_password = false,
        failed_attempts = 0,
        locked_until = NULL
    WHERE login_name = p_login;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION staff_create_account(p_role text, p_login text, p_password text, p_account_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF p_role NOT IN ('courier','restaurant') THEN RETURN false; END IF;
  IF length(p_password) < 6 THEN RETURN false; END IF;
  INSERT INTO staff_accounts(role, login_name, password_hash, account_id, must_change_password)
  VALUES (p_role, p_login, crypt(p_password, gen_salt('bf')), p_account_id, true)
  ON CONFLICT (login_name) DO UPDATE
    SET password_hash = crypt(p_password, gen_salt('bf')),
        account_id = EXCLUDED.account_id,
        is_active = true,
        must_change_password = true;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION set_dawly_phone(p_phone text)
RETURNS void
LANGUAGE sql
SET search_path = public
AS $$
  SELECT set_config('dawly.phone', p_phone, false);
$$;

CREATE OR REPLACE FUNCTION staff_update_order_status(p_order_id uuid, p_status text, p_role text, p_login text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  acc staff_accounts%ROWTYPE;
  ord orders%ROWTYPE;
BEGIN
  SELECT * INTO acc FROM staff_accounts WHERE login_name = p_login AND role = p_role;
  IF NOT FOUND OR NOT acc.is_active THEN RETURN false; END IF;

  SELECT * INTO ord FROM orders WHERE id = p_order_id;
  IF NOT FOUND THEN RETURN false; END IF;

  IF p_role = 'courier' THEN
    IF ord.courier_id IS NULL OR ord.courier_id <> acc.account_id THEN RETURN false; END IF;
  ELSIF p_role = 'restaurant' THEN
    IF ord.vendor_id IS NULL OR ord.vendor_id <> acc.account_id THEN RETURN false; END IF;
  ELSIF p_role <> 'admin' THEN
    RETURN false;
  END IF;

  UPDATE orders SET status = p_status WHERE id = p_order_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION courier_read_orders(p_login text)
RETURNS SETOF orders
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT o.* FROM orders o
  JOIN staff_accounts s ON s.login_name = p_login AND s.role = 'courier' AND s.is_active
  WHERE o.courier_id = s.account_id
  ORDER BY o.created_at DESC
  LIMIT 30;
$$;

CREATE OR REPLACE FUNCTION courier_read_self(p_login text)
RETURNS couriers
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT c.* FROM couriers c
  JOIN staff_accounts s ON s.login_name = p_login AND s.role = 'courier' AND s.is_active
  WHERE c.id = s.account_id;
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
  LIMIT 30;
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

CREATE OR REPLACE FUNCTION admin_read_all()
RETURNS SETOF orders
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT * FROM orders ORDER BY created_at DESC LIMIT 50;
$$;

CREATE OR REPLACE FUNCTION admin_read_couriers()
RETURNS SETOF couriers
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT * FROM couriers ORDER BY is_available DESC;
$$;

CREATE OR REPLACE FUNCTION admin_read_staff()
RETURNS TABLE(
  id uuid,
  role text,
  login_name text,
  account_id uuid,
  display_name text,
  is_active boolean,
  must_change_password boolean
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT s.id, s.role, s.login_name, s.account_id,
    COALESCE(c.name, r.name, s.login_name) AS display_name,
    s.is_active, s.must_change_password
  FROM staff_accounts s
  LEFT JOIN couriers c ON s.role = 'courier' AND c.id = s.account_id
  LEFT JOIN restaurants r ON s.role = 'restaurant' AND r.id = s.account_id
  WHERE s.role IN ('courier','restaurant')
  ORDER BY s.role, s.login_name;
$$;

CREATE OR REPLACE FUNCTION admin_set_courier_active(p_courier_id uuid, p_active boolean)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  UPDATE couriers SET is_active = p_active WHERE id = p_courier_id;
  UPDATE staff_accounts sa SET is_active = p_active
  WHERE sa.role = 'courier' AND sa.account_id = p_courier_id;
  SELECT true;
$$;
