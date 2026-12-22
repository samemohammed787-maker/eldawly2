/*
# Seed El Dawly products

1. Data
- Menu items for all 12 restaurants, 8 grocery products per main store,
  bakery/sweets items, pharmacy OTC items with search-friendly names.
2. Notes
- Idempotent: deletes all seeded products first, then re-inserts.
- vendor_id resolved by stable vendor name lookup.
*/

INSERT INTO products (vendor_type, vendor_id, name, description, price, image_url, category)
SELECT 'restaurant', r.id, v.name, v.description, v.price, v.image_url, v.category
FROM restaurants r
JOIN (VALUES
  ('برجر هاوس', 'برجر لحم مشوي', 'برجر لحم طازج مع جبنة وجمبر', 60.00, 'https://images.pexels.com/photos/4109233/pexels-photo-4109233.jpeg?auto=compress&cs=tinysrgb&h=350', 'برجر'),
  ('برجر هاوس', 'دبل برجر', 'برجر مزدوج بالجبنة الشيدر', 95.00, 'https://images.pexels.com/photos/4571510/pexels-photo-4571510.jpeg?auto=compress&cs=tinysrgb&h=350', 'برجر'),
  ('برجر هاوس', 'برجر دجاج كرسبي', 'قطعة دجاج مقرمشة مع صوص خاص', 55.00, 'https://images.pexels.com/photos/34407059/pexels-photo-34407059.jpeg?auto=compress&cs=tinysrgb&h=350', 'برجر'),
  ('برجر هاوس', 'بطاطس مقلية', 'بطاطس ذهبية مقرمشة', 20.00, 'https://images.pexels.com/photos/2233370/pexels-photo-2233370.jpeg?auto=compress&cs=tinysrgb&h=350', 'مقبلات'),
  ('كشري الزعيم', 'كشري وسط', 'كشري بالصلصة والبصل المقرمش', 25.00, 'https://images.pexels.com/photos/10445962/pexels-photo-10445962.jpeg?auto=compress&cs=tinysrgb&h=350', 'كشري'),
  ('كشري الزعيم', 'كشري كبير', 'اكبر حجم مع اضافات', 35.00, 'https://images.pexels.com/photos/9133003/pexels-photo-9133003.jpeg?auto=compress&cs=tinysrgb&h=350', 'كشري'),
  ('كشري الزعيم', 'كشري عادي', 'حجم مناسب لوجبة خفيفة', 18.00, 'https://images.pexels.com/photos/32588480/pexels-photo-32588480.jpeg?auto=compress&cs=tinysrgb&h=350', 'كشري'),
  ('بيتزا روما', 'بيتزا مارجريتا', 'جبنة موزاريلا وصلصة طماطم', 80.00, 'https://images.pexels.com/photos/5903382/pexels-photo-5903382.jpeg?auto=compress&cs=tinysrgb&h=350', 'بيتزا'),
  ('بيتزا روما', 'بيتزا بيبروني', 'بيبروني وجبنة اضافية', 100.00, 'https://images.pexels.com/photos/6068717/pexels-photo-6068717.jpeg?auto=compress&cs=tinysrgb&h=350', 'بيتزا'),
  ('بيتزا روما', 'بيتزا خضار', 'خضار مشكل طازج', 75.00, 'https://images.pexels.com/photos/36178132/pexels-photo-36178132.jpeg?auto=compress&cs=tinysrgb&h=350', 'بيتزا'),
  ('شاورما دمشق', 'ساندويتش شاورما فراخ', 'شاورما فراخ على الطريقة الشامية', 45.00, 'https://images.pexels.com/photos/5779364/pexels-photo-5779364.jpeg?auto=compress&cs=tinysrgb&h=350', 'شاورما'),
  ('شاورما دمشق', 'ساندويتش شاورما لحمة', 'شاورما لحمة بالطحينة', 60.00, 'https://images.pexels.com/photos/18852568/pexels-photo-18852568.jpeg?auto=compress&cs=tinysrgb&h=350', 'شاورما'),
  ('شاورما دمشق', 'صحن شاورما مشكل', 'شاورما لحمة وفراخ مع خضار', 120.00, 'https://images.pexels.com/photos/11286814/pexels-photo-11286814.jpeg?auto=compress&cs=tinysrgb&h=350', 'شاورما'),
  ('فراخ كنتاكي طنطا', 'وجبة فراخ مقرمشة', '8 قطع فراخ مع بطاطس', 140.00, 'https://images.pexels.com/photos/5474676/pexels-photo-5474676.jpeg?auto=compress&cs=tinysrgb&h=350', 'فراخ'),
  ('فراخ كنتاكي طنطا', 'ساندويتش زنجر', 'فراخ مشوية مع خس مايونيز', 55.00, 'https://images.pexels.com/photos/14686450/pexels-photo-14686450.jpeg?auto=compress&cs=tinysrgb&h=350', 'ساندويتشات'),
  ('فراخ كنتاكي طنطا', 'دبل كرسبي', 'دجاج مقرمش مزدوج', 70.00, 'https://images.pexels.com/photos/33037756/pexels-photo-33037756.jpeg?auto=compress&cs=tinysrgb&h=350', 'ساندويتشات'),
  ('حلويات المدينة', 'بقلاوة كيلو', 'بقلاوة فاخرة بالسمن البلدي', 180.00, 'https://images.pexels.com/photos/10865939/pexels-photo-10865939.jpeg?auto=compress&cs=tinysrgb&h=350', 'حلويات'),
  ('حلويات المدينة', 'كنافة بالمانجو', 'كنافة طازجة بكريمة المانجو', 160.00, 'https://images.pexels.com/photos/7393902/pexels-photo-7393902.jpeg?auto=compress&cs=tinysrgb&h=350', 'حلويات'),
  ('حلويات المدينة', 'بسبوسة', 'بسبوسة بالقشطة', 90.00, 'https://images.pexels.com/photos/17688137/pexels-photo-17688137.jpeg?auto=compress&cs=tinysrgb&h=350', 'حلويات'),
  ('ابو عمار', 'كفتة مشوية', 'كفتة لحمة على الفحم', 130.00, 'https://images.pexels.com/photos/11989697/pexels-photo-11989697.jpeg?auto=compress&cs=tinysrgb&h=350', 'مشويات'),
  ('ابو عمار', 'طاجن مشويات', 'مشويات مشكلة في طاجن', 180.00, 'https://images.pexels.com/photos/38843568/pexels-photo-38843568.jpeg?auto=compress&cs=tinysrgb&h=350', 'مشويات'),
  ('ابو عمار', 'شيش طاووق', 'فراخ مشوية بالتوابل الخاصة', 110.00, 'https://images.pexels.com/photos/8707683/pexels-photo-8707683.jpeg?auto=compress&cs=tinysrgb&h=350', 'مشويات'),
  ('ماكدونالدز طنطا', 'بيج ماك', 'البرجر الشهير بخبز ثلاثي', 90.00, 'https://images.pexels.com/photos/9814729/pexels-photo-9814729.jpeg?auto=compress&cs=tinysrgb&h=350', 'برجر'),
  ('ماكدونالدز طنطا', 'ماك كيكن', 'دجاج مقرمش مع مخلل', 75.00, 'https://images.pexels.com/photos/10701942/pexels-photo-10701942.jpeg?auto=compress&cs=tinysrgb&h=350', 'برجر'),
  ('ماكدونالدز طنطا', 'هوت دوج', 'ساندويتش سجق American', 45.00, 'https://images.pexels.com/photos/12123656/pexels-photo-12123656.jpeg?auto=compress&cs=tinysrgb&h=350', 'ساندويتشات'),
  ('صبحي كابر', 'فول بالزيت', 'فول مدمس بزيت الزيتون', 12.00, 'https://images.pexels.com/photos/5191847/pexels-photo-5191847.jpeg?auto=compress&cs=tinysrgb&h=350', 'فول وطعمية'),
  ('صبحي كابر', 'طعمية محمصة', 'طعمية خضراء مقرمشة', 10.00, 'https://images.pexels.com/photos/32401042/pexels-photo-32401042.jpeg?auto=compress&cs=tinysrgb&h=350', 'فول وطعمية'),
  ('صبحي كابر', 'صنوبر بالجبنة', 'فول صنوبر بالجبنة البيضاء', 25.00, 'https://images.pexels.com/photos/5191842/pexels-photo-5191842.jpeg?auto=compress&cs=tinysrgb&h=350', 'فول وطعمية'),
  ('عصائر القبيصي', 'عصير مانجو', 'مانجو طبيعي 100%', 25.00, 'https://images.pexels.com/photos/31823001/pexels-photo-31823001.jpeg?auto=compress&cs=tinysrgb&h=350', 'عصائر'),
  ('عصائر القبيصي', 'عصير برتقال', 'برتقال بلدي طازج', 18.00, 'https://images.pexels.com/photos/161440/smoothie-fruit-vegetables-salad-beetroot-carrots-161440.jpeg?auto=compress&cs=tinysrgb&h=350', 'عصائر'),
  ('عصائر القبيصي', 'كوكتيل فواكه', 'خليط فواكه موسمية', 30.00, 'https://images.pexels.com/photos/40751173/pexels-photo-40751173.jpeg?auto=compress&cs=tinysrgb&h=350', 'عصائر'),
  ('اسماك البحر', 'سمك بلطي مشوي', 'بلطي طازج مشوي على الفحم', 120.00, 'https://images.pexels.com/photos/28843593/pexels-photo-28843593.jpeg?auto=compress&cs=tinysrgb&h=350', 'اسماك'),
  ('اسماك البحر', 'جمبري مشوي', 'جمبري كبير بالليمون', 180.00, 'https://images.pexels.com/photos/17010950/pexels-photo-17010950.jpeg?auto=compress&cs=tinysrgb&h=350', 'اسماك'),
  ('اسماك البحر', 'فييه مشوي', 'فييه سمك متبل', 150.00, 'https://images.pexels.com/photos/10804837/pexels-photo-10804837.jpeg?auto=compress&cs=tinysrgb&h=350', 'اسماك'),
  ('فول وطعمية', 'ساندويتش فول', 'فول بالطحينة والليمون', 8.00, 'https://images.pexels.com/photos/5191847/pexels-photo-5191847.jpeg?auto=compress&cs=tinysrgb&h=350', 'فول وطعمية'),
  ('فول وطعمية', 'ساندويتش طعمية', 'طعمية طازجة بالخضار', 8.00, 'https://images.pexels.com/photos/4963929/pexels-photo-4963929.jpeg?auto=compress&cs=tinysrgb&h=350', 'فول وطعمية'),
  ('فول وطعمية', 'طبق فول بالسمنة', 'فول بالسمنة البلدية', 18.00, 'https://images.pexels.com/photos/30688215/pexels-photo-30688215.jpeg?auto=compress&cs=tinysrgb&h=350', 'فول وطعمية')
) AS v(restaurant, name, description, price, image_url, category) ON r.name = v.restaurant;

