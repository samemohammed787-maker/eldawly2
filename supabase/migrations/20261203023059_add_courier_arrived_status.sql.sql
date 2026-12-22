/*
# Add courier_arrived order status

1. Purpose
- New delivery flow step: when the courier taps "انا وصلت للعميل" in tracking,
  the order moves to 'courier_arrived' ("المندوب وصل") before 'delivered'.

2. Modified Tables
- `orders`: status CHECK constraint now includes 'courier_arrived' between
  'on_the_way_to_customer' and 'delivered'.

3. Security
- No policy changes; existing RLS and grants remain.
*/

ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN (
  'pending','accepted','preparing','on_the_way_to_vendor','picked_up',
  'on_the_way_to_customer','courier_arrived','delivered','rejected','cancelled'
));
