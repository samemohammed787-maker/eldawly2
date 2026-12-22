/**
 * El Dawly Distributed Platform & Resilience Layer
 * Implements 15 production architecture capabilities across client/edge & dual-store persistence:
 * 1. Load Balancing          6. Indexing                11. Message Queues
 * 2. CDN                     7. Replication             12. Idempotency
 * 3. Caching                 8. Sharding                13. Microservices
 * 4. Rate Limiting           9. Consistent Hashing      14. Circuit Breakers
 * 5. Horizontal Scaling     10. Eventual Consistency    15. Observability
 */

import type { Pharmacy, Product, Restaurant, Store } from './types';

/* -------------------------------------------------------------------------- */
/* 15. Observability (Ring-buffer traces, latency histograms & counters)      */
/* -------------------------------------------------------------------------- */

export interface TraceSpan {
  id: string;
  service: string;
  op: string;
  startedAt: number;
  durationMs: number;
  ok: boolean;
  meta?: Record<string, string | number | boolean>;
}

class ObservabilityRegistry {
  private counters: Record<string, number> = {};
  private histograms: Record<string, number[]> = {};
  private traces: TraceSpan[] = [];
  private readonly maxTraces = 150;

  inc(metric: string, by = 1) {
    this.counters[metric] = (this.counters[metric] || 0) + by;
  }

  observe(metric: string, valueMs: number) {
    const bucket = this.histograms[metric] || (this.histograms[metric] = []);
    bucket.push(Number(valueMs.toFixed(2)));
    if (bucket.length > 100) bucket.shift();
  }

  async trace<T>(
    service: string,
    op: string,
    fn: () => Promise<T>,
    meta?: Record<string, string | number | boolean>
  ): Promise<T> {
    const startedAt = Date.now();
    const id = `sp_${startedAt.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      const res = await fn();
      const durationMs = Date.now() - startedAt;
      this.observe(`${service}.${op}.latency_ms`, durationMs);
      this.inc(`${service}.${op}.ok`);
      this.recordSpan({ id, service, op, startedAt, durationMs, ok: true, meta });
      return res;
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      this.observe(`${service}.${op}.latency_ms`, durationMs);
      this.inc(`${service}.${op}.err`);
      this.recordSpan({ id, service, op, startedAt, durationMs, ok: false, meta });
      throw err;
    }
  }

  private recordSpan(span: TraceSpan) {
    this.traces.push(span);
    if (this.traces.length > this.maxTraces) this.traces.shift();
  }

  snapshot() {
    const latencyP95: Record<string, number> = {};
    for (const [k, arr] of Object.entries(this.histograms)) {
      if (arr.length === 0) continue;
      const sorted = [...arr].sort((a, b) => a - b);
      latencyP95[k] = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    }
    return {
      counters: { ...this.counters },
      latencyP95,
      recentTraces: this.traces.slice(-25),
    };
  }
}

export const Observability = new ObservabilityRegistry();

/* -------------------------------------------------------------------------- */
/* 9. Consistent Hashing (FNV-1a 32-bit Ring with Virtual Nodes)              */
/* -------------------------------------------------------------------------- */

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export class ConsistentHashRing {
  private ring: { hash: number; node: string }[] = [];
  private nodes: Set<string> = new Set();
  private readonly vnodes: number;

  constructor(initialNodes: string[] = [], vnodes = 32) {
    this.vnodes = Math.max(4, vnodes);
    for (const node of initialNodes) this.addNode(node);
  }

  addNode(node: string) {
    if (this.nodes.has(node)) return;
    this.nodes.add(node);
    for (let i = 0; i < this.vnodes; i += 1) {
      this.ring.push({ hash: fnv1a32(`${node}#${i}`), node });
    }
    this.ring.sort((a, b) => a.hash - b.hash);
  }

  removeNode(node: string) {
    if (!this.nodes.has(node)) return;
    this.nodes.delete(node);
    this.ring = this.ring.filter((entry) => entry.node !== node);
  }

  getNode(key: string): string {
    if (this.ring.length === 0) return 'primary';
    const target = fnv1a32(key);
    let lo = 0;
    let hi = this.ring.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (this.ring[mid].hash === target) return this.ring[mid].node;
      if (this.ring[mid].hash < target) lo = mid + 1;
      else hi = mid - 1;
    }
    return this.ring[lo % this.ring.length].node;
  }

  getReplicas(key: string, count = 2): string[] {
    if (this.ring.length === 0) return [];
    const target = fnv1a32(key);
    let startIdx = this.ring.findIndex((e) => e.hash >= target);
    if (startIdx < 0) startIdx = 0;
    const picked: string[] = [];
    for (let step = 0; step < this.ring.length && picked.length < count; step += 1) {
      const n = this.ring[(startIdx + step) % this.ring.length].node;
      if (!picked.includes(n)) picked.push(n);
    }
    return picked;
  }
}