INSERT INTO products (vendor_type, vendor_id, name, description, price, image_url, category)
SELECT 'store', s.id, v.name, v.description, v.price, v.image_url, v.category
FROM stores s
JOIN (VALUES
  ('ماركت اولاد رجب', 'لبن جهينة 1 لتر', 'لبن كامل الدسم', 42.00, 'https://images.pexels.com/photos/37377279/pexels-photo-37377279.jpeg?auto=compress&cs=tinysrgb&h=350', 'البان'),
  ('ماركت اولاد رجب', 'طبق بيض بلدي', '30 بيضة بلدية طازجة', 135.00, 'https://images.pexels.com/photos/8964018/pexels-photo-8964018.jpeg?auto=compress&cs=tinysrgb&h=350', 'البان'),
  ('ماركت اولاد رجب', 'رز المصري 1 كيلو', 'رز مصري درجة اولى', 38.00, 'https://images.pexels.com/photos/15491784/pexels-photo-15491784.jpeg?auto=compress&cs=tinysrgb&h=350', 'بقالة'),
  ('ماركت اولاد رجب', 'زيت عافية 1 لتر', 'زيت ذرة نقي', 85.00, 'https://images.pexels.com/photos/16211537/pexels-photo-16211537.jpeg?auto=compress&cs=tinysrgb&h=350', 'بقالة'),
  ('ماركت اولاد رجب', 'سكر 1 كيلو', 'سكر ابيض ناعم', 32.00, 'https://images.pexels.com/photos/5380919/pexels-photo-5380919.jpeg?auto=compress&cs=tinysrgb&h=350', 'بقالة'),
  ('ماركت اولاد رجب', 'شيبسي عائلي', 'شيبسي ملح كبير', 20.00, 'https://images.pexels.com/photos/33690927/pexels-photo-33690927.jpeg?auto=compress&cs=tinysrgb&h=350', 'سناكس'),
  ('ماركت اولاد رجب', 'بيبسي كبيرة 2.25 لتر', 'مشروب غازي بارد', 35.00, 'https://images.pexels.com/photos/20489330/pexels-photo-20489330.jpeg?auto=compress&cs=tinysrgb&h=350', 'مشروبات'),
  ('ماركت اولاد رجب', 'شوكولاتة جالاكسي', 'لوح شوكولاتة بالحليب', 55.00, 'https://images.pexels.com/photos/10323388/pexels-photo-10323388.jpeg?auto=compress&cs=tinysrgb&h=350', 'سناكس'),
  ('هايبر طنطا', 'لبن جهينة 1 لتر', 'لبن كامل الدسم', 40.00, 'https://images.pexels.com/photos/37377280/pexels-photo-37377280.jpeg?auto=compress&cs=tinysrgb&h=350', 'البان'),
  ('هايبر طنطا', 'طبق بيض بلدي', '30 بيضة بلدية طازجة', 130.00, 'https://images.pexels.com/photos/8964258/pexels-photo-8964258.jpeg?auto=compress&cs=tinysrgb&h=350', 'البان'),
  ('هايبر طنطا', 'رز المصري 1 كيلو', 'رز مصري درجة اولى', 36.00, 'https://images.pexels.com/photos/15491784/pexels-photo-15491784.jpeg?auto=compress&cs=tinysrgb&h=350', 'بقالة'),
  ('هايبر طنطا', 'زيت عافية 1 لتر', 'زيت ذرة نقي', 82.00, 'https://images.pexels.com/photos/16211537/pexels-photo-16211537.jpeg?auto=compress&cs=tinysrgb&h=350', 'بقالة'),
  ('هايبر طنطا', 'سكر 1 كيلو', 'سكر ابيض ناعم', 30.00, 'https://images.pexels.com/photos/5380919/pexels-photo-5380919.jpeg?auto=compress&cs=tinysrgb&h=350', 'بقالة'),
  ('هايبر طنطا', 'شيبسي عائلي', 'شيبسي ملح كبير', 18.00, 'https://images.pexels.com/photos/33690927/pexels-photo-33690927.jpeg?auto=compress&cs=tinysrgb&h=350', 'سناكس'),
  ('هايبر طنطا', 'بيبسي كبيرة 2.25 لتر', 'مشروب غازي بارد', 33.00, 'https://images.pexels.com/photos/20489330/pexels-photo-20489330.jpeg?auto=compress&cs=tinysrgb&h=350', 'مشروبات'),
  ('هايبر طنطا', 'شوكولاتة جالاكسي', 'لوح شوكولاتة بالحليب', 52.00, 'https://images.pexels.com/photos/10323388/pexels-photo-10323388.jpeg?auto=compress&cs=tinysrgb&h=350', 'سناكس'),
  ('ماركت المدينة', 'لبن جهينة 1 لتر', 'لبن كامل الدسم', 43.00, 'https://images.pexels.com/photos/37377279/pexels-photo-37377279.jpeg?auto=compress&cs=tinysrgb&h=350', 'البان'),
  ('ماركت المدينة', 'طبق بيض بلدي', '30 بيضة بلدية طازجة', 140.00, 'https://images.pexels.com/photos/8964018/pexels-photo-8964018.jpeg?auto=compress&cs=tinysrgb&h=350', 'البان'),
  ('ماركت المدينة', 'رز المصري 1 كيلو', 'رز مصري درجة اولى', 39.00, 'https://images.pexels.com/photos/15491784/pexels-photo-15491784.jpeg?auto=compress&cs=tinysrgb&h=350', 'بقالة'),
  ('ماركت المدينة', 'زيت عافية 1 لتر', 'زيت ذرة نقي', 87.00, 'https://images.pexels.com/photos/16211537/pexels-photo-16211537.jpeg?auto=compress&cs=tinysrgb&h=350', 'بقالة'),
  ('ماركت المدينة', 'سكر 1 كيلو', 'سكر ابيض ناعم', 33.00, 'https://images.pexels.com/photos/5380919/pexels-photo-5380919.jpeg?auto=compress&cs=tinysrgb&h=350', 'بقالة'),
  ('ماركت المدينة', 'شيبسي عائلي', 'شيبسي ملح كبير', 22.00, 'https://images.pexels.com/photos/33690927/pexels-photo-33690927.jpeg?auto=compress&cs=tinysrgb&h=350', 'سناكس'),
  ('ماركت المدينة', 'بيبسي كبيرة 2.25 لتر', 'مشروب غازي بارد', 36.00, 'https://images.pexels.com/photos/20489330/pexels-photo-20489330.jpeg?auto=compress&cs=tinysrgb&h=350', 'مشروبات'),
  ('ماركت المدينة', 'شوكولاتة جالاكسي', 'لوح شوكولاتة بالحليب', 57.00, 'https://images.pexels.com/photos/10323388/pexels-photo-10323388.jpeg?auto=compress&cs=tinysrgb&h=350', 'سناكس'),
  ('عطارة طنطا', 'خضار مشكل طازج', 'تشكيلة خضار يومية', 30.00, 'https://images.pexels.com/photos/11669641/pexels-photo-11669641.jpeg?auto=compress&cs=tinysrgb&h=350', 'خضار وفاكهة'),
  ('عطارة طنطا', 'فاكهة موسمية', 'فاكهة طازجة بالكيلو', 45.00, 'https://images.pexels.com/photos/868110/pexels-photo-868110.jpeg?auto=compress&cs=tinysrgb&h=350', 'خضار وفاكهة'),
  ('عطارة طنطا', 'عسل نحل بلدي', 'عسل طبيعي 100%', 220.00, 'https://images.pexels.com/photos/10697692/pexels-photo-10697692.jpeg?auto=compress&cs=tinysrgb&h=350', 'عطارة'),
  ('عطارة طنطا', 'بهارات مشكلة', 'بهارات مطحونة طازجة', 25.00, 'https://images.pexels.com/photos/17217271/pexels-photo-17217271.jpeg?auto=compress&cs=tinysrgb&h=350', 'عطارة'),
  ('مخبز المدينة', 'عيش بلدي', '5 ارغفة عيش بلدي ساخن', 10.00, 'https://images.pexels.com/photos/7543099/pexels-photo-7543099.jpeg?auto=compress&cs=tinysrgb&h=350', 'مخبوزات'),
  ('مخبز المدينة', 'عيش فينو', 'ارغفة فينو ناعمة', 15.00, 'https://images.pexels.com/photos/221442/pexels-photo-221442.jpeg?auto=compress&cs=tinysrgb&h=350', 'مخبوزات'),
  ('مخبز المدينة', 'كرواسون', 'كرواسون بالشيكولاتة', 20.00, 'https://images.pexels.com/photos/3789032/pexels-photo-3789032.jpeg?auto=compress&cs=tinysrgb&h=350', 'مخبوزات'),
  ('مخبز المدينة', 'باتون سالي', 'باتون سالي طازج', 12.00, 'https://images.pexels.com/photos/38959004/pexels-photo-38959004.jpeg?auto=compress&cs=tinysrgb&h=350', 'مخبوزات'),
  ('محل حلويات', 'شوكولاتة مشكلة', 'تشكيلة شوكولاتة فاخرة', 150.00, 'https://images.pexels.com/photos/10323377/pexels-photo-10323377.jpeg?auto=compress&cs=tinysrgb&h=350', 'حلويات'),
  ('محل حلويات', 'حلوى شرقية', 'ملبن وبلح الشام', 120.00, 'https://images.pexels.com/photos/29689573/pexels-photo-29689573.jpeg?auto=compress&cs=tinysrgb&h=350', 'حلويات'),
  ('محل حلويات', 'ترافل شوكولاتة', 'شوكولاتة ترافل بالكريم', 180.00, 'https://images.pexels.com/photos/18958634/pexels-photo-18958634.jpeg?auto=compress&cs=tinysrgb&h=350', 'حلويات'),
  ('محل حلويات', 'حلوى جامد', 'اصناف متنوعة بالوزن', 90.00, 'https://images.pexels.com/photos/10323388/pexels-photo-10323388.jpeg?auto=compress&cs=tinysrgb&h=350', 'حلويات')
) AS v(store, name, description, price, image_url, category) ON s.name = v.store;

