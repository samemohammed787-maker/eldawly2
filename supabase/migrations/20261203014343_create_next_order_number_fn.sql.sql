/*
# Add order number generator

1. Purpose
- Checkout, package-sending, and recharge flows call `next_order_number()` via RPC
  to get a sequential, human-friendly order number (#1001, #1002, ...).

2. New Objects
- Sequence `order_number_seq` starting at 1001.
- Function `next_order_number()` returns bigint — advances the sequence and returns
  the new value atomically (safe against duplicate numbers under concurrent orders).

3. Security
- Function is SECURITY DEFINER so it can advance the sequence regardless of the
  calling role's sequence privileges; it performs no table access.
- EXECUTE granted to anon + authenticated (the app has OTP-simulation sign-in and
  guests can order), matching the existing per-table policy model.
- EXECUTE revoked from PUBLIC to avoid unintended exposure.
*/

CREATE SEQUENCE IF NOT EXISTS order_number_seq START 1001;

CREATE OR REPLACE FUNCTION next_order_number()
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT nextval('order_number_seq');
$$;

REVOKE EXECUTE ON FUNCTION next_order_number() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION next_order_number() TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE order_number_seq TO anon, authenticated;
