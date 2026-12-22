/*
# El Dawly - Core Delivery App Tables

1. New Tables
- `users` - customer profiles (phone-based, matches OTP simulation)
- `couriers` - delivery couriers with availability and location
- `restaurants` - food vendors
- `stores` - grocery/market vendors
- `pharmacies` - pharmacy vendors
- `products` - menu/grocery/pharmacy items, polymorphic to vendor type
- `orders` - all orders (food, market, pharmacy, package, recharge)
- `addresses` - user saved addresses
- `promos` - promo codes
- `ratings` - order ratings
- `notifications` - user notifications
2. Security
- RLS enabled on every table.
- Policies TO anon, authenticated: this is an OTP-simulation app (no Supabase auth accounts),
  all data intentionally shared across the single delivery platform.
- Full CRUD grants to anon + authenticated.
*/

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text UNIQUE NOT NULL,
  name text DEFAULT 'مستخدم الدولي',
  avatar_url text,
  points integer NOT NULL DEFAULT 0,
  blocked boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS couriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL,
  photo_url text,
  vehicle text NOT NULL DEFAULT 'موتوسيكل',
  rating numeric(2,1) NOT NULL DEFAULT 4.8,
  is_available boolean NOT NULL DEFAULT false,
  lat double precision DEFAULT 30.7865,
  lng double precision DEFAULT 30.9982,
  earnings_today numeric(10,2) NOT NULL DEFAULT 0,
  orders_today integer NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS restaurants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  image_url text NOT NULL,
  rating numeric(2,1) NOT NULL DEFAULT 4.5,
  delivery_min integer NOT NULL DEFAULT 25,
  delivery_max integer NOT NULL DEFAULT 35,
  is_open boolean NOT NULL DEFAULT true,
  category text DEFAULT 'مطعم',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  image_url text NOT NULL,
  rating numeric(2,1) NOT NULL DEFAULT 4.5,
  delivery_min integer NOT NULL DEFAULT 30,
  delivery_max integer NOT NULL DEFAULT 45,
  is_open boolean NOT NULL DEFAULT true,
  store_type text DEFAULT 'سوبر ماركت',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pharmacies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  image_url text NOT NULL,
  rating numeric(2,1) NOT NULL DEFAULT 4.5,
  delivery_min integer NOT NULL DEFAULT 20,
  delivery_max integer NOT NULL DEFAULT 30,
  is_open boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_type text NOT NULL CHECK (vendor_type IN ('restaurant', 'store', 'pharmacy')),
  vendor_id uuid NOT NULL,
  name text NOT NULL,
  description text DEFAULT '',
  price numeric(10,2) NOT NULL,
  image_url text,
  category text DEFAULT 'عام',
  is_available boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number bigint NOT NULL,
  user_phone text NOT NULL,
  user_name text DEFAULT '',
  order_type text NOT NULL CHECK (order_type IN ('food','market','pharmacy','package','recharge')),
  vendor_type text,
  vendor_id uuid,
  vendor_name text DEFAULT '',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric(10,2) NOT NULL DEFAULT 0,
  delivery_fee numeric(10,2) NOT NULL DEFAULT 0,
  discount numeric(10,2) NOT NULL DEFAULT 0,
  total numeric(10,2) NOT NULL DEFAULT 0,
  promo_code text,
  payment_method text DEFAULT 'كاش عند الاستلام',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','preparing','on_the_way_to_vendor','picked_up','on_the_way_to_customer','delivered','rejected','cancelled')),
  package_details jsonb,
  address_text text DEFAULT '',
  address_lat double precision DEFAULT 30.7865,
  address_lng double precision DEFAULT 30.9982,
  receiver_name text,
  receiver_phone text,
  is_urgent boolean DEFAULT false,
  notes text,
  courier_id uuid REFERENCES couriers(id),
  courier_name text,
  eta_minutes integer,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone text NOT NULL,
  label text NOT NULL DEFAULT 'بيت',
  details text NOT NULL,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS promos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  discount_percent integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES orders(id) ON DELETE CASCADE,
  stars integer NOT NULL CHECK (stars >= 1 AND stars <= 5),
  comment text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone text NOT NULL,
  title text NOT NULL,
  body text DEFAULT '',
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_products_vendor ON products(vendor_type, vendor_id);
CREATE INDEX IF NOT EXISTS idx_orders_user_phone ON orders(user_phone);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_phone);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_phone);