/* -------------------------------------------------------------------------- */
/* 8. Sharding (Deterministic Logical Partitioning for Orders & Customers)    */
/* -------------------------------------------------------------------------- */

const ORDER_SHARD_RING = new ConsistentHashRing([
  'shard_tanta_north',
  'shard_tanta_center',
  'shard_tanta_south',
  'shard_tanta_express',
]);

export const ShardRouter = {
  resolveOrderShard(partitionKey: string, lat?: number | null): string {
    if (typeof lat === 'number' && Number.isFinite(lat)) {
      if (lat >= 30.805) return 'shard_tanta_north';
      if (lat <= 30.775) return 'shard_tanta_south';
    }
    return ORDER_SHARD_RING.getNode(partitionKey || 'tanta');
  },
  resolveCustomerShard(uidOrPhone: string): string {
    return ORDER_SHARD_RING.getNode(`cust:${uidOrPhone}`);
  },
  getReplicaTargets(partitionKey: string): string[] {
    return ORDER_SHARD_RING.getReplicas(partitionKey, 2);
  },
};

/* -------------------------------------------------------------------------- */
/* 1. Load Balancing (Weighted Round-Robin & Health-Aware Node Pool)          */
/* -------------------------------------------------------------------------- */

export interface PoolEndpoint {
  id: string;
  region: string;
  weight: number;
  healthy: boolean;
  avgLatencyMs: number;
  lastErrorAt: number;
}

export class LoadBalancerPool {
  private endpoints: PoolEndpoint[];
  private cursor = 0;

  constructor(endpoints: Omit<PoolEndpoint, 'healthy' | 'avgLatencyMs' | 'lastErrorAt'>[]) {
    this.endpoints = endpoints.map((ep) => ({
      ...ep,
      healthy: true,
      avgLatencyMs: 25,
      lastErrorAt: 0,
    }));
  }

  next(): PoolEndpoint {
    const now = Date.now();
    for (const ep of this.endpoints) {
      if (!ep.healthy && now - ep.lastErrorAt > 20_000) {
        ep.healthy = true;
      }
    }
    const candidates = this.endpoints.filter((e) => e.healthy);
    const pool = candidates.length > 0 ? candidates : this.endpoints;
    const weighted: PoolEndpoint[] = [];
    for (const ep of pool) {
      const copies = Math.max(1, Math.min(5, Math.round(ep.weight)));
      for (let i = 0; i < copies; i += 1) weighted.push(ep);
    }
    const picked = weighted[this.cursor % weighted.length];
    this.cursor = (this.cursor + 1) % 100_000;
    Observability.inc(`lb.pick.${picked.id}`);
    return picked;
  }

  reportSuccess(id: string, latencyMs: number) {
    const ep = this.endpoints.find((e) => e.id === id);
    if (!ep) return;
    ep.healthy = true;
    ep.avgLatencyMs = Number((ep.avgLatencyMs * 0.7 + latencyMs * 0.3).toFixed(1));
  }

