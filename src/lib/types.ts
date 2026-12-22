export type VendorType = 'restaurant' | 'store' | 'pharmacy';
export type OrderType = 'food' | 'market' | 'pharmacy' | 'package' | 'custom';

export interface DeliveryPricingSettings {
  basePrice: number;
  pricePerKm: number;
  minFee: number;
  updatedAt?: string;
}

export type OrderStatus =
  | 'pending'
  | 'accepted_for_delivery'
  | 'accepted'
  | 'preparing'
  | 'on_the_way_to_vendor'
  | 'picked_up'
  | 'on_the_way_to_customer'
  | 'courier_arrived'
  | 'delivered'
  | 'rejected'
  | 'cancelled';

export interface Restaurant {
  id: string;
  name: string;
  image_url: string;
  rating: number;
  delivery_min: number;
  delivery_max: number;
  is_open: boolean;
  category: string;
  address?: string;
  lat?: number;
  lng?: number;
  updated_at?: string;
}

export interface Store {
  id: string;
  name: string;
  image_url: string;
  rating: number;
  delivery_min: number;
  delivery_max: number;
  is_open: boolean;
  store_type: string;
  address?: string;
  lat?: number;
  lng?: number;
  updated_at?: string;
}

export interface Pharmacy {
  id: string;
  name: string;
  image_url: string;
  rating: number;
  delivery_min: number;
  delivery_max: number;
  is_open: boolean;
  address?: string;
  lat?: number;
  lng?: number;
  updated_at?: string;
}

export interface Product {
  id: string;
  vendor_type: VendorType;
  vendor_id: string;
  name: string;
  description: string;
  price: number;
  image_url: string;
  category: string;
  is_available: boolean;
  updated_at?: string;
}

export interface Courier {
  id: string;
  name: string;
  phone: string;
  photo_url: string;
  vehicle: string;
  rating: number;
  is_available: boolean;
  is_active?: boolean;
  lat: number;
  lng: number;
  earnings_today: number;
  orders_today: number;
}

export interface CourierShift {
  id: string;
  courier_id: string;
  courier_name: string;
  courier_phone: string;
  opened_at: string;
  closed_at: string | null;
  is_open: boolean;
  orders_count: number;
  earnings: number;
  order_ids?: string[];
}

export interface CourierCustody {
  id: string;
  courier_id: string;
  courier_name: string;
  courier_phone: string;
  date: string;
  amount: number;
  notes?: string;
  updated_at: string;
  updated_by?: string;
}

export interface DispatchHistoryEntry {
  courier_id: string;
  courier_name: string;
  status: 'offered' | 'timeout' | 'rejected' | 'accepted';
  at: string;
  distance_km?: number;
}

export interface CartItem {
  product_id: string;
  name: string;
  price: number;
  image_url: string;
  quantity: number;
}

export interface OrderItemJson {
  product_id?: string;
  image_url?: string;
  name: string;
  price: number;
  quantity: number;
}

export interface PackageDetails {
  from_address: string;
  to_address: string;
  content_type: string;
  weight: string;
  receiver_name: string;
  receiver_phone: string;
  photo_url?: string;
  is_urgent: boolean;
  zone?: 'sameZone' | 'crossZone' | 'village';
  distance_km?: number;
}

export interface Order {
  id: string;
  order_number: number;
  user_id?: string;
  user_phone: string;
  user_name: string;
  order_type: OrderType;
  vendor_type: VendorType | null;
  vendor_id: string | null;
  vendor_name: string;
  items: OrderItemJson[];
  subtotal: number;
  delivery_fee: number;
  discount: number;
  total: number;
  promo_code: string | null;
  payment_method: string;
  status: OrderStatus;
  package_details: PackageDetails | null;
  address_text: string;
  address_lat: number | null;
  address_lng: number | null;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  receiver_name: string | null;
  receiver_phone: string | null;
  is_urgent: boolean;
  notes: string | null;
  courier_id: string | null;
  courier_name: string | null;
  offered_courier_id?: string | null;
  offered_courier_name?: string | null;
  offered_at?: string | null;
  offer_distance_km?: number | null;
  rejected_by?: string[];
  dispatch_attempts?: number;
  dispatch_history?: DispatchHistoryEntry[];
  eta_minutes: number | null;
  rating?: number;
  rating_comment?: string;
  pickup_photo_url?: string | null;
  pickup_photo_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
}

export interface Address {
  id: string;
  user_id?: string;
  user_phone: string;
  label: string;
  details: string;
  area?: string;
  building?: string;
  floor?: string;
  apartment?: string;
  lat: number | null;
  lng: number | null;
  is_default?: boolean;
}

export interface Promo {
  id: string;
  code: string;
  discount_percent: number;
  is_active: boolean;
}

export interface UserProfile {
  id: string;
  uid?: string;
  email?: string;
  phone: string;
  name: string;
  avatar_url: string | null;
  points: number;
  blocked: boolean;
  profileCompleted?: boolean;
  role?: 'customer';
}

export interface CustomerRecord {
  id: string;
  uid?: string;
  name: string;
  phone: string;
  email?: string;
  points: number;
  blocked?: boolean;
  profileCompleted?: boolean;
  orders_count: number;
  total_spent: number;
  last_order_at?: string | null;
  created_at?: string;
  source?: string;
}

export interface AppNotification {
  id: string;
  user_id?: string;
  user_phone: string;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface AppAd {
  id: string;
  title: string;
  subtitle?: string;
  image_url: string;
  vendor_type: VendorType;
  vendor_id: string;
  vendor_name: string;
  is_active: boolean;
  sort_order: number;
  created_at: string;
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'قيد المراجعة',
  accepted_for_delivery: 'في انتظار موافقة المندوب',
  accepted: 'تم القبول',
  preparing: 'جاري التحضير',
  on_the_way_to_vendor: 'المندوب في الطريق',
  picked_up: 'تم الاستلام من المطعم',
  on_the_way_to_customer: 'في الطريق ليك',
  courier_arrived: 'المندوب وصل',
  delivered: 'تم التوصيل',
  rejected: 'تم الرفض',
  cancelled: 'ملغي',
};

export const TRACKING_STEPS: { key: OrderStatus; label: string }[] = [
  { key: 'preparing', label: 'تجهيز الطلب' },
  { key: 'on_the_way_to_vendor', label: 'المندوب في الطريق للاستلام' },
  { key: 'picked_up', label: 'تم الاستلام من المكان' },
  { key: 'on_the_way_to_customer', label: 'في الطريق إليك' },
  { key: 'courier_arrived', label: 'المندوب وصل' },
  { key: 'delivered', label: 'تم التوصيل' },
];

export type SupportCategory = 'order' | 'delivery' | 'quality' | 'payment' | 'other';
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  userPhone: string;
  category: SupportCategory;
  subject: string;
  orderId: string | null;
  orderNumber: number | null;
  status: SupportTicketStatus;
  lastMessage: string;
  lastSender: 'customer' | 'admin';
  customerUnreadCount: number;
  adminUnreadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupportMessage {
  id: string;
  ticketId: string;
  userId: string;
  senderRole: 'customer' | 'admin';
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
}

export const SUPPORT_CATEGORY_LABELS: Record<SupportCategory, string> = {
  order: 'مشكلة في طلب',
  delivery: 'تأخير أو المندوب',
  quality: 'جودة أو نقص أصناف',
  payment: 'الدفع والحساب',
  other: 'استفسار أو اقتراح',
};

export const SUPPORT_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  open: 'جديدة',
  in_progress: 'قيد المتابعة',
  resolved: 'تم الحل',
  closed: 'مغلقة',
};

