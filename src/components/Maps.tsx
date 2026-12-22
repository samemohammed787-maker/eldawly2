import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  APIProvider,
  APILoadingStatus,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  Bike,
  ChevronRight,
  Crosshair,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Search,
  Store as StoreIcon,
} from 'lucide-react';
import {
  TANTA_CENTER,
  OUT_OF_ZONE_MESSAGE,
  cleanAddressText,
  distanceKm,
  etaMinutesFromDistance,
  formatDistance,
  getActiveZonesBounds,
  getCurrentPosition,
  getPrimaryActiveZoneCenter,
  getSavedDeliveryZones,
  isLikelyOutsideServiceCity,
  isPointInActiveZones,
  type DeliveryZone,
  type GeoPoint,
} from '@/lib/geo';
import { Breakers, RateLimiter } from '@/lib/platform';

const MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

const MAP_STYLE_PREF_KEY = 'dawly_custom_map_theme_v3';

export type MapCustomTheme = 'obsidian' | 'eldawly' | 'satellite';

/**
 * Custom Matte Obsidian Minimalist Cartography — matches the reference design:
 * deep charcoal ground (#161413), soft rounded dark blocks (#211E1D), clean charcoal streets (#2B2725),
 * zero noisy commercial POI/transit icons, and subtle muted street labels so the crimson route
 * and geometric beacons stand out cleanly.
 */
