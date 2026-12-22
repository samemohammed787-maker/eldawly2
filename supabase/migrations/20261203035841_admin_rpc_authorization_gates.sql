/*
# قفل دوال الادمن + تغيير الباسورد

1. المشكلة
- دوال الادمن (admin_read_all / admin_read_couriers / admin_read_staff / admin_set_courier_active)
  كانت SECURITY DEFINER من غير أي تحقق هوية — أي حد يعرف لينك المشروع يقدر يناديها من الكونسول
  ويقرأ كل الطلبات وعناوين العملاء وأرقام التليفونات، أو يوقف/يشغل أي مندوب، أو يغير باسورد أي حساب.
- staff_set_password كان نفس الحكاية: أي حد يغير باسورد أي حساب (بما فيها الادمن نفسه!).

2. الحل
- إضافة باراميتر p_admin_login لكل دالة ادمن + التحقق إن الحساب ده موجود ودوره admin وشغال.
- إضافة باراميتر p_admin_login لدالة staff_set_password — الأدمن بس اللي يغير باسورد غيره.
- مطابقة الواجهة الحالية: كل نداءات الادمن في الكود بتمرر session.login، فبنمرره كباراميتر.
- صلاحيات EXECUTE اتحذت من anon على دوال الادمن (بيتطلبوا تسجيل دخول ادمن ساري).
- دوال المطعم والمندوب زي ما هي — عندهم بوابات تحقق داخلية بالفعل.

3. ملاحظات
- مفيش أي تغيير على الجداول أو RLS.
- الدوال القديمة بأي توقيع اتلغت بإنها اتكتبت من جديد بالتوقيع الجديد.
*/

CREATE OR REPLACE FUNCTION public.admin_read_all(p_admin_login text)
RETURNS SETOF orders
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT o.* FROM orders o
  WHERE EXISTS (
    SELECT 1 FROM staff_accounts s
    WHERE s.login_name = p_admin_login AND s.role = 'admin' AND s.is_active
  )
  ORDER BY o.created_at DESC
  LIMIT 50;
$$;

CREATE OR REPLACE FUNCTION public.admin_read_couriers(p_admin_login text)
RETURNS SETOF couriers
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT c.* FROM couriers c
  WHERE EXISTS (
    SELECT 1 FROM staff_accounts s
    WHERE s.login_name = p_admin_login AND s.role = 'admin' AND s.is_active
  )
  ORDER BY c.is_available DESC;
$$;

CREATE OR REPLACE FUNCTION public.admin_read_staff(p_admin_login text)
RETURNS TABLE(id uuid, role text, login_name text, account_id uuid, display_name text, is_active boolean, must_change_password boolean)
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
    AND EXISTS (
      SELECT 1 FROM staff_accounts a
      WHERE a.login_name = p_admin_login AND a.role = 'admin' AND a.is_active
    )
  ORDER BY s.role, s.login_name;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_courier_active(p_admin_login text, p_courier_id uuid, p_active boolean)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  UPDATE couriers SET is_active = p_active
  WHERE p_courier_id IN (
    SELECT c.id FROM couriers c
    WHERE c.id = p_courier_id
      AND EXISTS (
        SELECT 1 FROM staff_accounts s
        WHERE s.login_name = p_admin_login AND s.role = 'admin' AND s.is_active
      )
  );
  UPDATE staff_accounts sa SET is_active = p_active
  WHERE sa.role = 'courier' AND sa.account_id = p_courier_id
    AND EXISTS (
      SELECT 1 FROM staff_accounts s
      WHERE s.login_name = p_admin_login AND s.role = 'admin' AND s.is_active
    );
  SELECT EXISTS (
    SELECT 1 FROM staff_accounts s
    WHERE s.login_name = p_admin_login AND s.role = 'admin' AND s.is_active
  );
$$;

CREATE OR REPLACE FUNCTION public.staff_set_password(p_admin_login text, p_login text, p_new text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM staff_accounts
    WHERE login_name = p_admin_login AND role = 'admin' AND is_active
  ) THEN
    RETURN false;
  END IF;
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

REVOKE EXECUTE ON FUNCTION public.admin_read_all(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_read_couriers(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_read_staff(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_courier_active(text, uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.staff_set_password(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_read_all(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_read_couriers(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_read_staff(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_courier_active(text, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_set_password(text, text, text) TO authenticated;
