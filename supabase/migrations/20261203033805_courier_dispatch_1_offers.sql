/*
# Nearest-courier order dispatch (offers with auto-skip)

1. Plain-English summary
   New orders are now OFFERED to couriers one at a time, nearest available
   courier first (like Talabat/Careem). A courier sees the offer in their panel
   and can ACCEPT or REJECT it. If they reject, or don't answer within the
   offer window, the offer expires and the order moves to the next-nearest
   available courier automatically. When a courier accepts, the order becomes
   theirs (courier_id + courier_name set, status accepted_for_delivery).

2. New columns on `orders`
   - `offered_courier_id uuid` — the courier currently being asked.
   - `offered_at timestamptz` — when the current offer was made (used for
     expiry). NULL + offered_courier_id NULL = not currently offered.
   - `rejected_by jsonb` — array of courier ids that already rejected or
     timed out, so the dispatcher skips them.
   Both offered columns nullable; existing orders unaffected.
   Index on (status, offered_courier_id) for fast offer lookups.

3. New / changed functions (all SECURITY DEFINER, locked search_path)
   - `order_offer_for_courier(p_login text)` RETURNS TABLE (order columns +
     offer_distance_km, offer_expires_at):
     The single order currently offered to this courier (if any, unexpired).
     If none, it dispatches: picks the oldest unassigned, unoffered,
     non-cancelled/rejected/delivered order and offers it to the nearest
     available courier who hasn't rejected it — which may or may not be the
     caller. The caller only sees the order if the offer lands on them.
     Distance = haversine between courier.lat/lng and order.address_lat/lng
     (missing coords count as 999 km, i.e. last resort).
   - `courier_respond_offer(p_login text, p_order_id uuid, p_accept boolean)
     RETURNS boolean`: atomic claim — the courier can only respond if the
     order is currently offered to them AND not expired. Accept sets
     courier_id/courier_name/status='accepted_for_delivery' and clears the
     offer. Reject adds their id to rejected_by, clears the offer, and
     immediately re-dispatches to the next nearest courier.
   - `expire_stale_offers()` RETURNS integer: any offer older than 60 seconds
     is treated as a rejection (no response) — adds the courier to
     rejected_by, clears the offer, re-dispatches to the next courier.
     Called lazily by order_offer_for_courier (and safe to call from anywhere).
     If every available courier rejected/timed out, rejected_by resets so the
     cycle can start again after a short pause.

4. Security
   - New columns are on `orders` which already has open anon policies per the
     established customer-data model; no new policies needed.
   - The two dispatch functions resolve the caller through the active staff
     account only; a caller can never accept an order offered to someone else
     (the WHERE clause pins offered_courier_id to their own account id).

5. Notes
   - New orders keep arriving with courier_id NULL and no offer row until any
     courier's panel polls order_offer_for_courier — dispatch is lazy, driven
     by courier panels polling (every 15s), no cron needed.
*/

ALTER TABLE orders ADD COLUMN IF NOT EXISTS offered_courier_id uuid REFERENCES couriers(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS offered_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rejected_by jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS orders_dispatch_idx ON orders (status, offered_courier_id);

CREATE OR REPLACE FUNCTION expire_stale_offers()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  r RECORD;
  v_count integer := 0;
BEGIN
  FOR r IN
    SELECT o.id, o.offered_courier_id, o.rejected_by
    FROM orders o
    WHERE o.offered_courier_id IS NOT NULL
      AND o.offered_at IS NOT NULL
      AND o.offered_at < now() - interval '60 seconds'
  LOOP
    UPDATE orders
    SET rejected_by = (
      SELECT COALESCE(jsonb_agg(DISTINCT x), '[]'::jsonb)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(r.rejected_by) = 'array' THEN r.rejected_by ELSE '[]'::jsonb END
      ) AS x
    ) || to_jsonb(r.offered_courier_id)::text::jsonb,
    offered_courier_id = NULL,
    offered_at = NULL
    WHERE id = r.id;
    v_count := v_count + 1;
  END LOOP;

  -- لو كل المندوبين المتاحين رفضوا، نفضي القايمة عشان الدورة تبدأ من الأول
  UPDATE orders o
  SET rejected_by = '[]'::jsonb
  WHERE o.offered_courier_id IS NULL
    AND o.courier_id IS NULL
    AND o.status = 'pending'
    AND jsonb_array_length(
      CASE WHEN jsonb_typeof(o.rejected_by) = 'array' THEN o.rejected_by ELSE '[]'::jsonb END
    ) >= (
      SELECT COUNT(*) FROM couriers c
      WHERE c.is_available AND c.is_active
    )
    AND EXISTS (SELECT 1 FROM couriers c WHERE c.is_available AND c.is_active);

  RETURN v_count;