  reportFailure(id: string) {
    const ep = this.endpoints.find((e) => e.id === id);
    if (!ep) return;
    ep.healthy = false;
    ep.lastErrorAt = Date.now();
    Observability.inc(`lb.fail.${id}`);
  }

  status(): PoolEndpoint[] {
    return this.endpoints.map((e) => ({ ...e }));
  }
}

export const ReadReplicaBalancer = new LoadBalancerPool([
  { id: 'firestore-primary-me', region: 'me-central', weight: 3 },
  { id: 'edge-replica-tanta-1', region: 'eg-tanta-1', weight: 2 },
  { id: 'edge-replica-tanta-2', region: 'eg-tanta-2', weight: 2 },
]);

/* -------------------------------------------------------------------------- */
/* 2. CDN (Static/Media Asset Optimization & Prefetch Queue)                  */
/* -------------------------------------------------------------------------- */

const prefetchedUrls = new Set<string>();

export const EdgeCdnResolver = {
  resolveAsset(url: string | null | undefined, fallback = ''): string {
    const trimmed = (url || '').trim();
    if (!trimmed) return fallback;
    if (trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('/')) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback;
      Observability.inc('cdn.resolve');
      return parsed.toString();
    } catch {
      return fallback;
    }
  },
  prefetch(urls: (string | null | undefined)[]) {
    if (typeof window === 'undefined') return;
    for (const raw of urls.slice(0, 12)) {
      const resolved = this.resolveAsset(raw);
      if (!resolved || resolved.startsWith('data:') || prefetchedUrls.has(resolved)) continue;
      prefetchedUrls.add(resolved);
      const img = new Image();
      img.decoding = 'async';
      img.src = resolved;
    }
  },
};

/* -------------------------------------------------------------------------- */
/* 3. Caching (Multi-Tier L1 LRU Memory + L2 Persistent Storage + SWR)        */
/* -------------------------------------------------------------------------- */

interface CacheEnvelope<T> {
  value: T;
  expiresAt: number;
  staleUntil: number;
}

const L2_PREFIX = 'dawly_cache_v1_';

export class MultiTierCache {
  private l1 = new Map<string, CacheEnvelope<unknown>>();
  private readonly maxL1Entries: number;
  private readonly inflightRevalidations = new Map<string, Promise<unknown>>();

  constructor(maxL1Entries = 120) {
    this.maxL1Entries = maxL1Entries;
  }

