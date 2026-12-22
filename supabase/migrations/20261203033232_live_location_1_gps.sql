/*
# Live GPS delivery location (Talabat-style tracking)

1. Plain-English summary
   Customers' saved addresses can now carry exact GPS coordinates, orders
   store those coordinates at checkout, and couriers can push their real
   phone GPS position from the courier dashboard so the customer tracking
   screen can show the courier's live location and distance.

2. New columns
   - `addresses.lat` (double precision, nullable) — GPS latitude captured
     from the customer's device when saving the address.
   - `addresses.lng` (double precision, nullable) — GPS longitude.
   Both nullable so existing addresses keep working without coordinates.
   (orders.address_lat / orders.address_lng already exist.)

3. New function
   - `courier_update_location(p_login text, p_lat double precision, p_lng
     double precision)` -> boolean: SECURITY DEFINER. The `couriers` table is
     revoked from anon/authenticated, so a logged-in courier updates their own
     position through this gateway. It resolves the courier via the active
     staff account (p_login), validates the coordinates are plausible
     (latitude 21.0–32.0, longitude 23.0–37.0 — Egypt and margins) and bounds
     precision to 6 decimals. Returns false when the staff account is unknown
     or inactive.

4. Security changes
   - `courier_update_location` granted to anon, authenticated (the dashboards
     run without Supabase Auth sessions). It can only update the single
     courier row linked to the given active staff login — no other columns
     and no other rows are reachable.
   - `couriers_public` already exposes lat/lng of all couriers; unchanged.
   - No policies changed on orders/addresses (open per the established
     customer-data model; coordinates are client-supplied descriptive data,
     not privileges).
*/

ALTER TABLE addresses ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS lng double precision;

CREATE OR REPLACE FUNCTION courier_update_location(
  p_login text,
  p_lat double precision,
  p_lng double precision
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_courier_id uuid;
BEGIN
  SELECT s.account_id INTO v_courier_id
  FROM staff_accounts s
  WHERE s.login_name = p_login AND s.role = 'courier' AND s.is_active
  LIMIT 1;

  IF v_courier_id IS NULL THEN
    RETURN false;
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL
     OR p_lat < 21.0 OR p_lat > 32.0
     OR p_lng < 23.0 OR p_lng > 37.0 THEN
    RAISE EXCEPTION 'Invalid coordinates';
  END IF;

  UPDATE couriers
  SET lat = round(p_lat::numeric, 6)::double precision,
      lng = round(p_lng::numeric, 6)::double precision
  WHERE id = v_courier_id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION courier_update_location(text, double precision, double precision)
  TO anon, authenticated;
