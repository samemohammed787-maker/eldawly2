/*
# Allow accepted_for_delivery status + fix dispatch query

1. Plain-English summary
   The courier dispatch flow (previous migration) sets an order to
   `accepted_for_delivery` when a courier accepts an offer, but the orders
   status CHECK constraint doesn't include that value — any accept would fail.
   This adds it to the constraint. Also removes a leftover placeholder
   condition in the dispatch query inside order_offer_for_courier.

2. Changed objects
   - `orders` status CHECK: adds 'accepted_for_delivery' after 'pending'.
   - `order_offer_for_courier`: re-created without the placeholder
     `o2.order_type <> 'x'` condition.
*/

ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN (
  'pending','accepted_for_delivery','accepted','preparing','on_the_way_to_vendor','picked_up',
  'on_the_way_to_customer','courier_arrived','delivered','rejected','cancelled'
));

CREATE OR REPLACE FUNCTION order_offer_for_courier(p_login text)
RETURNS TABLE(
  id uuid,
  order_number bigint,
  vendor_name text,
  order_type text,
  items jsonb,
  subtotal numeric,
  delivery_fee numeric,
  total numeric,
  address_text text,
  address_lat double precision,
  address_lng double precision,
  is_urgent boolean,
  notes text,
  offer_distance_km double precision,
  offer_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_courier couriers%ROWTYPE;
  v_target uuid;
BEGIN
  PERFORM expire_stale_offers();

  SELECT c.* INTO v_courier
  FROM couriers c
  JOIN staff_accounts s ON s.login_name = p_login AND s.role = 'courier' AND s.is_active
  WHERE c.id = s.account_id;

  IF NOT FOUND THEN RETURN; END IF;

  IF v_courier.is_available THEN
    SELECT o.id INTO v_target
    FROM orders o
    WHERE o.offered_courier_id = v_courier.id
      AND o.offered_at IS NOT NULL
      AND o.offered_at > now() - interval '60 seconds'
      AND o.courier_id IS NULL
    LIMIT 1;
  END IF;

  IF v_target IS NULL AND v_courier.is_available THEN
    UPDATE orders o
    SET offered_courier_id = sub.courier_id,
        offered_at = now()
    FROM (
      SELECT o2.id, nearest.courier_id
      FROM orders o2
      CROSS JOIN LATERAL (
        SELECT c.id AS courier_id
        FROM couriers c
        WHERE c.is_available AND c.is_active
          AND NOT (CASE WHEN jsonb_typeof(o2.rejected_by) = 'array' THEN o2.rejected_by ELSE '[]'::jsonb END)
                @> to_jsonb(c.id)::text::jsonb
        ORDER BY
          CASE
            WHEN o2.address_lat IS NULL OR o2.address_lng IS NULL OR c.lat IS NULL OR c.lng IS NULL THEN 999::double precision
            ELSE (6371 * acos(
              LEAST(1.0, GREATEST(-1.0,
                sin(radians(o2.address_lat)) * sin(radians(c.lat)) +
                cos(radians(o2.address_lat)) * cos(radians(c.lat)) *
                cos(radians(o2.address_lng - c.lng))
              ))
            ))
          END ASC,
          c.id
        LIMIT 1
      ) nearest
      WHERE o2.courier_id IS NULL
        AND o2.offered_courier_id IS NULL
        AND o2.status = 'pending'
      ORDER BY o2.created_at ASC
      LIMIT 1
    ) sub
    WHERE o.id = sub.id;
  END IF;

  IF v_courier.is_available THEN
    RETURN QUERY
    SELECT o.id, o.order_number, o.vendor_name, o.order_type, o.items,
           o.subtotal, o.delivery_fee, o.total, o.address_text,
           o.address_lat, o.address_lng, o.is_urgent, o.notes,
           CASE
             WHEN o.address_lat IS NULL OR o.address_lng IS NULL OR v_courier.lat IS NULL OR v_courier.lng IS NULL THEN 999.0::double precision
             ELSE (6371 * acos(
               LEAST(1.0, GREATEST(-1.0,
                 sin(radians(o.address_lat)) * sin(radians(v_courier.lat)) +
                 cos(radians(o.address_lat)) * cos(radians(v_courier.lat)) *
                 cos(radians(o.address_lng - v_courier.lng))
               ))
             ))
           END,
           o.offered_at + interval '60 seconds'
    FROM orders o
    WHERE o.offered_courier_id = v_courier.id
      AND o.offered_at IS NOT NULL
      AND o.offered_at > now() - interval '60 seconds'
      AND o.courier_id IS NULL
    LIMIT 1;
  END IF;
END;
$$;