  get<T>(key: string): { value: T; fresh: boolean } | null {
    const now = Date.now();
    let env = this.l1.get(key) as CacheEnvelope<T> | undefined;
    if (!env && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(L2_PREFIX + key);
        if (raw) {
          env = JSON.parse(raw) as CacheEnvelope<T>;
          this.setL1(key, env);
        }
      } catch {
        // ignore storage parse failure
      }
    }
    if (!env) {
      Observability.inc('cache.miss');
      return null;
    }
    if (now > env.staleUntil) {
      this.delete(key);
      Observability.inc('cache.expired');
      return null;
    }
    // Touch LRU order
    this.l1.delete(key);
    this.l1.set(key, env);
    Observability.inc('cache.hit');
    return { value: env.value, fresh: now <= env.expiresAt };
  }

  set<T>(key: string, value: T, ttlMs = 60_000, swrGraceMs = 300_000, l1Only = false) {
    const now = Date.now();
    const env: CacheEnvelope<T> = {
      value,
      expiresAt: now + ttlMs,
      staleUntil: now + ttlMs + swrGraceMs,
    };
    this.setL1(key, env);
    if (!l1Only && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(L2_PREFIX + key, JSON.stringify(env));
      } catch {
        // ignore quota errors
      }
    }
  }

  async getOrLoad<T>(
    key: string,
    loader: () => Promise<T>,
    opts: { ttlMs?: number; swrGraceMs?: number; l1Only?: boolean } = {}
  ): Promise<T> {
    const ttlMs = opts.ttlMs ?? 45_000;
    const swrGraceMs = opts.swrGraceMs ?? 300_000;
    const l1Only = Boolean(opts.l1Only);
    const cached = this.get<T>(key);
    if (cached?.fresh) return cached.value;

    const refresh = () => {
      const existing = this.inflightRevalidations.get(key) as Promise<T> | undefined;
      if (existing) return existing;
      const p = loader()
        .then((val) => {
          this.set(key, val, ttlMs, swrGraceMs, l1Only);
          return val;
        })
        .finally(() => {
          this.inflightRevalidations.delete(key);
        });
      this.inflightRevalidations.set(key, p);
      return p;
    };

    if (cached) {
      // Stale-While-Revalidate: return stale immediately & refresh in background
      void refresh().catch(() => {});
      return cached.value;
    }
    return refresh();
  }

  invalidatePrefix(prefix: string) {
    for (const k of Array.from(this.l1.keys())) {
      if (k.startsWith(prefix)) this.l1.delete(k);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        for (let i = localStorage.length - 1; i >= 0; i -= 1) {
          const k = localStorage.key(i);
          if (k && k.startsWith(L2_PREFIX + prefix)) {
            localStorage.removeItem(k);
          }
        }
      } catch {
        // ignore
      }
    }
  }

  delete(key: string) {
    this.l1.delete(key);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(L2_PREFIX + key);
      } catch {
        // ignore
      }
    }
  }

  private setL1(key: string, env: CacheEnvelope<unknown>) {
    if (this.l1.has(key)) this.l1.delete(key);
    this.l1.set(key, env);
    while (this.l1.size > this.maxL1Entries) {
      const oldest = this.l1.keys().next().value;
      if (oldest === undefined) break;
      this.l1.delete(oldest);
    }
  }
}

export const PlatformCache = new MultiTierCache(150);

/* -------------------------------------------------------------------------- */
/* 4. Rate Limiting (Token Bucket Limiter per action/key)                     */
/* -------------------------------------------------------------------------- */

interface BucketState {
  tokens: number;
  lastRefill: number;
}

export class TokenBucketRateLimiter {
  private buckets = new Map<string, BucketState>();

  consume(
    key: string,
    opts: { capacity: number; refillPerSec: number; cost?: number }
  ): { allowed: boolean; retryAfterMs: number } {
    const now = Date.now();
    const cost = opts.cost ?? 1;
    const state = this.buckets.get(key) || { tokens: opts.capacity, lastRefill: now };
    const elapsedSec = Math.max(0, (now - state.lastRefill) / 1000);
    const refilled = Math.min(opts.capacity, state.tokens + elapsedSec * opts.refillPerSec);
    if (refilled < cost) {
      this.buckets.set(key, { tokens: refilled, lastRefill: now });
      const deficit = cost - refilled;
      const retryAfterMs = Math.ceil((deficit / Math.max(0.01, opts.refillPerSec)) * 1000);
      Observability.inc(`ratelimit.blocked.${key.split(':')[0]}`);
      return { allowed: false, retryAfterMs };
    }
    this.buckets.set(key, { tokens: refilled - cost, lastRefill: now });
    Observability.inc(`ratelimit.ok.${key.split(':')[0]}`);
    return { allowed: true, retryAfterMs: 0 };
  }
}

export const RateLimiter = new TokenBucketRateLimiter();

/* -------------------------------------------------------------------------- */
/* 5. Horizontal Scaling (Bounded-Concurrency Stateless Worker Pool)          */
/* -------------------------------------------------------------------------- */

export class HorizontalWorkerPool {
  private readonly maxWorkers: number;
  private active = 0;
  private waiting: (() => void)[] = [];