-- RLS
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE couriers ENABLE ROW LEVEL SECURITY;
ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacies ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE promos ENABLE ROW LEVEL SECURITY;
ALTER TABLE ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- Policies: single-tenant delivery platform with OTP simulation (no Supabase auth accounts),
-- all data intentionally shared. anon + authenticated full CRUD.
DROP POLICY IF EXISTS "anon_select_users" ON users;
CREATE POLICY "anon_select_users" ON users FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_users" ON users;
CREATE POLICY "anon_insert_users" ON users FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_users" ON users;
CREATE POLICY "anon_update_users" ON users FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_users" ON users;
CREATE POLICY "anon_delete_users" ON users FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_couriers" ON couriers;
CREATE POLICY "anon_select_couriers" ON couriers FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_couriers" ON couriers;
CREATE POLICY "anon_insert_couriers" ON couriers FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_couriers" ON couriers;
CREATE POLICY "anon_update_couriers" ON couriers FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_couriers" ON couriers;
CREATE POLICY "anon_delete_couriers" ON couriers FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_restaurants" ON restaurants;
CREATE POLICY "anon_select_restaurants" ON restaurants FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_restaurants" ON restaurants;
CREATE POLICY "anon_insert_restaurants" ON restaurants FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_restaurants" ON restaurants;
CREATE POLICY "anon_update_restaurants" ON restaurants FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_restaurants" ON restaurants;
CREATE POLICY "anon_delete_restaurants" ON restaurants FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_stores" ON stores;
CREATE POLICY "anon_select_stores" ON stores FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_stores" ON stores;
CREATE POLICY "anon_insert_stores" ON stores FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_stores" ON stores;
CREATE POLICY "anon_update_stores" ON stores FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_stores" ON stores;
CREATE POLICY "anon_delete_stores" ON stores FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_pharmacies" ON pharmacies;
CREATE POLICY "anon_select_pharmacies" ON pharmacies FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_pharmacies" ON pharmacies;
CREATE POLICY "anon_insert_pharmacies" ON pharmacies FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_pharmacies" ON pharmacies;
CREATE POLICY "anon_update_pharmacies" ON pharmacies FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_pharmacies" ON pharmacies;
CREATE POLICY "anon_delete_pharmacies" ON pharmacies FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_products" ON products;
CREATE POLICY "anon_select_products" ON products FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_products" ON products;
CREATE POLICY "anon_insert_products" ON products FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_products" ON products;
CREATE POLICY "anon_update_products" ON products FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_products" ON products;
CREATE POLICY "anon_delete_products" ON products FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_orders" ON orders;
CREATE POLICY "anon_select_orders" ON orders FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_orders" ON orders;
CREATE POLICY "anon_insert_orders" ON orders FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_orders" ON orders;
CREATE POLICY "anon_update_orders" ON orders FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_orders" ON orders;
CREATE POLICY "anon_delete_orders" ON orders FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_addresses" ON addresses;
CREATE POLICY "anon_select_addresses" ON addresses FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_addresses" ON addresses;
CREATE POLICY "anon_insert_addresses" ON addresses FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_addresses" ON addresses;
CREATE POLICY "anon_update_addresses" ON addresses FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_addresses" ON addresses;
CREATE POLICY "anon_delete_addresses" ON addresses FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_promos" ON promos;
CREATE POLICY "anon_select_promos" ON promos FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_promos" ON promos;
CREATE POLICY "anon_insert_promos" ON promos FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_promos" ON promos;
CREATE POLICY "anon_update_promos" ON promos FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_promos" ON promos;
CREATE POLICY "anon_delete_promos" ON promos FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_ratings" ON ratings;
CREATE POLICY "anon_select_ratings" ON ratings FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_ratings" ON ratings;
CREATE POLICY "anon_insert_ratings" ON ratings FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_ratings" ON ratings;
CREATE POLICY "anon_update_ratings" ON ratings FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_ratings" ON ratings;
CREATE POLICY "anon_delete_ratings" ON ratings FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_select_notifications" ON notifications;
CREATE POLICY "anon_select_notifications" ON notifications FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_notifications" ON notifications;
CREATE POLICY "anon_insert_notifications" ON notifications FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_notifications" ON notifications;
CREATE POLICY "anon_update_notifications" ON notifications FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_notifications" ON notifications;
CREATE POLICY "anon_delete_notifications" ON notifications FOR DELETE TO anon, authenticated USING (true);

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON users TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON couriers TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON restaurants TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON stores TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON pharmacies TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON products TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON orders TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON addresses TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON promos TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ratings TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON notifications TO anon, authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO service_role;
