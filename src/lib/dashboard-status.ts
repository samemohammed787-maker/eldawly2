import type { OrderStatus } from '@/lib/types';

export const STATUS_FLOW: OrderStatus[] = [
  'pending',
  'accepted_for_delivery',
  'accepted',
  'preparing',
  'on_the_way_to_vendor',
  'picked_up',
  'on_the_way_to_customer',
  'courier_arrived',
  'delivered',
];

export const STATUS_FLOW_HELPERS = {
  next(s: OrderStatus): OrderStatus | null {
    const idx = STATUS_FLOW.indexOf(s);
    if (idx === -1 || idx === STATUS_FLOW.length - 1) return null;
    return STATUS_FLOW[idx + 1];
  },
};