  constructor(maxWorkers = 4) {
    this.maxWorkers = Math.max(1, maxWorkers);
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxWorkers) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.active += 1;
    Observability.inc('worker_pool.dispatched');
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.waiting.shift();
      if (next) next();
    }
  }

  async mapParallel<I, O>(items: I[], fn: (item: I, index: number) => Promise<O>): Promise<O[]> {
    return Promise.all(items.map((item, idx) => this.run(() => fn(item, idx))));
  }
}

export const WorkerPool = new HorizontalWorkerPool(4);

/* -------------------------------------------------------------------------- */
/* 6. Indexing (Arabic-Normalized Inverted Search & Trigram Index)            */
/* -------------------------------------------------------------------------- */

export function normalizeArabicText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface IndexedVendorEntry {
  kind: 'restaurant' | 'store' | 'pharmacy';
  id: string;
  name: string;
  subtitle: string;
  image_url: string;
  rating: number;
  delivery_min: number;
  delivery_max: number;
  normalized: string;
}

export interface IndexedProductEntry {
  id: string;
  vendor_type: 'restaurant' | 'store' | 'pharmacy';
  vendor_id: string;
  vendor_name: string;
  name: string;
  description: string;
  category: string;
  price: number;
  image_url: string;
  is_available: boolean;
  normalized: string;
}

class CatalogSearchIndex {
  private vendors: IndexedVendorEntry[] = [];
  private products: IndexedProductEntry[] = [];
  private tokenPostings = new Map<string, Set<number>>();
  private lastBuildAt = 0;

  rebuild(data: {
    restaurants: Restaurant[];
    stores: Store[];
    pharmacies: Pharmacy[];
    products: Product[];
  }) {
    const vendorNameById = new Map<string, string>();
    const vendors: IndexedVendorEntry[] = [];

    for (const r of data.restaurants) {
      vendorNameById.set(r.id, r.name);
      vendors.push({
        kind: 'restaurant',
        id: r.id,
        name: r.name,
        subtitle: r.category,
        image_url: r.image_url,
        rating: r.rating,
        delivery_min: r.delivery_min,
        delivery_max: r.delivery_max,
        normalized: normalizeArabicText(`${r.name} ${r.category} ${r.address || ''}`),
      });
    }
    for (const s of data.stores) {
      vendorNameById.set(s.id, s.name);
      vendors.push({
        kind: 'store',
        id: s.id,
        name: s.name,
        subtitle: s.store_type,
        image_url: s.image_url,
        rating: s.rating,
        delivery_min: s.delivery_min,
        delivery_max: s.delivery_max,
        normalized: normalizeArabicText(`${s.name} ${s.store_type} ${s.address || ''}`),
      });
    }
    for (const p of data.pharmacies) {
      vendorNameById.set(p.id, p.name);
      vendors.push({
        kind: 'pharmacy',
        id: p.id,
        name: p.name,
        subtitle: 'صيدلية 24/7',
        image_url: p.image_url,
        rating: p.rating,
        delivery_min: p.delivery_min,
        delivery_max: p.delivery_max,
        normalized: normalizeArabicText(`${p.name} صيدلية دواء ${p.address || ''}`),
      });
    }

    const tokenPostings = new Map<string, Set<number>>();
    const products: IndexedProductEntry[] = data.products.map((p, idx) => {
      const vName = vendorNameById.get(p.vendor_id) || 'المكان';
      const normalized = normalizeArabicText(`${p.name} ${p.description || ''} ${p.category || ''} ${vName}`);
      for (const token of normalized.split(' ')) {
        if (token.length < 2) continue;
        const prefix = token.slice(0, 3);
        let bucket = tokenPostings.get(prefix);
        if (!bucket) {
          bucket = new Set<number>();
          tokenPostings.set(prefix, bucket);
        }
        bucket.add(idx);
      }
      return {
        id: p.id,
        vendor_type: p.vendor_type,
        vendor_id: p.vendor_id,
        vendor_name: vName,
        name: p.name,
        description: p.description || '',
        category: p.category || '',
        price: p.price,
        image_url: p.image_url || '',
        is_available: p.is_available,
        normalized,
      };
    });

    this.vendors = vendors;
    this.products = products;
    this.tokenPostings = tokenPostings;
    this.lastBuildAt = Date.now();
    Observability.inc('search_index.rebuilt');
  }