const ELDAWLY_OBSIDIAN_MAP_STYLES: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#161413' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#6E6863' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#141211' }, { weight: 3 }] },
  {
    featureType: 'administrative',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#282422' }],
  },
  {
    featureType: 'administrative.locality',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#9C948D' }],
  },
  {
    featureType: 'administrative.neighborhood',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#7D7670' }],
  },
  {
    featureType: 'landscape.man_made',
    elementType: 'geometry.fill',
    stylers: [{ color: '#211E1D' }],
  },
  {
    featureType: 'landscape.man_made',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#262220' }],
  },
  {
    featureType: 'landscape.natural',
    elementType: 'geometry.fill',
    stylers: [{ color: '#181615' }],
  },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  {
    featureType: 'poi.park',
    stylers: [{ visibility: 'on' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'geometry.fill',
    stylers: [{ color: '#1B1E1A' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'labels',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.fill',
    stylers: [{ color: '#2B2725' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#1C1918' }],
  },
  {
    featureType: 'road',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#6E6863' }],
  },
  {
    featureType: 'road.local',
    elementType: 'geometry.fill',
    stylers: [{ color: '#252220' }],
  },
  {
    featureType: 'road.arterial',
    elementType: 'geometry.fill',
    stylers: [{ color: '#302B29' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.fill',
    stylers: [{ color: '#38322F' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#221E1C' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#A3988E' }],
  },
  {
    featureType: 'transit',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'water',
    elementType: 'geometry.fill',
    stylers: [{ color: '#0F0E0D' }],
  },
  {
    featureType: 'water',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#4E4945' }],
  },
];

/**
 * Custom clean warm-alabaster light cartography option.
 */
const ELDAWLY_CLEAN_MAP_STYLES: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#F2EFE9' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#5A6270' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#FAF8F5' }, { weight: 3 }] },
  {
    featureType: 'administrative',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#D6D1C7' }],
  },
  {
    featureType: 'administrative.neighborhood',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#3E4652' }],
  },
  {
    featureType: 'administrative.locality',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#1F242D' }],
  },
  {
    featureType: 'landscape.man_made',
    elementType: 'geometry.fill',
    stylers: [{ color: '#EAE6DE' }],
  },
  {
    featureType: 'landscape.man_made',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#DFDAD0' }],
  },
  {
    featureType: 'landscape.natural',
    elementType: 'geometry.fill',
    stylers: [{ color: '#EFECE5' }],
  },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  {
    featureType: 'poi.park',
    stylers: [{ visibility: 'on' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'geometry.fill',
    stylers: [{ color: '#DCE9D5' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#5A7853' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'labels.icon',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.fill',
    stylers: [{ color: '#FFFFFF' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#E3DED4' }],
  },
  {
    featureType: 'road',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#4B5563' }],
  },
  {
    featureType: 'road.local',
    elementType: 'geometry.fill',
    stylers: [{ color: '#FAF9F6' }],
  },
  {
    featureType: 'road.local',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#E6E1D8' }],
  },
  {
    featureType: 'road.arterial',
    elementType: 'geometry.fill',
    stylers: [{ color: '#FFFFFF' }],
  },
  {
    featureType: 'road.arterial',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#DBD5C9' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.fill',
    stylers: [{ color: '#FCE7C8' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#EBC896' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#784A18' }],
  },
  {
    featureType: 'transit',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'water',
    elementType: 'geometry.fill',
    stylers: [{ color: '#C8DCEB' }],
  },
  {
    featureType: 'water',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#58768C' }],
  },
];

function readStoredMapTheme(fallback: MapCustomTheme): MapCustomTheme {
  try {
    const raw = localStorage.getItem(MAP_STYLE_PREF_KEY);
    if (raw === 'obsidian' || raw === 'eldawly' || raw === 'satellite') return raw;
  } catch {
    // ignore
  }
  return fallback;
}

function useMapCustomTheme(defaultTheme: MapCustomTheme = 'obsidian') {
  const [theme, setThemeState] = useState<MapCustomTheme>(() => readStoredMapTheme(defaultTheme));

  const setTheme = useCallback((next: MapCustomTheme) => {
    setThemeState(next);
    try {
      localStorage.setItem(MAP_STYLE_PREF_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const mapTypeId: 'roadmap' | 'hybrid' = theme === 'satellite' ? 'hybrid' : 'roadmap';
  const styles =
    theme === 'obsidian'
      ? ELDAWLY_OBSIDIAN_MAP_STYLES
      : theme === 'eldawly'
        ? ELDAWLY_CLEAN_MAP_STYLES
        : undefined;
  const isDarkTheme = theme !== 'eldawly';

  return { theme, setTheme, mapTypeId, styles, isDarkTheme };
}

export function MapsProvider({ children }: { children: ReactNode }) {
  if (!MAPS_KEY) {
    return <>{children}</>;
  }
  return (
    <APIProvider
      apiKey={MAPS_KEY}
      language="ar"
      region="EG"
      libraries={['marker', 'routes', 'places', 'geocoding']}
    >
      {children}
    </APIProvider>
  );
}

function CustomStyleController({
  mapTypeId,
  styles,
}: {
  mapTypeId: 'roadmap' | 'hybrid';
  styles?: google.maps.MapTypeStyle[];
}) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.setOptions({
      mapTypeId,
      styles: styles ?? [],
    });
  }, [map, mapTypeId, styles]);

  return null;
}

/**
 * Custom HTML/React marker rendered via google.maps.OverlayView + React portal
 * so full custom cartography `styles` arrays can be applied cleanly (mapId=null)
 * while rendering crisp custom SVG/HTML markers with full drag/click support.
 */
function MapPinOverlay({
  position,
  anchor = 'bottom',
  draggable = false,
  onDragEnd,
  zIndex = 10,
  title,
  children,
}: {
  position: GeoPoint;
  anchor?: 'center' | 'bottom';
  draggable?: boolean;
  onDragEnd?: (pt: GeoPoint) => void;
  zIndex?: number;
  title?: string;
  children: ReactNode;
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const posRef = useRef(position);
  posRef.current = position;
  const onDragEndRef = useRef(onDragEnd);
  onDragEndRef.current = onDragEnd;
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    if (!map || !coreLib) return;

    const div = document.createElement('div');
    div.style.position = 'absolute';
    div.style.transform = anchor === 'center' ? 'translate(-50%, -50%)' : 'translate(-50%, -100%)';
    div.style.cursor = draggable ? 'grab' : 'default';
    div.style.userSelect = 'none';
    div.style.touchAction = draggable ? 'none' : 'auto';
    div.style.zIndex = String(zIndex);
    if (title) div.title = title;

    class CustomReactOverlay extends google.maps.OverlayView {
      onAdd() {
        const panes = this.getPanes();
        panes?.overlayMouseTarget.appendChild(div);
      }

      draw() {
        if (isDraggingRef.current) return;
        const projection = this.getProjection();
        if (!projection) return;
        const latLng = new coreLib!.LatLng(posRef.current.lat, posRef.current.lng);
        const pt = projection.fromLatLngToDivPixel(latLng);
        if (pt) {
          div.style.left = `${pt.x}px`;
          div.style.top = `${pt.y}px`;
        }
      }

      onRemove() {
        if (div.parentNode) {
          div.parentNode.removeChild(div);
        }
      }
    }

    const overlay = new CustomReactOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;
    setContainer(div);

    let cleanupDrag = () => {};

    if (draggable) {
      let startClientX = 0;
      let startClientY = 0;
      let startLeft = 0;
      let startTop = 0;

      const handlePointerMove = (ev: PointerEvent) => {
        if (!isDraggingRef.current) return;
        const dx = ev.clientX - startClientX;
        const dy = ev.clientY - startClientY;
        div.style.left = `${startLeft + dx}px`;
        div.style.top = `${startTop + dy}px`;
      };

      const handlePointerUp = (ev: PointerEvent) => {
        if (!isDraggingRef.current) return;
        isDraggingRef.current = false;
        div.style.cursor = 'grab';
        map.setOptions({ draggable: true });
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerUp);

        const projection = overlay.getProjection();
        const mapEl = map.getDiv();
        if (projection && mapEl) {
          const rect = mapEl.getBoundingClientRect();
          const containerX = ev.clientX - rect.left;
          const containerY = ev.clientY - rect.top;
          const latLng = projection.fromContainerPixelToLatLng(
            new coreLib.Point(containerX, containerY)
          );
          if (latLng) {
            onDragEndRef.current?.({ lat: latLng.lat(), lng: latLng.lng() });
          }
        }
      };

      const handlePointerDown = (ev: PointerEvent) => {
        ev.stopPropagation();
        isDraggingRef.current = true;
        startClientX = ev.clientX;
        startClientY = ev.clientY;
        startLeft = parseFloat(div.style.left || '0') || 0;
        startTop = parseFloat(div.style.top || '0') || 0;
        div.style.cursor = 'grabbing';
        map.setOptions({ draggable: false });
        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', handlePointerUp);
        window.addEventListener('pointercancel', handlePointerUp);
      };

      div.addEventListener('pointerdown', handlePointerDown);
      cleanupDrag = () => {
        div.removeEventListener('pointerdown', handlePointerDown);
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerUp);
        if (isDraggingRef.current) {
          isDraggingRef.current = false;
          map.setOptions({ draggable: true });
        }
      };
    }

    return () => {
      cleanupDrag();
      overlay.setMap(null);
      overlayRef.current = null;
      setContainer(null);
    };
  }, [map, coreLib, anchor, draggable, zIndex, title]);

  useEffect(() => {
    overlayRef.current?.draw();
  }, [position.lat, position.lng]);

  if (!container) return null;
  return createPortal(children, container);
}

function MapThemeSwitcher({
  theme,
  onChangeTheme,
  className = '',
  compact = false,
  collapsible = false,
}: {
  theme: MapCustomTheme;
  onChangeTheme: (t: MapCustomTheme) => void;
  className?: string;
  compact?: boolean;
  collapsible?: boolean;
}) {
  const [open, setOpen] = useState(!collapsible);
  const options: Array<{ id: MapCustomTheme; label: string }> = [
    { id: 'obsidian', label: 'داكن' },
    { id: 'eldawly', label: 'فاتح' },
    { id: 'satellite', label: 'قمر' },
  ];

  const isDarkSurface = theme !== 'eldawly';

  if (collapsible && !open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`pointer-events-auto z-20 flex h-10 w-10 items-center justify-center rounded-full border shadow-lift backdrop-blur-md transition active:scale-95 ${
          isDarkSurface
            ? 'border-white/15 bg-[#1C1A19]/90 text-white hover:text-[#F5C542]'
            : 'border-black/10 bg-white/95 text-[#111111] hover:text-[#E1262D]'
        } ${className}`}
        title="تغيير شكل الخريطة"
        aria-label="تغيير شكل الخريطة"
      >
        <Layers size={16} />
      </button>
    );
  }

  return (
    <div
      className={`pointer-events-auto z-20 inline-flex items-center gap-0.5 rounded-2xl border p-1 shadow-lift backdrop-blur-md ${
        isDarkSurface
          ? 'border-white/15 bg-[#1C1A19]/90 text-white'
          : 'border-black/10 bg-white/95 text-[#111111]'
      } ${className}`}
      role="group"
      aria-label="تصميم الخريطة"
    >
      {(!compact || collapsible) && (
        <button
          type="button"
          onClick={() => {
            if (collapsible) setOpen(false);
          }}
          className={`flex h-8 w-7 items-center justify-center rounded-xl transition ${
            collapsible ? 'hover:bg-white/10' : 'pointer-events-none'
          }`}
          aria-label={collapsible ? 'إغلاق القائمة' : undefined}
        >
          <Layers
            size={13}
            className={`shrink-0 ${isDarkSurface ? 'text-[#F5C542]' : 'text-[#E1262D]'}`}
          />
        </button>
      )}
      {options.map((opt) => {
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => {
              onChangeTheme(opt.id);
              if (collapsible) setOpen(false);
            }}
            className={`min-h-[32px] whitespace-nowrap shrink-0 rounded-xl px-2 sm:px-2.5 text-[10px] sm:text-[11px] font-black transition active:scale-95 ${
              active
                ? 'bg-[#E1262D] text-white shadow-xs'
                : isDarkSurface
                  ? 'text-slate-300 hover:bg-white/10 hover:text-white'
                  : 'text-slate-600 hover:bg-black/5 hover:text-[#111111]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function MapFallbackCard({
  message,
  heightClass = 'h-72',
  coords,
  showDirectionsLink = true,
}: {
  message: string;
  heightClass?: string;
  coords?: GeoPoint;
  showDirectionsLink?: boolean;
}) {
  const target = coords || TANTA_CENTER;
  const directionsHref = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}`;
  return (
    <div
      className={`relative flex ${heightClass} w-full flex-col items-center justify-center overflow-hidden rounded-3xl border border-black/8 bg-gradient-to-br from-[#F2EFE9] via-[#FAF8F5] to-[#EAE6DE] p-4 text-center text-[#111111] dark:border-white/10 dark:from-[#0F1420] dark:via-[#131A29] dark:to-[#1D1118] dark:text-white`}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(17,17,17,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(17,17,17,0.06) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
        }}
      />
      <div className="pointer-events-none absolute h-52 w-52 rounded-full border border-[#E1262D]/20" />
      <div className="pointer-events-none absolute h-32 w-32 rounded-full border border-[#F5C542]/30" />
      <div className="relative z-10 flex flex-col items-center gap-1.5">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-white bg-[#E1262D] text-white shadow-lift">
          <MapPin size={22} />
        </div>
        <p className="mt-1 max-w-xs text-xs font-black">{message}</p>
        <p className="text-[11px] font-semibold text-slate-500 tabular-nums dark:text-slate-400" dir="ltr">
          {target.lat.toFixed(5)}, {target.lng.toFixed(5)}
        </p>
        {showDirectionsLink && (
          <a
            href={directionsHref}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-black/10 bg-white px-3.5 py-1.5 text-[11px] font-extrabold text-[#E1262D] shadow-xs transition hover:bg-[#F7F3EC] dark:border-white/15 dark:bg-white/10 dark:text-[#F5C542]"
          >
            <ExternalLink size={12} />
            افتح الموقع في خرائط جوجل
          </a>
        )}
      </div>
    </div>
  );
}

function MapZoomControls({
  className = 'top-3 left-3',
  isDarkSurface = false,
}: {
  className?: string;
  isDarkSurface?: boolean;
}) {
  const map = useMap();
  const zoomBy = (delta: number) => {
    if (!map) return;
    const current = map.getZoom() ?? 15;
    map.setZoom(Math.max(10, Math.min(20, current + delta)));
  };
  return (
    <div
      className={`absolute z-10 flex flex-col overflow-hidden rounded-2xl border shadow-lift backdrop-blur-md ${
        isDarkSurface
          ? 'border-white/15 bg-[#11141D]/85 text-white'
          : 'border-black/10 bg-white/92 text-[#111111]'
      } ${className}`}
    >
      <button
        type="button"
        onClick={() => zoomBy(1)}
        className="flex h-10 w-10 items-center justify-center transition hover:text-[#E1262D] active:scale-90"
        aria-label="تكبير الخريطة"
      >
        <Plus size={16} />
      </button>
      <div className={`h-px w-full ${isDarkSurface ? 'bg-white/15' : 'bg-black/10'}`} />
      <button
        type="button"
        onClick={() => zoomBy(-1)}
        className="flex h-10 w-10 items-center justify-center transition hover:text-[#E1262D] active:scale-90"
        aria-label="تصغير الخريطة"
      >
        <Minus size={16} />
      </button>
    </div>
  );
}

export interface RouteMetrics {
  distanceMeters: number;
  durationMillis: number;
  distanceText: string;
  durationMinutes: number;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function RouteRenderer({
  origin,
  destination,
  onRouteMetrics,
  isDarkSurface = false,
}: {
  origin: GeoPoint;
  destination: GeoPoint;
  onRouteMetrics?: (metrics: RouteMetrics | null) => void;
  isDarkSurface?: boolean;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const animTimerRef = useRef<number | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const onMetricsRef = useRef(onRouteMetrics);
  onMetricsRef.current = onRouteMetrics;

  const qOriginLat = Math.round(origin.lat * 1000) / 1000;
  const qOriginLng = Math.round(origin.lng * 1000) / 1000;
  const qDestLat = Math.round(destination.lat * 1000) / 1000;
  const qDestLng = Math.round(destination.lng * 1000) / 1000;

  const clearPolylines = useCallback(() => {
    if (animTimerRef.current !== null) {
      window.clearInterval(animTimerRef.current);
      animTimerRef.current = null;
    }
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
  }, []);

  useEffect(() => {
    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${qOriginLat},${qOriginLng}->${qDestLat},${qDestLng}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey && polylinesRef.current.length > 0) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      clearPolylines();
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: origin.lat, lng: origin.lng },
        destination: { lat: destination.lat, lng: destination.lng },
        travelMode: 'DRIVING' as google.maps.TravelModeString,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (!routes || routes.length === 0) return;
        const route = routes[0];
        const path = route.path;

        clearPolylines();

        const created: google.maps.Polyline[] = [];
        if (path && path.length > 0) {
          const glowLine = new google.maps.Polyline({
            path,
            strokeColor: '#E1262D',
            strokeOpacity: isDarkSurface ? 0.16 : 0.2,
            strokeWeight: 11,
            geodesic: true,
            clickable: false,
            zIndex: 1,
            map,
          });
          const casingLine = new google.maps.Polyline({
            path,
            strokeColor: isDarkSurface ? '#161413' : '#FFFFFF',
            strokeOpacity: isDarkSurface ? 0.55 : 0.9,
            strokeWeight: 7.5,
            geodesic: true,
            clickable: false,
            zIndex: 2,
            map,
          });
          const coreLine = new google.maps.Polyline({
            path,
            strokeColor: '#E1262D',
            strokeOpacity: 1,
            strokeWeight: 4.5,
            geodesic: true,
            clickable: false,
            zIndex: 3,
            map,
          });

          created.push(glowLine, casingLine, coreLine);
        } else {
          const fallbackPolylines = route.createPolylines();
          fallbackPolylines.forEach((polyline: google.maps.Polyline) => {
            polyline.setOptions({
              strokeColor: '#E1262D',
              strokeOpacity: 0.96,
              strokeWeight: 5.5,
            });
            polyline.setMap(map);
          });
          created.push(...fallbackPolylines);
        }

        polylinesRef.current = created;

        if (route.viewport) {
          map.fitBounds(route.viewport, 52);
        }

        const meters = Number(route.distanceMeters ?? 0);
        const millis = Number(route.durationMillis ?? 0);
        if (meters > 0 || millis > 0) {
          onMetricsRef.current?.({
            distanceMeters: meters,
            durationMillis: millis,
            distanceText: formatDistance(meters / 1000),
            durationMinutes: Math.max(2, Math.round(millis / 60_000)),
          });
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        console.error('Route computation failed:', error);
        const fallbackKm = distanceKm(origin, destination);
        onMetricsRef.current?.({
          distanceMeters: Math.round(fallbackKm * 1000),
          durationMillis: etaMinutesFromDistance(fallbackKm) * 60_000,
          distanceText: formatDistance(fallbackKm),
          durationMinutes: etaMinutesFromDistance(fallbackKm),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, qOriginLat, qOriginLng, qDestLat, qDestLng, origin, destination, clearPolylines, isDarkSurface]);

  useEffect(() => {
    return () => {
      clearPolylines();
    };
  }, [clearPolylines]);

  return null;
}

function MapBoundsController({
  points,
  recenterSignal,
}: {
  points: GeoPoint[];
  recenterSignal: number;
}) {
  const map = useMap();
  const pointsKey = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|');

  useEffect(() => {
    if (!map || points.length === 0) return;
    if (points.length === 1) {
      map.panTo(points[0]);
      map.setZoom(15.5);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    points.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, 58);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, recenterSignal, pointsKey]);

  return null;
}

function CustomerDestinationBeacon({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className="relative flex items-center justify-center" aria-label="موقع التوصيل">
        <div className="h-7 w-7 rounded-full bg-white/15" />
        <div className="absolute flex h-[18px] w-[18px] items-center justify-center rounded-full bg-white shadow-lift">
          <span className="h-2 w-2 rounded-full bg-[#161413]" />
        </div>
      </div>
    );
  }
  return (
    <div className="relative flex flex-col items-center">
      <div className="relative flex items-center justify-center">
        <div className="h-8 w-8 rounded-full bg-white/18" />
        <div className="absolute flex h-5 w-5 items-center justify-center rounded-full bg-white shadow-lift">
          <span className="h-2.5 w-2.5 rounded-full bg-[#161413]" />
        </div>
      </div>
      <span className="mt-1 whitespace-nowrap rounded-lg bg-[#161413]/92 px-2 py-0.5 text-[10px] font-black text-white shadow-sm ring-1 ring-white/10 backdrop-blur">
        العميل
      </span>
    </div>
  );
}

function VendorPickupBeacon({ name, compact = false }: { name?: string | null; compact?: boolean }) {
  if (compact) {
    return (
      <div className="relative flex items-center justify-center" title={name || 'نقطة الاستلام'}>
        <div className="h-11 w-11 rounded-full bg-[#F5C542]/22" />
        <div className="absolute h-[18px] w-[18px] rounded-full bg-[#F5C542] shadow-[0_0_14px_rgba(245,197,66,0.55)]" />
      </div>
    );
  }
  return (
    <div className="relative flex flex-col items-center">
      <div className="relative flex items-center justify-center">
        <div className="h-11 w-11 rounded-full bg-[#F5C542]/24" />
        <div className="absolute flex h-6 w-6 items-center justify-center rounded-full bg-[#F5C542] text-[#161413] shadow-lift">
          <StoreIcon size={12} />
        </div>
      </div>
      {name && (
        <span className="mt-1 max-w-[100px] truncate whitespace-nowrap rounded-lg bg-[#161413]/92 px-2 py-0.5 text-[10px] font-black text-[#F5C542] shadow-sm ring-1 ring-white/10 backdrop-blur">
          {name}
        </span>
      )}
    </div>
  );
}

function CourierLiveBeacon({ label, compact = false }: { label?: string | null; compact?: boolean }) {
  return (
    <div className="relative flex flex-col items-center">
      <div className="relative flex items-center justify-center">
        <div className="absolute h-[52px] w-[52px] animate-pulse-ring rounded-full bg-[#E1262D]/30" />
        <div className="h-11 w-11 rounded-full bg-[#E1262D]/24" />
        <div
          className={`absolute flex items-center justify-center rounded-full border-[2.5px] border-white bg-[#E1262D] shadow-lift ${
            compact ? 'h-[22px] w-[22px]' : 'h-7 w-7 text-white'
          }`}
        >
          {!compact && <Bike size={14} />}
        </div>
      </div>
      {!compact && label && (
        <span className="mt-1 whitespace-nowrap rounded-lg bg-[#E1262D] px-2 py-0.5 text-[10px] font-black text-white shadow-sm">
          {label}
        </span>
      )}
    </div>
  );
}

function PrecisionPickerPin({ inZone }: { inZone: boolean }) {
  return (
    <div className="relative flex flex-col items-center">
      <div className="relative flex items-center justify-center">
        <div
          className={`h-12 w-12 rounded-full ${
            inZone ? 'bg-[#E1262D]/25' : 'bg-amber-400/25'
          }`}
        />
        <div
          className={`absolute flex h-7 w-7 items-center justify-center rounded-full border-[2.5px] border-white shadow-lift transition-transform hover:scale-105 ${
            inZone ? 'bg-[#E1262D] text-white' : 'bg-amber-500 text-[#161413]'
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-white" />
        </div>
      </div>
      <div className="mt-0.5 h-1.5 w-3 rounded-full bg-black/50 blur-[1px]" />
    </div>
  );
}

export function TrackingMap({
  customerPos,
  courierPos,
  vendorPos,
  courierName,
  vendorName,
  onRouteMetrics,
  heightClass = 'h-72 sm:h-80',
  variant = 'default',
  onBack,
  statusLabel,
  statusTone = 'amber',
}: {
  customerPos: GeoPoint;
  courierPos?: GeoPoint | null;
  vendorPos?: GeoPoint | null;
  courierName?: string | null;
  vendorName?: string | null;
  onRouteMetrics?: (metrics: RouteMetrics | null) => void;
  dark?: boolean;
  heightClass?: string;
  variant?: 'default' | 'sheet-header';
  onBack?: () => void;
  statusLabel?: string;
  statusTone?: 'amber' | 'green' | 'red';
}) {
  const status = useApiLoadingStatus();
  const [recenterTick, setRecenterTick] = useState(0);
  const [internalMetrics, setInternalMetrics] = useState<RouteMetrics | null>(null);
  const { theme, setTheme, mapTypeId, styles, isDarkTheme } = useMapCustomTheme('obsidian');

  const handleMetrics = useCallback(
    (m: RouteMetrics | null) => {
      setInternalMetrics(m);
      onRouteMetrics?.(m);
    },
    [onRouteMetrics]
  );

  const isEditorial = variant === 'sheet-header';

  if (!MAPS_KEY) {
    return (
      <MapFallbackCard
        message="مفتاح Google Maps غير مضاف في البيئة — جاري استخدام الإحداثيات المباشرة"
        heightClass={heightClass}
        coords={courierPos || customerPos}
      />
    );
  }

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <MapFallbackCard
        message="تعذر تحميل خريطة Google Maps حالياً"
        heightClass={heightClass}
        coords={courierPos || customerPos}
      />
    );
  }

  const allPoints: GeoPoint[] = [customerPos];
  if (courierPos) allPoints.push(courierPos);
  if (vendorPos) allPoints.push(vendorPos);

  const fallbackKm = courierPos ? distanceKm(courierPos, customerPos) : null;
  const pillDist = internalMetrics?.distanceText || (fallbackKm !== null ? formatDistance(fallbackKm) : null);
  const pillEta =
    internalMetrics?.durationMinutes || (fallbackKm !== null ? etaMinutesFromDistance(fallbackKm) : null);

  return (
    <div
      className={`relative ${heightClass} w-full overflow-hidden ${
        isEditorial
          ? 'bg-[#161413] md:rounded-[28px]'
          : 'rounded-3xl border border-black/10 bg-[#161413] shadow-soft dark:border-white/10'
      }`}
    >
      {status === APILoadingStatus.LOADING && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#161413]/90">
          <Loader2 size={24} className="animate-spin text-[#E1262D]" />
        </div>
      )}

      {isEditorial && (
        <div className="pointer-events-none absolute inset-x-3 sm:inset-x-4 top-3 sm:top-4 z-20 flex items-center justify-between gap-2.5">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="pointer-events-auto flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#141211] shadow-lift transition active:scale-95"
              aria-label="رجوع"
            >
              <ChevronRight size={20} />
            </button>
          ) : (
            <span />
          )}
          {statusLabel && (
            <div
              className={`pointer-events-auto inline-flex max-w-[calc(100%-60px)] items-center gap-2 truncate whitespace-nowrap rounded-full px-3.5 sm:px-4 py-2 text-[11px] sm:text-xs font-black shadow-lift ${
                statusTone === 'green'
                  ? 'bg-emerald-400 text-[#141211]'
                  : statusTone === 'red'
                    ? 'bg-[#E1262D] text-white'
                    : 'bg-[#F5C542] text-[#141211]'
              }`}
            >
              <span className="truncate">{statusLabel}</span>
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${
                  statusTone === 'red' ? 'bg-white' : 'bg-[#E1262D]'
                }`}
              />
            </div>
          )}
        </div>
      )}

      <GoogleMap
        mapId={null}
        internalUsageAttributionIds={ATTRIBUTION_IDS}
        mapTypeId={mapTypeId}
        styles={styles}
        defaultCenter={courierPos || customerPos}
        defaultZoom={15}
        gestureHandling="greedy"
        disableDefaultUI
        className="h-full w-full"
      >
        <CustomStyleController mapTypeId={mapTypeId} styles={styles} />

        <MapPinOverlay
          position={customerPos}
          anchor={isEditorial ? 'center' : 'bottom'}
          title="موقع التوصيل"
          zIndex={12}
        >
          <CustomerDestinationBeacon compact={isEditorial} />
        </MapPinOverlay>

        {vendorPos && (
          <MapPinOverlay
            position={vendorPos}
            anchor="center"
            title={vendorName || 'المتجر'}
            zIndex={15}
          >
            <VendorPickupBeacon name={vendorName} compact={isEditorial} />
          </MapPinOverlay>
        )}

        {courierPos && (
          <MapPinOverlay
            position={courierPos}
            anchor={isEditorial ? 'center' : 'bottom'}
            title={courierName || 'المندوب'}
            zIndex={25}
          >
            <CourierLiveBeacon label={courierName || 'المندوب'} compact={isEditorial} />
          </MapPinOverlay>
        )}

        {courierPos && (
          <RouteRenderer
            origin={courierPos}
            destination={customerPos}
            onRouteMetrics={handleMetrics}
            isDarkSurface={isDarkTheme}
          />
        )}

        {!isEditorial && <MapZoomControls className="top-3 left-3" isDarkSurface={isDarkTheme} />}
        <MapBoundsController points={allPoints} recenterSignal={recenterTick} />
      </GoogleMap>

      <MapThemeSwitcher
        theme={theme}
        onChangeTheme={setTheme}
        compact
        collapsible={isEditorial}
        className={`absolute ${isEditorial ? 'bottom-9 right-3 sm:right-4 lg:bottom-4' : 'top-3 right-3'}`}
      />

      {!isEditorial && pillDist && pillEta && (
        <div
          className={`pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-black shadow-lift backdrop-blur-md ${
            isDarkTheme
              ? 'border-white/15 bg-[#1C1A19]/90 text-white'
              : 'border-black/10 bg-white/95 text-[#111111]'
          }`}
        >
          <Navigation size={14} className="text-[#E1262D]" />
          <span className="tabular-nums">{pillDist}</span>
          <span className="opacity-30">·</span>
          <span className="text-[#E1262D] tabular-nums">~{pillEta} د</span>
        </div>
      )}

      <button
        type="button"
        onClick={() => setRecenterTick((t) => t + 1)}
        className={`absolute ${
          isEditorial ? 'bottom-9 left-3 sm:left-4 lg:bottom-4' : 'bottom-3 left-3'
        } z-10 flex h-10 w-10 items-center justify-center rounded-full border shadow-lift backdrop-blur-md transition-transform hover:text-[#E1262D] active:scale-95 ${
          isDarkTheme
            ? 'border-white/15 bg-[#1C1A19]/90 text-white'
            : 'border-black/10 bg-white/95 text-[#111111]'
        }`}
        title="توسيط الخريطة"
        aria-label="توسيط الخريطة"
      >
        <Crosshair size={17} />
      </button>
    </div>
  );
}

// ---------- Places Autocomplete Hook (New Places API + Session Token) ----------
function serializeLatLngVal(pt: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined): string {
  if (!pt) return '';
  const lat = typeof pt.lat === 'function' ? pt.lat() : pt.lat;
  const lng = typeof pt.lng === 'function' ? pt.lng() : pt.lng;
  return `${lat},${lng}`;
}

function serializeBoundsLiteral(
  b: google.maps.LatLngBounds | google.maps.LatLngBoundsLiteral | null | undefined
): string {
  if (!b) return '';
  if (typeof (b as google.maps.LatLngBounds).toJSON === 'function') {
    const j = (b as google.maps.LatLngBounds).toJSON();
    return `${j.north},${j.south},${j.east},${j.west}`;
  }
  const lit = b as google.maps.LatLngBoundsLiteral;
  return `${lit.north},${lit.south},${lit.east},${lit.west}`;
}

function parseLatLng(val: unknown): GeoPoint | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null) {
    const obj = val as { lat?: unknown; lng?: unknown };
    const lat = typeof obj.lat === 'function' ? (obj.lat as () => number)() : Number(obj.lat);
    const lng = typeof obj.lng === 'function' ? (obj.lng as () => number)() : Number(obj.lng);
    if (!isNaN(lat) && !isNaN(lng)) {
      return { lat, lng };
    }
  }
  return null;
}

function useAutocompleteSuggestions(
  inputString: string,
  requestOptions: Partial<google.maps.places.AutocompleteRequest> = {}
) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const requestOptionsRef = useRef(requestOptions);
  useEffect(() => {
    requestOptionsRef.current = requestOptions;
  });

  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const trimmed = inputString.trim();
  const optionsKey = [
    requestOptions.language ?? '',
    requestOptions.region ?? '',
    requestOptions.includedRegionCodes?.join(',') ?? '',
    serializeLatLngVal(requestOptions.origin),
    serializeBoundsLiteral(requestOptions.locationRestriction as google.maps.LatLngBoundsLiteral | undefined),
    JSON.stringify(requestOptions.locationBias ?? ''),
  ].join('|');

  useEffect(() => {
    if (!placesLib) return;
    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${optionsKey}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      const rl = RateLimiter.consume('maps_autocomplete', { capacity: 16, refillPerSec: 4 });
      if (!rl.allowed) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request: google.maps.places.AutocompleteRequest = {
        ...requestOptionsRef.current,
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      };

      setIsLoading(true);
      setError(null);

      Breakers.maps
        .execute(() => AutocompleteSuggestion.fetchAutocompleteSuggestions(request))
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          setError(err instanceof Error ? err : new Error(String(err)));
          console.error('Autocomplete request failed:', err);
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, optionsKey]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return { suggestions, isLoading, error, resetSession };
}

function PickerCameraSync({ target, zoomTick = 0 }: { target: GeoPoint; zoomTick?: number }) {
  const map = useMap();
  const key = `${target.lat.toFixed(5)},${target.lng.toFixed(5)}`;
  useEffect(() => {
    if (!map) return;
    map.panTo(target);
    if (zoomTick > 0) {
      const curZoom = map.getZoom() || 15;
      if (curZoom < 16) map.setZoom(16);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, zoomTick]);
  return null;
}

function DeliveryZoneCirclesOverlay({ zones }: { zones: DeliveryZone[] }) {
  const map = useMap();
  const circlesRef = useRef<google.maps.Circle[]>([]);

  useEffect(() => {
    circlesRef.current.forEach((c) => c.setMap(null));
    circlesRef.current = [];
    if (!map) return;

    const active = zones.filter((z) => z.isActive);
    const created: google.maps.Circle[] = [];
    active.forEach((z) => {
      created.push(
        new google.maps.Circle({
          center: { lat: z.lat, lng: z.lng },
          radius: z.radiusKm * 1000,
          strokeColor: '#10B981',
          strokeOpacity: 0.55,
          strokeWeight: 1.8,
          fillColor: '#10B981',
          fillOpacity: 0.06,
          clickable: false,
          map,
        })
      );
      if (z.radiusKm >= 1.5) {
        created.push(
          new google.maps.Circle({
            center: { lat: z.lat, lng: z.lng },
            radius: z.radiusKm * 550,
            strokeColor: '#34D399',
            strokeOpacity: 0.18,
            strokeWeight: 1,
            fillOpacity: 0,
            clickable: false,
            map,
          })
        );
      }
    });
    circlesRef.current = created;

    return () => {
      circlesRef.current.forEach((c) => c.setMap(null));
      circlesRef.current = [];
    };
  }, [map, zones]);

  return null;
}

function extractReadableAddressFromResults(results: google.maps.GeocoderResult[]): string {
  if (!results || results.length === 0) return '';

  for (const r of results) {
    if (r.types?.includes('plus_code')) continue;
    const cleaned = cleanAddressText(r.formatted_address);
    if (cleaned && cleaned.length >= 4) {
      return cleaned;
    }
  }

  for (const r of results) {
    const comps = r.address_components || [];
    const wantedTypes = ['route', 'street_address', 'neighborhood', 'sublocality_level_1', 'sublocality', 'locality'];
    const parts: string[] = [];
    for (const t of wantedTypes) {
      const hit = comps.find((c) => c.types.includes(t) && !c.types.includes('plus_code'));
      const val = cleanAddressText(hit?.long_name);
      if (val && !parts.includes(val)) parts.push(val);
    }
    if (parts.length > 0) return parts.join('، ');
  }

  const fallback = cleanAddressText(results[0]?.formatted_address);
  return fallback || 'وسط البلد، طنطا';
}

export function AddressMapPicker({
  value,
  onChange,
  onAddressLabel,
  zones,
  heightClass = 'h-64',
  variant = 'default',
  onBack,
  hideDetectedBanner = false,
}: {
  value: GeoPoint;
  onChange: (pt: GeoPoint) => void;
  onAddressLabel?: (text: string) => void;
  zones?: DeliveryZone[];
  dark?: boolean;
  heightClass?: string;
  variant?: 'default' | 'sheet-header';
  onBack?: () => void;
  hideDetectedBanner?: boolean;
}) {
  const status = useApiLoadingStatus();
  const placesLib = useMapsLibrary('places');
  const geocodingLib = useMapsLibrary('geocoding');
  const geocoderRef = useRef<google.maps.Geocoder | null>(null);
  const onAddressLabelRef = useRef(onAddressLabel);
  onAddressLabelRef.current = onAddressLabel;

  const { theme, setTheme, mapTypeId, styles, isDarkTheme } = useMapCustomTheme('obsidian');

  const [search, setSearch] = useState('');
  const [locating, setLocating] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [detectedAddress, setDetectedAddress] = useState<string>('');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [zoomTick, setZoomTick] = useState(0);
  const activeZones = useMemo(
    () => (zones && zones.length > 0 ? zones : getSavedDeliveryZones()),
    [zones]
  );
  const zoneCheck = isPointInActiveZones(value, activeZones);

  const zoneAutocompleteOpts = useMemo<Partial<google.maps.places.AutocompleteRequest>>(
    () => ({
      language: 'ar',
      region: 'EG',
      includedRegionCodes: ['eg'],
      origin: getPrimaryActiveZoneCenter(activeZones),
      locationRestriction: getActiveZonesBounds(activeZones),
    }),
    [activeZones]
  );

  const { suggestions, isLoading, resetSession } = useAutocompleteSuggestions(search, zoneAutocompleteOpts);

  const filteredSuggestions = useMemo(
    () =>
      suggestions.filter((s) => {
        const text = s.placePrediction?.text?.text || '';
        return text && !isLikelyOutsideServiceCity(text);
      }),
    [suggestions]
  );

  useEffect(() => {
    if (geocodingLib && !geocoderRef.current) {
      geocoderRef.current = new geocodingLib.Geocoder();
    }
  }, [geocodingLib]);

  const reverseGeocodePoint = useCallback(async (pt: GeoPoint) => {
    if (!geocoderRef.current) return;
    setGeocoding(true);
    try {
      const res = await Breakers.maps.execute(() =>
        geocoderRef.current!.geocode({
          location: { lat: pt.lat, lng: pt.lng },
          language: 'ar',
          region: 'EG',
        })
      );
      const cleaned = extractReadableAddressFromResults(res.results || []);
      if (cleaned) {
        setDetectedAddress(cleaned);
        onAddressLabelRef.current?.(cleaned);
      }
    } catch (err) {
      console.warn('Reverse geocoding failed:', err);
    } finally {
      setGeocoding(false);
    }
  }, []);

  const updatePoint = useCallback(
    (pt: GeoPoint) => {
      setGpsError(null);
      onChange(pt);
      void reverseGeocodePoint(pt);
    },
    [onChange, reverseGeocodePoint]
  );

  const handleSelectSuggestion = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!placesLib || !suggestion.placePrediction) return;
    const place = suggestion.placePrediction.toPlace();
    try {
      await place.fetchFields({
        fields: ['location', 'formattedAddress', 'displayName'],
      });
      if (place.location) {
        const pt = { lat: place.location.lat(), lng: place.location.lng() };
        onChange(pt);
        setZoomTick((t) => t + 1);
        const check = isPointInActiveZones(pt, activeZones);
        setGpsError(check.inZone ? null : OUT_OF_ZONE_MESSAGE);
      }
      const rawLabel = place.formattedAddress || place.displayName || suggestion.placePrediction.text.text;
      const label = cleanAddressText(rawLabel) || rawLabel;
      if (label) {
        setDetectedAddress(label);
        onAddressLabelRef.current?.(label);
      }
      setSearch('');
      resetSession();
    } catch (err) {
      console.error('Place detail fetch failed:', err);
    }
  };

  const handleUseGps = async () => {
    setLocating(true);
    setGpsError(null);
    try {
      const pt = await getCurrentPosition();
      updatePoint(pt);
      setZoomTick((t) => t + 1);
      const check = isPointInActiveZones(pt, activeZones);
      if (!check.inZone) {
        setGpsError(OUT_OF_ZONE_MESSAGE);
      }
    } catch (err) {
      setGpsError(err instanceof Error ? err.message : 'تعذر تحديد الموقع');
    } finally {
      setLocating(false);
    }
  };

  const isSheetHeader = variant === 'sheet-header';

  const searchBarNode = MAPS_KEY && (
    <div className={isSheetHeader ? 'relative min-w-0 flex-1' : 'relative'}>
      <div className="relative">
        <Search
          size={16}
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${
            isSheetHeader ? 'left-3.5 text-[#E1262D]' : 'right-3.5 text-dawly-500'
          }`}
        />
        <input
          value={search}
          onInput={(e: FormEvent<HTMLInputElement>) => setSearch(e.currentTarget.value)}
          placeholder="ابحث عن شارع في نطاق التوصيل..."
          className={
            isSheetHeader
              ? isDarkTheme
                ? 'h-10 sm:h-11 w-full rounded-full border border-white/15 bg-[#1C1A19]/90 pr-3.5 sm:pr-4 pl-10 text-xs font-bold text-white shadow-lift backdrop-blur-md outline-none placeholder:text-stone-400 focus:ring-2 focus:ring-[#E1262D]/50'
                : 'h-10 sm:h-11 w-full rounded-full border border-black/10 bg-white/95 pr-3.5 sm:pr-4 pl-10 text-xs font-bold text-[#111111] shadow-lift backdrop-blur-md outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-[#E1262D]/30'
              : 'input-field pr-10 pl-10 py-2.5 text-xs'
          }
        />
        {isLoading && (
          <Loader2
            size={15}
            className={`absolute top-1/2 -translate-y-1/2 animate-spin text-[#E1262D] ${
              isSheetHeader ? 'right-3.5' : 'left-3.5'
            }`}
          />
        )}
      </div>
      {filteredSuggestions.length > 0 ? (
        <ul className="absolute z-30 mt-1.5 max-h-48 w-full overflow-y-auto rounded-2xl border border-black/10 bg-white/95 p-1.5 text-[#111111] shadow-lift backdrop-blur-md dark:border-white/15 dark:bg-[#11141D]/95 dark:text-white">
          {filteredSuggestions.map((s) => {
            const pred = s.placePrediction;
            if (!pred) return null;
            const cleanPred = cleanAddressText(pred.text.text) || pred.text.text;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => void handleSelectSuggestion(s)}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-right text-xs font-bold transition-colors hover:bg-red-50 dark:hover:bg-white/10"
                >
                  <MapPin size={14} className="shrink-0 text-[#E1262D]" />
                  <span className="line-clamp-1">{cleanPred}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : search.trim().length >= 2 && !isLoading ? (
        <div className="absolute z-30 mt-1.5 w-full rounded-2xl border border-black/10 bg-white/95 px-3.5 py-2.5 text-right text-xs font-bold text-slate-500 shadow-lift backdrop-blur-md dark:border-white/15 dark:bg-[#11141D]/95 dark:text-slate-300">
          لا توجد شوارع مطابقة داخل نطاق التوصيل المتاح
        </div>
      ) : null}
    </div>
  );

  return (
    <div className={isSheetHeader ? 'relative' : 'space-y-2.5'}>
      {!isSheetHeader && searchBarNode}

      {!MAPS_KEY || status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE ? (
        <MapFallbackCard
          message={!MAPS_KEY ? 'مفتاح الخريطة غير متاح — استخدم GPS لتحديد موقعك' : 'تعذر تحميل الخريطة'}
          heightClass={heightClass}
          coords={value}
        />
      ) : (
        <div
          className={`relative ${heightClass} w-full overflow-hidden ${
            isSheetHeader
              ? 'bg-[#161413] md:rounded-[28px]'
              : 'rounded-3xl border border-black/10 bg-[#161413] shadow-soft dark:border-white/10'
          }`}
        >
          {isSheetHeader && (
            <div className="pointer-events-none absolute inset-x-3 sm:inset-x-4 top-3 sm:top-4 z-20 flex items-center gap-2 sm:gap-2.5">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="pointer-events-auto flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#141211] shadow-lift transition active:scale-95"
                  aria-label="رجوع"
                >
                  <ChevronRight size={20} />
                </button>
              )}
              <div className="pointer-events-auto min-w-0 flex-1">{searchBarNode}</div>
            </div>
          )}

          <GoogleMap
            mapId={null}
            internalUsageAttributionIds={ATTRIBUTION_IDS}
            mapTypeId={mapTypeId}
            styles={styles}
            defaultCenter={value}
            defaultZoom={15.5}
            gestureHandling="greedy"
            disableDefaultUI
            onClick={(e) => {
              const pt = parseLatLng(e.detail.latLng);
              if (pt) {
                updatePoint(pt);
              }
            }}
            className="h-full w-full"
          >
            <CustomStyleController mapTypeId={mapTypeId} styles={styles} />

            <MapPinOverlay
              position={value}
              anchor="center"
              draggable
              onDragEnd={updatePoint}
              zIndex={20}
              title="اسحب لتحديد العنوان"
            >
              <PrecisionPickerPin inZone={zoneCheck.inZone} />
            </MapPinOverlay>

            <DeliveryZoneCirclesOverlay zones={activeZones} />
            {!isSheetHeader && <MapZoomControls className="top-3 left-3" isDarkSurface={isDarkTheme} />}
            <PickerCameraSync target={value} zoomTick={zoomTick} />
          </GoogleMap>

          <MapThemeSwitcher
            theme={theme}
            onChangeTheme={setTheme}
            compact
            collapsible={isSheetHeader}
            className={`absolute ${isSheetHeader ? 'bottom-9 left-3 sm:left-4 lg:bottom-4' : 'bottom-3 right-3'}`}
          />

          <button
            type="button"
            onClick={() => void handleUseGps()}
            disabled={locating}
            className={`absolute ${
              isSheetHeader ? 'bottom-9 right-3 sm:right-4 lg:bottom-4' : 'bottom-3 left-3'
            } z-10 inline-flex min-h-[40px] sm:min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-2xl border px-3 sm:px-3.5 py-2 text-xs font-black shadow-lift backdrop-blur-md transition-transform active:scale-95 disabled:opacity-70 ${
              isDarkTheme
                ? 'border-white/15 bg-[#1C1A19]/90 text-white hover:text-[#F5C542]'
                : 'border-black/10 bg-white/95 text-[#111111] hover:text-[#E1262D]'
            }`}
          >
            {locating ? (
              <Loader2 size={14} className="animate-spin text-[#E1262D]" />
            ) : (
              <Crosshair size={14} className="text-[#E1262D]" />
            )}
            {locating ? 'جاري التحديد...' : 'موقعي'}
          </button>

          {gpsError && isSheetHeader && (
            <div
              role="alert"
              className="pointer-events-auto absolute inset-x-3 sm:inset-x-4 top-[60px] sm:top-[68px] z-20 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50/95 px-3 py-2 text-[11px] font-extrabold text-red-700 shadow-lift backdrop-blur-md dark:border-red-900/60 dark:bg-red-950/90 dark:text-red-200"
            >
              <AlertCircle size={14} className="shrink-0 text-[#E1262D]" />
              <span className="flex-1">{gpsError}</span>
            </div>
          )}

          {!isSheetHeader && !hideDetectedBanner && (
            <div className="pointer-events-none absolute top-3 right-3 z-10 max-w-[calc(100%-64px)] truncate rounded-xl border border-white/15 bg-[#1C1A19]/90 px-3 py-1.5 text-[11px] font-bold text-white backdrop-blur-md">
              اضغط أو اسحب الدبوس لتحديد مكانك بدقة
            </div>
          )}
        </div>
      )}

      {!hideDetectedBanner && !isSheetHeader && (geocoding || detectedAddress) && (
        <div className="flex items-center gap-2 rounded-2xl border border-dawly-100 bg-dawly-50/70 px-3.5 py-2.5 text-xs dark:border-dawly-900/40 dark:bg-dawly-950/30">
          {geocoding ? (
            <>
              <Loader2 size={14} className="shrink-0 animate-spin text-dawly-500" />
              <span className="font-bold text-gray-600 dark:text-gray-300">جاري قراءة اسم الشارع من الخريطة...</span>
            </>
          ) : (
            <>
              <MapPin size={14} className="shrink-0 text-dawly-500" />
              <span className="line-clamp-2 flex-1 font-bold text-gray-800 dark:text-gray-100">
                {detectedAddress}
              </span>
            </>
          )}
        </div>
      )}

      {gpsError && !isSheetHeader && <p className="px-4 pt-1 text-xs font-bold text-red-500">{gpsError}</p>}

      {!isSheetHeader &&
        (!zoneCheck.inZone ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-extrabold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
            <div>
              <div>{OUT_OF_ZONE_MESSAGE}</div>
              <div className="mt-0.5 text-[11px] font-semibold opacity-90">
                حرّك الدبوس داخل المنطقة المظللة بالأخضر على الخريطة عشان نقدر نوصلك.
              </div>
            </div>
          </div>
        ) : zoneCheck.zoneName ? (
          <div className="px-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
            ✓ الموقع داخل نطاق التوصيل: {zoneCheck.zoneName}
          </div>
        ) : null)}
    </div>
  );
}

export function MiniLocationMap({
  destination,
  courierPos,
  heightClass = 'h-48',
  showDirectionsLink = false,
}: {
  destination: GeoPoint;
  courierPos?: GeoPoint | null;
  dark?: boolean;
  heightClass?: string;
  showDirectionsLink?: boolean;
}) {
  const status = useApiLoadingStatus();
  const { theme, setTheme, mapTypeId, styles, isDarkTheme } = useMapCustomTheme('obsidian');

  if (!MAPS_KEY || status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <MapFallbackCard
        message="موقع التوصيل المحدد — طنطا"
        heightClass={heightClass}
        coords={destination}
        showDirectionsLink={showDirectionsLink}
      />
    );
  }

  const points: GeoPoint[] = [destination];
  if (courierPos) points.push(courierPos);

  const directionsHref = `https://www.google.com/maps/dir/?api=1&destination=${destination.lat},${destination.lng}`;

  return (
    <div className={`relative ${heightClass} w-full overflow-hidden rounded-3xl border border-black/10 bg-[#161413] shadow-soft dark:border-white/10`}>
      <GoogleMap
        mapId={null}
        internalUsageAttributionIds={ATTRIBUTION_IDS}
        mapTypeId={mapTypeId}
        styles={styles}
        defaultCenter={destination}
        defaultZoom={15}
        gestureHandling="cooperative"
        disableDefaultUI
        className="h-full w-full"
      >
        <CustomStyleController mapTypeId={mapTypeId} styles={styles} />
        <MapPinOverlay position={destination} anchor="center" title="العميل" zIndex={12}>
          <CustomerDestinationBeacon />
        </MapPinOverlay>
        {courierPos && (
          <MapPinOverlay position={courierPos} anchor="center" title="موقعك" zIndex={20}>
            <CourierLiveBeacon />
          </MapPinOverlay>
        )}
        <MapBoundsController points={points} recenterSignal={0} />
      </GoogleMap>

      <MapThemeSwitcher
        theme={theme}
        onChangeTheme={setTheme}
        compact
        collapsible
        className="absolute top-2.5 right-2.5"
      />

      {showDirectionsLink && (
        <a
          href={directionsHref}
          target="_blank"
          rel="noopener noreferrer"
          className={`absolute bottom-2.5 left-2.5 z-10 inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-[11px] font-extrabold shadow-lift backdrop-blur-md transition active:scale-95 ${
            isDarkTheme
              ? 'border-white/15 bg-[#1C1A19]/90 text-[#F5C542]'
              : 'border-black/10 bg-white/95 text-[#E1262D]'
          }`}
        >
          <ExternalLink size={12} />
          افتح في خرائط جوجل
        </a>
      )}
    </div>
  );
}

export function CourierRouteMap({
  courierPos,
  pickupPos,
  customerPos,
  stage,
  vendorName,
  customerLabel,
  heightClass = 'h-64',
}: {
  courierPos: GeoPoint;
  pickupPos?: GeoPoint | null;
  customerPos?: GeoPoint | null;
  stage: 'idle' | 'to_pickup' | 'to_customer';
  vendorName?: string | null;
  customerLabel?: string | null;
  dark?: boolean;
  heightClass?: string;
}) {
  const status = useApiLoadingStatus();
  const [recenterTick, setRecenterTick] = useState(0);
  const [metrics, setMetrics] = useState<RouteMetrics | null>(null);
  const { theme, setTheme, mapTypeId, styles, isDarkTheme } = useMapCustomTheme('obsidian');

  const activeTarget: GeoPoint | null =
    stage === 'to_pickup'
      ? pickupPos || customerPos || null
      : stage === 'to_customer'
        ? customerPos || pickupPos || null
        : customerPos || pickupPos || null;

  if (!MAPS_KEY || status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <MapFallbackCard
        message={
          stage === 'to_pickup'
            ? `اتجه لنقطة الاستلام: ${vendorName || 'المتجر'}`
            : stage === 'to_customer'
              ? `اتجه لعنوان العميل: ${customerLabel || ''}`
              : 'موقعك الحالي على الخريطة — طنطا'
        }
        heightClass={heightClass}
        coords={activeTarget || courierPos}
        showDirectionsLink={Boolean(activeTarget)}
      />
    );
  }

  const allPoints: GeoPoint[] = [courierPos];
  if (pickupPos) allPoints.push(pickupPos);
  if (customerPos) allPoints.push(customerPos);

  const fallbackKm = activeTarget ? distanceKm(courierPos, activeTarget) : null;
  const distText = metrics?.distanceText || (fallbackKm !== null ? formatDistance(fallbackKm) : null);
  const etaMins =
    metrics?.durationMinutes || (fallbackKm !== null ? etaMinutesFromDistance(fallbackKm) : null);

  const navHref = activeTarget
    ? `https://www.google.com/maps/dir/?api=1&origin=${courierPos.lat},${courierPos.lng}&destination=${activeTarget.lat},${activeTarget.lng}&travelmode=driving`
    : null;

  const stageLabel =
    stage === 'to_pickup'
      ? `إلى الاستلام${vendorName ? `: ${vendorName}` : ''}`
      : stage === 'to_customer'
        ? `إلى العميل${customerLabel ? `: ${customerLabel}` : ''}`
        : 'موقعك الحالي';

  return (
    <div className={`relative ${heightClass} w-full overflow-hidden rounded-3xl border border-black/10 bg-[#161413] shadow-soft dark:border-white/10`}>
      {status === APILoadingStatus.LOADING && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#161413]/90">
          <Loader2 size={24} className="animate-spin text-[#E1262D]" />
        </div>
      )}

      <GoogleMap
        mapId={null}
        internalUsageAttributionIds={ATTRIBUTION_IDS}
        mapTypeId={mapTypeId}
        styles={styles}
        defaultCenter={courierPos}
        defaultZoom={15}
        gestureHandling="greedy"
        disableDefaultUI
        className="h-full w-full"
      >
        <CustomStyleController mapTypeId={mapTypeId} styles={styles} />

        <MapPinOverlay position={courierPos} anchor="center" title="موقعك الحالي" zIndex={25}>
          <CourierLiveBeacon label="أنت" />
        </MapPinOverlay>

        {pickupPos && (
          <MapPinOverlay position={pickupPos} anchor="center" title={vendorName || 'نقطة الاستلام'} zIndex={15}>
            <VendorPickupBeacon name={vendorName || 'الاستلام'} />
          </MapPinOverlay>
        )}

        {customerPos && (
          <MapPinOverlay position={customerPos} anchor="center" title="العميل" zIndex={12}>
            <CustomerDestinationBeacon />
          </MapPinOverlay>
        )}

        {activeTarget && (
          <RouteRenderer
            origin={courierPos}
            destination={activeTarget}
            onRouteMetrics={setMetrics}
            isDarkSurface={isDarkTheme}
          />
        )}

        <MapZoomControls className="top-3 left-3" isDarkSurface={isDarkTheme} />
        <MapBoundsController points={allPoints} recenterSignal={recenterTick} />
      </GoogleMap>

      <div className="pointer-events-none absolute top-3 right-3 z-10 flex max-w-[74%] flex-col items-start gap-2">
        <div
          className={`max-w-full truncate rounded-full px-3.5 py-1.5 text-[11px] font-black shadow-lift ${
            isDarkTheme
              ? 'bg-[#F5C542] text-[#141211]'
              : 'border border-black/10 bg-white/95 text-[#111111]'
          }`}
        >
          {stageLabel}
        </div>
        <MapThemeSwitcher theme={theme} onChangeTheme={setTheme} compact collapsible />
      </div>

      {distText && etaMins && activeTarget && (
        <div
          className={`pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-black shadow-lift backdrop-blur-md ${
            isDarkTheme
              ? 'border-white/15 bg-[#1C1A19]/90 text-white'
              : 'border-black/10 bg-white/95 text-[#111111]'
          }`}
        >
          <Navigation size={14} className="text-[#E1262D]" />
          <span className="tabular-nums">{distText}</span>
          <span className="opacity-30">·</span>
          <span className="text-[#E1262D] tabular-nums">~{etaMins} د</span>
        </div>
      )}

      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2">
        {navHref && (
          <a
            href={navHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-2xl bg-[#E1262D] px-3.5 py-2 text-[11px] font-black text-white shadow-lift transition hover:brightness-110 active:scale-95"
          >
            <ExternalLink size={13} />
            ابدأ الملاحة
          </a>
        )}
        <button
          type="button"
          onClick={() => setRecenterTick((t) => t + 1)}
          className={`flex h-10 w-10 items-center justify-center rounded-2xl border shadow-lift backdrop-blur-md transition-transform active:scale-95 ${
            isDarkTheme
              ? 'border-white/15 bg-[#11141D]/88 text-white hover:text-[#F5C542]'
              : 'border-black/10 bg-white/95 text-[#111111] hover:text-[#E1262D]'
          }`}
          title="توسيط الخريطة"
          aria-label="توسيط الخريطة"
        >
          <Crosshair size={16} />
        </button>
      </div>
    </div>
  );
}

export function CircleDrawingMapPicker({
  center,
  radiusKm,
  onChangeCenter,
  onChangeRadius,
  heightClass = 'h-72',
}: {
  center: GeoPoint;
  radiusKm: number;
  onChangeCenter: (pt: GeoPoint) => void;
  onChangeRadius: (r: number) => void;
  dark?: boolean;
  heightClass?: string;
}) {
  const status = useApiLoadingStatus();
  const [clickMode, setClickMode] = useState<'center' | 'edge'>('center');
  const { theme, setTheme, mapTypeId, styles, isDarkTheme } = useMapCustomTheme('obsidian');

  if (!MAPS_KEY || status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <MapFallbackCard
        message="مفتاح الخريطة غير متاح لرسم الدائرة"
        heightClass={heightClass}
        coords={center}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-gray-700 dark:text-gray-300">
        <span className="flex items-center gap-1.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-dawly-600 text-[11px] text-white">
            {clickMode === 'center' ? '1' : '2'}
          </span>
          {clickMode === 'center'
            ? 'اضغط على الخريطة لتحديد "مركز" دائرة العمل'
            : 'اضغط على نقطة أخرى لتحديد "حافة" نطاق الدائرة بالماوس'}
        </span>
        <button
          type="button"
          onClick={() => setClickMode(clickMode === 'center' ? 'edge' : 'center')}
          className="text-[11px] text-dawly-600 underline"
        >
          {clickMode === 'center' ? 'التبديل لتحديد الحافة' : 'إعادة تحديد المركز'}
        </button>
      </div>

      <div className={`relative ${heightClass} w-full overflow-hidden rounded-3xl border border-black/10 bg-[#161413] shadow-soft dark:border-white/10`}>
        <GoogleMap
          mapId={null}
          internalUsageAttributionIds={ATTRIBUTION_IDS}
          mapTypeId={mapTypeId}
          styles={styles}
          defaultCenter={center}
          defaultZoom={14}
          gestureHandling="greedy"
          disableDefaultUI
          onClick={(e) => {
            const pt = parseLatLng(e.detail.latLng);
            if (!pt) return;
            if (clickMode === 'center') {
              onChangeCenter(pt);
              setClickMode('edge');
            } else {
              const d = distanceKm(center, pt);
              onChangeRadius(Math.max(0.5, Number(d.toFixed(1))));
              setClickMode('center');
            }
          }}
          className="h-full w-full"
        >
          <CustomStyleController mapTypeId={mapTypeId} styles={styles} />
          <MapPinOverlay position={center} anchor="center" title="مركز الزون" zIndex={18}>
            <PrecisionPickerPin inZone />
          </MapPinOverlay>
          <CircleOverlay center={center} radiusKm={radiusKm} />
          <MapZoomControls className="top-3 left-3" isDarkSurface={isDarkTheme} />
          <PickerCameraSync target={center} />
        </GoogleMap>

        <div className="pointer-events-none absolute top-3 right-3 z-10 flex max-w-[74%] flex-col items-start gap-2">
          <div
            className={`max-w-full truncate rounded-xl border px-3 py-1.5 text-[11px] font-black backdrop-blur-md ${
              isDarkTheme
                ? 'border-white/15 bg-[#1C1A19]/90 text-white'
                : 'border-black/10 bg-white/95 text-[#111111]'
            }`}
          >
            نصف القطر: {radiusKm} كم — اضغط على الخريطة للرسم
          </div>
          <MapThemeSwitcher theme={theme} onChangeTheme={setTheme} compact collapsible />
        </div>
      </div>
    </div>
  );
}

function CircleOverlay({ center, radiusKm }: { center: GeoPoint; radiusKm: number }) {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map) return;
    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        strokeColor: '#E1262D',
        strokeOpacity: 0.9,
        strokeWeight: 2.5,
        fillColor: '#E1262D',
        fillOpacity: 0.18,
        clickable: false,
        map,
      });
    }
    circleRef.current.setCenter(center);
    circleRef.current.setRadius(radiusKm * 1000);

    return () => {
      circleRef.current?.setMap(null);
      circleRef.current = null;
    };
  }, [map, center, radiusKm]);

  return null;
}
