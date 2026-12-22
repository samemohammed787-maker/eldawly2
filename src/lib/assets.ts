import logoCrestImg from '@/assets/images/logo_eldawly_crest_1797129074042.jpg';
import heroGrillImg from '@/assets/images/hero_eldawly_grill_1797128958594.jpg';
import bannerDeliveryImg from '@/assets/images/banner_tanta_delivery_1797128958730.jpg';
import marketFreshImg from '@/assets/images/card_market_fresh_1797128958349.jpg';
import pharmacyCareImg from '@/assets/images/card_pharmacy_care_1797128957847.jpg';
import sweetsDrinksImg from '@/assets/images/card_sweets_drinks_1797128958069.jpg';

export {
  logoCrestImg,
  heroGrillImg,
  bannerDeliveryImg,
  marketFreshImg,
  pharmacyCareImg,
  sweetsDrinksImg,
};

export function pickLocalFoodImage(categoryOrName: string): string {
  const s = categoryOrName || '';
  if (s.includes('حلوي') || s.includes('كنافة') || s.includes('بقلاوة') || s.includes('بسبوسة') || s.includes('عصير') || s.includes('عصائر') || s.includes('كوكتيل') || s.includes('شوكولاتة')) {
    return sweetsDrinksImg;
  }
  if (s.includes('صيدل') || s.includes('دواء') || s.includes('فيتامين') || s.includes('مسكن') || s.includes('كمام') || s.includes('بروفين')) {
    return pharmacyCareImg;
  }
  if (s.includes('ماركت') || s.includes('بقالة') || s.includes('ألبان') || s.includes('البان') || s.includes('مخبز') || s.includes('مخبوز') || s.includes('خضار') || s.includes('عطار') || s.includes('فول')) {
    return marketFreshImg;
  }
  return heroGrillImg;
}

export function normalizeLegacyImageUrl(url: unknown, hint = '', fallback = heroGrillImg): string {
  if (typeof url === 'string' && url.trim() && !url.includes('pexels.com') && !url.includes('unsplash.com')) {
    return url;
  }
  return hint ? pickLocalFoodImage(hint) : fallback;
}