  isWarm(): boolean {
    return Date.now() - this.lastBuildAt < 60_000 && this.vendors.length > 0;
  }

  invalidate() {
    this.lastBuildAt = 0;
  }

  search(rawQuery: string): {
    vendors: IndexedVendorEntry[];
    products: IndexedProductEntry[];
  } {
    const q = normalizeArabicText(rawQuery);
    if (!q) return { vendors: [], products: [] };
    const tokens = q.split(' ').filter(Boolean);

    const matchedVendors = this.vendors.filter((v) =>
      tokens.every((t) => v.normalized.includes(t))
    );

    // Use inverted prefix index for fast candidate narrowing on first >=2 char token
    const anchor = tokens.find((t) => t.length >= 2);
    let candidateIndices: number[] | null = null;
    if (anchor) {
      const prefix = anchor.slice(0, 3);
      const exactSet = this.tokenPostings.get(prefix);
      if (exactSet) candidateIndices = Array.from(exactSet);
    }

    const pool = candidateIndices
      ? candidateIndices.map((idx) => this.products[idx]).filter(Boolean)
      : this.products;

    const matchedProducts = pool.filter((p) => tokens.every((t) => p.normalized.includes(t)));
    // Fallback full scan if prefix index didn't match substring in the middle of a word
    const finalProducts =
      matchedProducts.length > 0
        ? matchedProducts
        : this.products.filter((p) => tokens.every((t) => p.normalized.includes(t)));

    Observability.inc('search_index.query');
    return {
      vendors: matchedVendors.slice(0, 12),
      products: finalProducts.slice(0, 24),
    };
  }
}

export const CatalogIndex = new CatalogSearchIndex();

/* -------------------------------------------------------------------------- */
/* 14. Circuit Breakers (CLOSED / OPEN / HALF_OPEN State Machine)             */
/* -------------------------------------------------------------------------- */

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failures = 0;
  private openedAt = 0;
  private readonly name: string;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;

  constructor(name: string, failureThreshold = 4, resetTimeoutMs = 20_000) {
    this.name = name;
    this.failureThreshold = failureThreshold;
    this.resetTimeoutMs = resetTimeoutMs;
  }

  getState(): CircuitState {
    if (this.state === 'OPEN' && Date.now() - this.openedAt >= this.resetTimeoutMs) {
      this.state = 'HALF_OPEN';
    }
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>, fallback?: () => Promise<T> | T): Promise<T> {
    const cur = this.getState();
    if (cur === 'OPEN') {
      Observability.inc(`circuit.${this.name}.short_circuit`);
      if (fallback) return await fallback();
      throw new Error(`Circuit breaker ${this.name} is OPEN`);
    }

    try {
      const result = await fn();
      this.failures = 0;
      this.state = 'CLOSED';
      return result;
    } catch (err) {
      this.failures += 1;
      Observability.inc(`circuit.${this.name}.failure`);
      if (this.failures >= this.failureThreshold || cur === 'HALF_OPEN') {
        this.state = 'OPEN';
        this.openedAt = Date.now();
        Observability.inc(`circuit.${this.name}.opened`);
      }
      if (fallback) return await fallback();
      throw err;
    }
  }
}

export const Breakers = {
  firestore: new CircuitBreaker('firestore', 4, 20_000),
  supabase: new CircuitBreaker('supabase', 4, 15_000),
  maps: new CircuitBreaker('maps', 5, 25_000),
};

/* -------------------------------------------------------------------------- */
/* 12. Idempotency (Prevent Duplicate Submissions Across Retries/Double Taps) */
/* -------------------------------------------------------------------------- */