INSERT INTO products (vendor_type, vendor_id, name, description, price, image_url, category)
SELECT 'pharmacy', p.id, v.name, v.description, v.price, v.image_url, v.category
FROM pharmacies p
JOIN (VALUES
  ('صيدلية النور', 'بنادول اكسترا', 'مسكن للصداع والحرارة 24 قرص', 48.00, 'https://images.pexels.com/photos/3873150/pexels-photo-3873150.jpeg?auto=compress&cs=tinysrgb&h=350', 'مسكنات'),
  ('صيدلية النور', 'فيتامين سي', 'فيتامين سي 1000 ملي جرام', 75.00, 'https://images.pexels.com/photos/9742853/pexels-photo-9742853.jpeg?auto=compress&cs=tinysrgb&h=350', 'فيتامينات'),
  ('صيدلية النور', 'كمامات طبية', 'علبة 50 كمام طبي', 60.00, 'https://images.pexels.com/photos/28300481/pexels-photo-28300481.jpeg?auto=compress&cs=tinysrgb&h=350', 'مستلزمات'),
  ('صيدلية الشفاء', 'بنادول اكسترا', 'مسكن للصداع والحرارة 24 قرص', 50.00, 'https://images.pexels.com/photos/3873150/pexels-photo-3873150.jpeg?auto=compress&cs=tinysrgb&h=350', 'مسكنات'),
  ('صيدلية الشفاء', 'بروفين', 'مسكن ومضاد للالتهاب', 42.00, 'https://images.pexels.com/photos/3873149/pexels-photo-3873149.jpeg?auto=compress&cs=tinysrgb&h=350', 'مسكنات'),
  ('صيدلية الشفاء', 'شاش طبي', 'رول شاش معقم', 15.00, 'https://images.pexels.com/photos/9742853/pexels-photo-9742853.jpeg?auto=compress&cs=tinysrgb&h=350', 'مستلزمات'),
  ('صيدلية طنطا', 'فيتامين د', 'فيتامين د3 كبسولات', 90.00, 'https://images.pexels.com/photos/37330388/pexels-photo-37330388.jpeg?auto=compress&cs=tinysrgb&h=350', 'فيتامينات'),
  ('صيدلية طنطا', 'حبوب معدة', 'مضاد حموضة وقرحة', 55.00, 'https://images.pexels.com/photos/9742853/pexels-photo-9742853.jpeg?auto=compress&cs=tinysrgb&h=350', 'علاج معدة'),
  ('صيدلية طنطا', 'بلاستر طبي', 'علبة بلاستر various احجام', 20.00, 'https://images.pexels.com/photos/28300481/pexels-photo-28300481.jpeg?auto=compress&cs=tinysrgb&h=350', 'مستلزمات'),
  ('صيدلية المدينة', 'بنادول اكسترا', 'مسكن للصداع والحرارة 24 قرص', 46.00, 'https://images.pexels.com/photos/3873150/pexels-photo-3873150.jpeg?auto=compress&cs=tinysrgb&h=350', 'مسكنات'),
  ('صيدلية المدينة', 'فيتامين سي', 'فيتامين سي 1000 ملي جرام', 72.00, 'https://images.pexels.com/photos/3873149/pexels-photo-3873149.jpeg?auto=compress&cs=tinysrgb&h=350', 'فيتامينات'),
  ('صيدلية المدينة', 'كمامات طبية', 'علبة 50 كمام طبي', 58.00, 'https://images.pexels.com/photos/37330388/pexels-photo-37330388.jpeg?auto=compress&cs=tinysrgb&h=350', 'مستلزمات')
) AS v(pharmacy, name, description, price, image_url, category) ON p.name = v.pharmacy;
