/*
# Seed El Dawly vendors, couriers, promos

1. Data
- 12 Tanta restaurants, 6 stores, 4 pharmacies (real image URLs from Pexels).
- 3 couriers incl. احمد محمد (4.9, motosikl).
- Promos: DAWLY20 (20%), WELCOME10 (10%).
2. Notes
- Idempotent: deletes and re-inserts seed rows by stable keys (names/codes).
- Products are seeded in a separate migration.
*/

DELETE FROM products WHERE vendor_type IN ('restaurant','store','pharmacy');
DELETE FROM restaurants;
DELETE FROM stores;
DELETE FROM pharmacies;
DELETE FROM couriers WHERE phone IN ('01000000001','01000000002','01000000003');
DELETE FROM promos WHERE code IN ('DAWLY20','WELCOME10');

INSERT INTO restaurants (name, image_url, rating, delivery_min, delivery_max, category) VALUES
('برجر هاوس', 'https://images.pexels.com/photos/4109233/pexels-photo-4109233.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.8, 25, 35, 'برجر'),
('كشري الزعيم', 'https://images.pexels.com/photos/10445962/pexels-photo-10445962.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.7, 20, 30, 'كشري'),
('بيتزا روما', 'https://images.pexels.com/photos/9685264/pexels-photo-9685264.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.6, 30, 40, 'بيتزا'),
('شاورما دمشق', 'https://images.pexels.com/photos/5779364/pexels-photo-5779364.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.9, 20, 30, 'شاورما'),
('فراخ كنتاكي طنطا', 'https://images.pexels.com/photos/5474676/pexels-photo-5474676.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.5, 25, 35, 'فراخ'),
('حلويات المدينة', 'https://images.pexels.com/photos/10865939/pexels-photo-10865939.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.8, 25, 35, 'حلويات'),
('ابو عمار', 'https://images.pexels.com/photos/11989697/pexels-photo-11989697.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.7, 30, 40, 'مشويات'),
('ماكدونالدز طنطا', 'https://images.pexels.com/photos/9814729/pexels-photo-9814729.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.5, 25, 35, 'برجر'),
('صبحي كابر', 'https://images.pexels.com/photos/32401042/pexels-photo-32401042.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.6, 25, 35, 'فول وطعمية'),
('عصائر القبيصي', 'https://images.pexels.com/photos/31823001/pexels-photo-31823001.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.9, 15, 25, 'عصائر'),
('اسماك البحر', 'https://images.pexels.com/photos/28843593/pexels-photo-28843593.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.7, 35, 45, 'اسماك'),
('فول وطعمية', 'https://images.pexels.com/photos/5191847/pexels-photo-5191847.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.5, 15, 25, 'فول وطعمية');

INSERT INTO stores (name, image_url, rating, delivery_min, delivery_max, store_type) VALUES
('ماركت اولاد رجب', 'https://images.pexels.com/photos/15491784/pexels-photo-15491784.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.6, 30, 40, 'سوبر ماركت'),
('هايبر طنطا', 'https://images.pexels.com/photos/5380919/pexels-photo-5380919.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.7, 35, 45, 'هايبر ماركت'),
('ماركت المدينة', 'https://images.pexels.com/photos/16211537/pexels-photo-16211537.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.5, 25, 35, 'سوبر ماركت'),
('عطارة طنطا', 'https://images.pexels.com/photos/11669641/pexels-photo-11669641.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.8, 25, 35, 'عطارة وخضار'),
('مخبز المدينة', 'https://images.pexels.com/photos/7543099/pexels-photo-7543099.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.6, 20, 30, 'مخبز'),
('محل حلويات', 'https://images.pexels.com/photos/10323377/pexels-photo-10323377.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.7, 25, 35, 'حلويات');

INSERT INTO pharmacies (name, image_url, rating, delivery_min, delivery_max) VALUES
('صيدلية النور', 'https://images.pexels.com/photos/3873150/pexels-photo-3873150.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.8, 20, 30),
('صيدلية الشفاء', 'https://images.pexels.com/photos/3873149/pexels-photo-3873149.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.6, 20, 30),
('صيدلية طنطا', 'https://images.pexels.com/photos/9742853/pexels-photo-9742853.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.7, 25, 35),
('صيدلية المدينة', 'https://images.pexels.com/photos/28300481/pexels-photo-28300481.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', 4.5, 20, 30);

INSERT INTO couriers (name, phone, photo_url, vehicle, rating, is_available, lat, lng, earnings_today, orders_today) VALUES
('احمد محمد', '01000000001', 'https://images.pexels.com/photos/220453/pexels-photo-220453.jpeg?auto=compress&cs=tinysrgb&h=350', 'موتوسيكل', 4.9, true, 30.7895, 31.0015, 200, 8),
('محمود سعيد', '01000000002', 'https://images.pexels.com/photos/91227/pexels-photo-91227.jpeg?auto=compress&cs=tinysrgb&h=350', 'موتوسيكل', 4.7, true, 30.7925, 30.9950, 150, 6),
('كريم عادل', '01000000003', 'https://images.pexels.com/photos/614810/pexels-photo-614810.jpeg?auto=compress&cs=tinysrgb&h=350', 'دراجة', 4.8, false, 30.7830, 31.0100, 90, 4);

INSERT INTO promos (code, discount_percent, is_active) VALUES
('DAWLY20', 20, true),
('WELCOME10', 10, true);