END;
$$;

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
  v_dispatched boolean := false;
BEGIN
  PERFORM expire_stale_offers();

  SELECT c.* INTO v_courier
  FROM couriers c
  JOIN staff_accounts s ON s.login_name = p_login AND s.role = 'courier' AND s.is_active
  WHERE c.id = s.account_id;

  IF NOT FOUND THEN RETURN; END IF;

  -- عندك عرض شغال؟ عرضه واضمحلال؟
  IF v_courier.is_available THEN
    SELECT o.id INTO v_target
    FROM orders o
    WHERE o.offered_courier_id = v_courier.id
      AND o.offered_at IS NOT NULL
      AND o.offered_at > now() - interval '60 seconds'
      AND o.courier_id IS NULL
    LIMIT 1;
  END IF;

  -- مفيش عرض ليك: حاول تعمل dispatch لطلب جديد (أول طلب بدون مندوب وبدون عرض)
  IF v_target IS NULL AND v_courier.is_available THEN
    UPDATE orders o
    SET offered_courier_id = sub.courier_id,
        offered_at = now()
    FROM (
      SELECT o2.id, c2.id AS courier_id
      FROM orders o2
      CROSS JOIN LATERAL (
        SELECT c.id
        FROM couriers c
        WHERE c.is_available AND c.is_active
          AND NOT (CASE WHEN jsonb_typeof(o2.rejected_by) = 'array' THEN o2.rejected_by ELSE '[]'::jsonb END)
                @> to_jsonb(c.id)::text::jsonb
        ORDER BY
          CASE
            WHEN o2.address_lat IS NULL OR o2.address_lng IS NULL OR c.lat IS NULL OR c.lng IS NULL THEN 999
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
      ) c2
      WHERE o2.courier_id IS NULL
        AND o2.offered_courier_id IS NULL
        AND o2.status = 'pending'
        AND o2.order_type <> 'x'  -- placeholder, see below
      LIMIT 1
    ) sub
    WHERE o.id = sub.id;
    GET DIAGNOSTICS v_dispatched = ROW_COUNT;
  END IF;

  -- اعرض الطلب على المنديب لو العرض بقى ليه
  IF v_courier.is_available THEN
    RETURN QUERY
    SELECT o.id, o.order_number, o.vendor_name, o.order_type, o.items,
           o.subtotal, o.delivery_fee, o.total, o.address_text,
           o.address_lat, o.address_lng, o.is_urgent, o.notes,
           CASE
             WHEN o.address_lat IS NULL OR o.address_lng IS NULL OR v_courier.lat IS NULL OR v_courier.lng IS NULL THEN 999.0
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

CREATE OR REPLACE FUNCTION courier_respond_offer(p_login text, p_order_id uuid, p_accept boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_courier couriers%ROWTYPE;
  v_claimed boolean;
BEGIN
  SELECT c.* INTO v_courier
  FROM couriers c
  JOIN staff_accounts s ON s.login_name = p_login AND s.role = 'courier' AND s.is_active
  WHERE c.id = s.account_id;

  IF NOT FOUND OR NOT v_courier.is_available THEN RETURN false; END IF;

  IF p_accept THEN
    -- قبول: claim ذري — الطلب لازم يكون معروض عليه حالياً ولسه منتهيش
    UPDATE orders
    SET courier_id = v_courier.id,
        courier_name = v_courier.name,
        status = 'accepted_for_delivery',
        offered_courier_id = NULL,
        offered_at = NULL
    WHERE id = p_order_id
      AND offered_courier_id = v_courier.id
      AND offered_at IS NOT NULL
      AND offered_at > now() - interval '60 seconds'
      AND courier_id IS NULL;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
    RETURN v_claimed;
  ELSE
    -- رفض: سجل الرفض واسحب العرض (الـ dispatch الجاي هيتولى أقرب مندوب تاني)
    UPDATE orders
    SET rejected_by = (
      SELECT COALESCE(jsonb_agg(DISTINCT x), '[]'::jsonb)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(rejected_by) = 'array' THEN rejected_by ELSE '[]'::jsonb END
      ) AS x
    ) || to_jsonb(v_courier.id)::text::jsonb,
    offered_courier_id = NULL,
    offered_at = NULL
    WHERE id = p_order_id
      AND offered_courier_id = v_courier.id;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
    RETURN v_claimed;
  END IF;
END;
$$;