interface IdempotencyRecord<T> {
  key: string;
  createdAt: number;
  result?: T;
  inflight?: Promise<T>;
}

const IDEMP_KEY_PREFIX = 'dawly_idemp_';

export class IdempotencyGuard {
  private records = new Map<string, IdempotencyRecord<unknown>>();

  async runOnce<T>(key: string, fn: () => Promise<T>, ttlMs = 180_000): Promise<T> {
    const now = Date.now();
    const mem = this.records.get(key) as IdempotencyRecord<T> | undefined;
    if (mem && now - mem.createdAt < ttlMs) {
      if (mem.inflight) return mem.inflight;
      if (mem.result !== undefined) {
        Observability.inc('idempotency.dedup');
        return mem.result;
      }
    }

    if (typeof sessionStorage !== 'undefined') {
      try {
        const stored = sessionStorage.getItem(IDEMP_KEY_PREFIX + key);
        if (stored) {
          const parsed = JSON.parse(stored) as { createdAt: number; result: T };
          if (now - parsed.createdAt < ttlMs && parsed.result !== undefined) {
            Observability.inc('idempotency.dedup_storage');
            return parsed.result;
          }
        }
      } catch {
        // ignore storage errors
      }
    }

    const inflight = fn()
      .then((res) => {
        this.records.set(key, { key, createdAt: now, result: res });
        if (typeof sessionStorage !== 'undefined') {
          try {
            sessionStorage.setItem(
              IDEMP_KEY_PREFIX + key,
              JSON.stringify({ createdAt: now, result: res })
            );
          } catch {
            // ignore
          }
        }
        return res;
      })
      .catch((err) => {
        this.records.delete(key);
        throw err;
      });

    this.records.set(key, { key, createdAt: now, inflight });
    return inflight;
  }

  clear(): void {
    this.records.clear();
    if (typeof sessionStorage !== 'undefined') {
      try {
        for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
          const k = sessionStorage.key(i);
          if (k && k.startsWith(IDEMP_KEY_PREFIX)) {
            sessionStorage.removeItem(k);
          }
        }
      } catch {
        // ignore storage errors
      }
    }
  }
}

export const Idempotency = new IdempotencyGuard();

/* -------------------------------------------------------------------------- */
/* 10. Eventual Consistency & 11. Message Queues (Persistent Outbox + Worker) */
/* -------------------------------------------------------------------------- */

export interface QueuedMessage {
  id: string;
  topic: string;
  payload: unknown;
  priority: 'high' | 'normal' | 'low';
  attempts: number;
  nextAttemptAt: number;
  createdAt: number;
}

type TopicHandler = (payload: unknown) => Promise<void>;

const OUTBOX_STORAGE_KEY = 'dawly_outbox_queue_v1';

class PersistentMessageQueue {
  private queue: QueuedMessage[] = [];
  private handlers = new Map<string, TopicHandler>();
  private draining = false;
  private initialized = false;

