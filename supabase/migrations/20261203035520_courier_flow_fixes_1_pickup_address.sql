/*
# إصلاح تدفق المندوب + عنوان الاستلام للمطاعم

1. جدول المطاعم (restaurants)
- إضافة عمود `address` (نص، اختياري): عنوان المطعم — ده عنوان الاستلام اللي المندوب بيلاقيه في لوحته.
- تعبئة قيم مبدئية لعناوين المطاعم التجريبية في طنطا.

2. لوحة إنشاء المطاعم عند الادمن
- إضافة `p_address` كباراميتر جديد لدالة `admin_create_restaurant` عشان كل مطعم جديد يتسجل بعنوان استلام من أول لحظة.

3. إصلاح توزيع الطلبات على المندوبين (dispatch)
- دالة `order_offer_for_courier` كانت بتعرض على المندوب الطلبات اللي حالتها "جديد" (pending) بس.
- لو المطعم قبل الطلب قبل ما المندوب يشوفه، الطلب كان بيفوت من المندوب للأبد.
- التعديل: الطلب بيتعرض على أقرب مندوب وهو في حالة pending أو accepted أو preparing
  (يعني قبل ما يوصل مرحلة "الطلب في الطريق للمطعم" اللي بيدخلها المندوب بنفسه).

4. الأمان (بدون تغيير)
- كل الدوال SECURITY DEFINER مع search_path مقفول زي ما كان.
- سياسات RLS والصلاحيات زي ما هي بالظبط — مفيش أي جدول أو صلاحية جديدة اتفتحت.
*/

ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS address text;

UPDATE restaurants SET address = 'شارع البحر، طنطا'
WHERE address IS NULL AND name = 'مطعم تجريبي الدولي';

UPDATE restaurants SET address = 'شارع القاش، طنطا' WHERE address IS NULL AND name = 'برجر هاوس';
UPDATE restaurants SET address = 'شارع العمده، طنطا' WHERE address IS NULL AND name = 'كشري الزعيم';
UPDATE restaurants SET address = 'ميدان المحكمة، طنطا' WHERE address IS NULL AND name = 'بيتزا روما';
UPDATE restaurants SET address = 'شارع السلطان، طنطا' WHERE address IS NULL AND name = 'شاورما دمشق';
UPDATE restaurants SET address = 'شارع المستشفى، طنطا' WHERE address IS NULL AND name = 'فراخ كنتاكي طنطا';
UPDATE restaurants SET address = 'شارع المحطة، طنطا' WHERE address IS NULL AND name = 'حلويات المدينة';
UPDATE restaurants SET address = 'شارع الجيش، طنطا' WHERE address IS NULL AND name = 'ابو عمار';
UPDATE restaurants SET address = 'شارع الجهادية، طنطا' WHERE address IS NULL AND name = 'ماكدونالدز طنطا';
UPDATE restaurants SET address = 'ميدان القط، طنطا' WHERE address IS NULL AND name = 'صبحي كابر';
UPDATE restaurants SET address = 'شارع الكورنيش، طنطا' WHERE address IS NULL AND name = 'عصائر القبيصي';
UPDATE restaurants SET address = 'شارع البحر، طنطا' WHERE address IS NULL AND name = 'اسماك البحر';
UPDATE restaurants SET address = 'شارع سعيد، طنطا' WHERE address IS NULL AND name = 'فول وطعمية';

CREATE OR REPLACE FUNCTION public.admin_create_restaurant(
  p_admin_login text,
  p_name text,
  p_category text,
  p_image_url text,
  p_email text,
  p_password text,
  p_address text DEFAULT ''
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

  INSERT INTO restaurants (name, image_url, rating, delivery_min, delivery_max, is_open, category, address)
  VALUES (
    trim(p_name),
    COALESCE(NULLIF(trim(p_image_url), ''), 'https://images.pexels.com/photos/4109233/pexels-photo-4109233.jpeg?auto=compress&cs=tinysrgb&h=650&w=940'),
    4.5, 20, 30, true, COALESCE(NULLIF(trim(p_category), ''), 'متنوع'),
    COALESCE(NULLIF(trim(p_address), ''), 'طنطا')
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

REVOKE EXECUTE ON FUNCTION public.admin_create_restaurant(text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_restaurant(text, text, text, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.order_offer_for_courier(p_login text)
RETURNS TABLE(id uuid, order_number bigint, vendor_name text, order_type text, items jsonb, subtotal numeric, delivery_fee numeric, total numeric, address_text text, address_lat double precision, address_lng double precision, is_urgent boolean, notes text, offer_distance_km double precision, offer_expires_at timestamptz)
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
        AND o2.status IN ('pending', 'accepted', 'preparing')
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
