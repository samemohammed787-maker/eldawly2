/*
# Staff accounts tables (part 1 of staff-access split)

1. New tables
   - `staff_accounts`: dashboard login accounts (courier/restaurant/admin) with
     bcrypt password hashes, activation flag, force-change flag, and brute-force
     lockout fields (5 wrong attempts = 10-minute lock).
   - `login_attempts`: audit log of failed login attempts.
2. Modified tables
   - `couriers`: + `is_active boolean NOT NULL DEFAULT true` (admin stop switch).
3. Security changes
   - RLS enabled on both new tables with NO policies: anon/authenticated can
     read nothing directly; access only via SECURITY DEFINER functions later.
   - All table privileges revoked from anon/authenticated.
   - Seeds the default admin account admin@aldawly.com / '123456' (bcrypt),
     flagged to change password on first login.
*/

ALTER TABLE couriers ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS staff_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('courier','restaurant','admin')),
  login_name text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  account_id uuid,
  must_change_password boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  login_name text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE staff_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON staff_accounts FROM anon, authenticated;
REVOKE ALL ON login_attempts FROM anon, authenticated;

INSERT INTO staff_accounts(role, login_name, password_hash, must_change_password)
VALUES ('admin', 'admin@aldawly.com', crypt('123456', gen_salt('bf')), true)
ON CONFLICT (login_name) DO NOTHING;