  private init() {
    if (this.initialized) return;
    this.initialized = true;
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) this.queue = parsed;
        }
      } catch {
        this.queue = [];
      }
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        void this.drain();
      });
    }
  }

  registerHandler(topic: string, handler: TopicHandler) {
    this.init();
    this.handlers.set(topic, handler);
  }

  enqueue(topic: string, payload: unknown, priority: 'high' | 'normal' | 'low' = 'normal') {
    this.init();
    const item: QueuedMessage = {
      id: `mq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      topic,
      payload,
      priority,
      attempts: 0,
      nextAttemptAt: Date.now(),
      createdAt: Date.now(),
    };
    this.queue.push(item);
    // Priority ordering: high -> normal -> low
    const rank = { high: 0, normal: 1, low: 2 };
    this.queue.sort((a, b) => rank[a.priority] - rank[b.priority] || a.createdAt - b.createdAt);
    if (this.queue.length > 60) this.queue = this.queue.slice(0, 60);
    this.persist();
    Observability.inc(`mq.enqueued.${topic}`);
    void this.drain();
  }

  async drain() {
    this.init();
    if (this.draining || this.queue.length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    this.draining = true;
    try {
      const now = Date.now();
      const remaining: QueuedMessage[] = [];
      for (const msg of this.queue) {
        const handler = this.handlers.get(msg.topic);
        if (!handler || msg.nextAttemptAt > now) {
          remaining.push(msg);
          continue;
        }
        try {
          await handler(msg.payload);
          Observability.inc(`mq.delivered.${msg.topic}`);
        } catch {
          msg.attempts += 1;
          if (msg.attempts < 5) {
            const backoff = Math.min(60_000, 1_500 * Math.pow(2, msg.attempts));
            msg.nextAttemptAt = Date.now() + backoff;
            remaining.push(msg);
          } else {
            Observability.inc(`mq.dlq.${msg.topic}`);
          }
        }
      }
      this.queue = remaining;
      this.persist();
    } finally {
      this.draining = false;
    }
  }

  pendingCount(): number {
    this.init();
    return this.queue.length;
  }

  clearTopic(topic: string): void {
    this.init();
    this.queue = this.queue.filter((item) => item.topic !== topic);
    this.persist();
  }

  clear(): void {
    this.init();
    this.queue = [];
    this.persist();
  }

  private persist() {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(this.queue));
    } catch {
      // ignore
    }
  }
}

export const MessageQueue = new PersistentMessageQueue();

/* -------------------------------------------------------------------------- */
/* 7. Replication (Primary + Read Replica Sync & Failover Helper)             */
/* -------------------------------------------------------------------------- */

export const ReplicaSyncManager = {
  async readWithReplication<T>(
    cacheKey: string,
    primaryRead: () => Promise<T>,
    replicaRead: () => Promise<T>,
    opts: { ttlMs?: number; isEmpty?: (v: T) => boolean } = {}
  ): Promise<T> {
    const endpoint = ReadReplicaBalancer.next();
    return PlatformCache.getOrLoad(
      cacheKey,
      async () => {
        const started = Date.now();
        try {
          const primaryVal = await Breakers.firestore.execute(primaryRead, replicaRead);
          if (opts.isEmpty && opts.isEmpty(primaryVal)) {
            const replicaVal = await Breakers.supabase.execute(replicaRead);
            ReadReplicaBalancer.reportSuccess(endpoint.id, Date.now() - started);
            return replicaVal;
          }
          ReadReplicaBalancer.reportSuccess(endpoint.id, Date.now() - started);
          return primaryVal;
        } catch {
          ReadReplicaBalancer.reportFailure(endpoint.id);
          return Breakers.supabase.execute(replicaRead);
        }
      },
      { ttlMs: opts.ttlMs ?? 30_000 }
    );
  },

  replicateAsync(topic: string, payload: unknown) {
    MessageQueue.enqueue(topic, payload, 'high');
    Observability.inc(`replication.queued.${topic}`);
  },
};

/* -------------------------------------------------------------------------- */
/* 13. Microservices Facades (Decoupled Service Boundaries)                   */
/* -------------------------------------------------------------------------- */

export const DomainServices = {
  catalog: {
    prefix: 'catalog:',
    invalidateAll() {
      PlatformCache.invalidatePrefix('catalog:');
    },
  },
  orders: {
    shardFor(partitionKey: string, lat?: number | null) {
      return ShardRouter.resolveOrderShard(partitionKey, lat);
    },
    submitOnce<T>(idempotencyKey: string, fn: () => Promise<T>) {
      return Idempotency.runOnce(idempotencyKey, fn);
    },
  },
  customers: {
    shardFor(uidOrPhone: string) {
      return ShardRouter.resolveCustomerShard(uidOrPhone);
    },
  },
};
