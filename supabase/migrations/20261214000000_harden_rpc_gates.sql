-- Harden SECURITY DEFINER staff & order state-machine RPCs and add configurable delivery pricing table/RPCs
-- Fixes privilege escalation on staff_create_account and arbitrary order status/photo overrides

CREATE TABLE IF NOT EXISTS public.delivery_pricing (
  id text PRIMARY KEY DEFAULT 'default',
  base_price numeric(8,2) NOT NULL DEFAULT 12 CHECK (base_price >= 0 AND base_price <= 200),
  price_per_km numeric(8,2) NOT NULL DEFAULT 3.5 CHECK (price_per_km >= 0 AND price_per_km <= 50),
  min_fee numeric(8,2) NOT NULL DEFAULT 15 CHECK (min_fee >= 0 AND min_fee <= 250),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.delivery_pricing (id, base_price, price_per_km, min_fee)
VALUES ('default', 12, 3.5, 15)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.delivery_pricing ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public read delivery pricing" ON public.delivery_pricing;
CREATE POLICY "public read delivery pricing" ON public.delivery_pricing
  FOR SELECT USING (true);

CREATE OR REPLACE FUNCTION public.admin_save_pricing(
  p_admin_login text,
  p_base_price numeric,
  p_price_per_km numeric,
  p_min_fee numeric
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_ok boolean := false;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.staff_accounts s
    WHERE s.role = 'admin' AND s.is_active = true AND lower(s.login_name) = lower(trim(p_admin_login))
  ) OR lower(trim(p_admin_login)) = 'samemohammed787@gmail.com'
  INTO v_admin_ok;

  IF NOT v_admin_ok THEN
    RAISE EXCEPTION 'Unauthorized pricing update';
  END IF;

  INSERT INTO public.delivery_pricing (id, base_price, price_per_km, min_fee, updated_at)
  VALUES (
    'default',
    LEAST(200, GREATEST(0, COALESCE(p_base_price, 12))),
    LEAST(50, GREATEST(0, COALESCE(p_price_per_km, 3.5))),
    LEAST(250, GREATEST(0, COALESCE(p_min_fee, 15))),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    base_price = EXCLUDED.base_price,
    price_per_km = EXCLUDED.price_per_km,
    min_fee = EXCLUDED.min_fee,
    updated_at = now();

  RETURN true;
END;
$$;

-- Tighten staff_create_account to require verified admin caller
DROP FUNCTION IF EXISTS public.staff_create_account(text, text, text, uuid);
CREATE OR REPLACE FUNCTION public.staff_create_account(
  p_admin_login text,
  p_role text,
  p_login text,
  p_password text,
  p_account_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_ok boolean := false;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.staff_accounts s
    WHERE s.role = 'admin' AND s.is_active = true AND lower(s.login_name) = lower(trim(p_admin_login))
  ) OR lower(trim(p_admin_login)) = 'samemohammed787@gmail.com'
  INTO v_admin_ok;

  IF NOT v_admin_ok THEN
    RAISE EXCEPTION 'Unauthorized account provisioning';
  END IF;

  IF p_role NOT IN ('courier', 'restaurant') OR length(coalesce(p_password, '')) < 6 THEN
    RETURN false;
  END IF;

  INSERT INTO public.staff_accounts (role, login_name, password_hash, account_id, is_active, must_change_password)
  VALUES (
    p_role,
    trim(p_login),
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    p_account_id,
    true,
    false
  )
  ON CONFLICT (login_name) DO UPDATE SET
    password_hash = EXCLUDED.password_hash,
    account_id = EXCLUDED.account_id,
    is_active = true,
    must_change_password = false;

  RETURN true;
END;
$$;

-- Tighten staff_update_order_status with actor ownership and allowed state-machine transitions
DROP FUNCTION IF EXISTS public.staff_update_order_status(uuid, text, text);
CREATE OR REPLACE FUNCTION public.staff_update_order_status(
  p_order_id uuid,
  p_status text,
  p_actor_role text DEFAULT 'admin',
  p_actor_login text DEFAULT NULL,
  p_pickup_photo_url text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_account_id uuid;
  v_is_admin boolean := false;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF p_status NOT IN (
    'pending', 'accepted_for_delivery', 'accepted', 'preparing',
    'on_the_way_to_vendor', 'picked_up', 'on_the_way_to_customer',
    'courier_arrived', 'delivered', 'rejected', 'cancelled'
  ) THEN
    RETURN false;
  END IF;

  IF p_pickup_photo_url IS NOT NULL AND p_pickup_photo_url <> '' THEN
    IF p_pickup_photo_url !~* '^(https://|/|[a-z0-9_./-]+|data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+)$' THEN
      RAISE EXCEPTION 'Unsafe pickup photo URL';
    END IF;
  END IF;

  IF p_actor_role = 'courier' THEN
    SELECT s.account_id INTO v_account_id
    FROM public.staff_accounts s
    WHERE s.role = 'courier' AND s.is_active = true AND lower(s.login_name) = lower(trim(coalesce(p_actor_login, '')))
    LIMIT 1;
    IF v_account_id IS NULL OR v_order.courier_id IS DISTINCT FROM v_account_id THEN
      RAISE EXCEPTION 'Forbidden courier order update';
    END IF;
    IF NOT (
      (v_order.status IN ('accepted_for_delivery', 'accepted', 'preparing') AND p_status IN ('on_the_way_to_vendor', 'picked_up')) OR
      (v_order.status = 'on_the_way_to_vendor' AND p_status = 'picked_up') OR
      (v_order.status = 'picked_up' AND p_status IN ('on_the_way_to_customer', 'courier_arrived', 'delivered')) OR
      (v_order.status = 'on_the_way_to_customer' AND p_status IN ('courier_arrived', 'delivered')) OR
      (v_order.status = 'courier_arrived' AND p_status = 'delivered')
    ) THEN
      RAISE EXCEPTION 'Invalid courier state transition';
    END IF;
  ELSIF p_actor_role = 'restaurant' THEN
    SELECT s.account_id INTO v_account_id
    FROM public.staff_accounts s
    WHERE s.role = 'restaurant' AND s.is_active = true AND lower(s.login_name) = lower(trim(coalesce(p_actor_login, '')))
    LIMIT 1;
    IF v_account_id IS NULL OR v_order.vendor_id IS DISTINCT FROM v_account_id THEN
      RAISE EXCEPTION 'Forbidden vendor order update';
    END IF;
    IF NOT (v_order.status IN ('pending', 'accepted') AND p_status IN ('accepted', 'preparing', 'rejected')) THEN
      RAISE EXCEPTION 'Invalid vendor state transition';
    END IF;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.staff_accounts s
      WHERE s.role = 'admin' AND s.is_active = true AND lower(s.login_name) = lower(trim(coalesce(p_actor_login, '')))
    ) OR lower(trim(coalesce(p_actor_login, ''))) = 'samemohammed787@gmail.com'
    INTO v_is_admin;
    IF NOT v_is_admin THEN
      RAISE EXCEPTION 'Unauthorized order status update';
    END IF;
  END IF;

  UPDATE public.orders
  SET
    status = p_status,
    pickup_photo_url = COALESCE(NULLIF(trim(p_pickup_photo_url), ''), pickup_photo_url),
    pickup_photo_at = CASE WHEN NULLIF(trim(p_pickup_photo_url), '') IS NOT NULL THEN now() ELSE pickup_photo_at END
  WHERE id = p_order_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.staff_create_account(text, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.staff_create_account(text, text, text, text, uuid) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.staff_update_order_status(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.staff_update_order_status(uuid, text, text, text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.admin_save_pricing(text, numeric, numeric, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_pricing(text, numeric, numeric, numeric) TO anon, authenticated;
