import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Compass, Layers, LocateFixed, MapPin, Maximize2, X } from "lucide-react";
import type { Memo, MemoLocation } from "../types/memos";
import { formatRelativeTime } from "../utils/date";

type TileProvider = "amap" | "carto" | "osm";

const TILE_PROVIDERS: Record<TileProvider, { label: string; url: string; attribution: string }> = {
  amap: {
    label: "高德地图",
    url: "https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}",
    attribution: "&copy; 高德地图",
  },
  carto: {
    label: "Carto 简洁",
    url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    attribution: "&copy; OpenStreetMap &copy; CARTO",
  },
  osm: {
    label: "OpenStreetMap",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap",
  },
};

function createPinIcon(active = false): L.DivIcon {
  return L.divIcon({
    className: "aoi-map-pin",
    html: `<div style="
      width:${active ? 22 : 16}px;
      height:${active ? 22 : 16}px;
      border-radius:9999px;
      background:${active ? "#059669" : "#10b981"};
      border:3px solid #ffffff;
      box-shadow:0 2px 8px rgba(0,0,0,0.35);
      transition:transform 0.15s ease;
    "></div>`,
    iconSize: [active ? 22 : 16, active ? 22 : 16],
    iconAnchor: [active ? 11 : 8, active ? 11 : 8],
  });
}

interface MapViewProps {
  memos: Memo[];
  onFocusMemo: (memo: Memo) => void;
}

export const MapView: React.FC<MapViewProps> = ({ memos, onFocusMemo }) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const [provider, setProvider] = useState<TileProvider>("amap");
  const [selectedMemoId, setSelectedMemoId] = useState<string | null>(null);

  const locatedMemos = useMemo(
    () =>
      memos.filter(
        (m) =>
          m.location &&
          typeof m.location.latitude === "number" &&
          typeof m.location.longitude === "number" &&
          (m.location.latitude !== 0 || m.location.longitude !== 0)
      ),
    [memos]
  );

  const selectedMemo = useMemo(
    () => locatedMemos.find((m) => m.id === selectedMemoId) || null,
    [locatedMemos, selectedMemoId]
  );

  // Initialize Leaflet map
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [31.2304, 121.4737], // Default Shanghai
      zoom: 5,
      zoomControl: true,
    });

    const layer = L.tileLayer(TILE_PROVIDERS[provider].url, {
      attribution: TILE_PROVIDERS[provider].attribution,
      maxZoom: 18,
    }).addTo(map);

    const markers = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    tileLayerRef.current = layer;
    markersLayerRef.current = markers;

    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Switch tile layer when provider changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    tileLayerRef.current = L.tileLayer(TILE_PROVIDERS[provider].url, {
      attribution: TILE_PROVIDERS[provider].attribution,
      maxZoom: 18,
    }).addTo(map);
  }, [provider]);

  // Render markers
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = markersLayerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    for (const memo of locatedMemos) {
      const loc = memo.location!;
      const pos: L.LatLngExpression = [loc.latitude, loc.longitude];
      bounds.push(pos);

      const marker = L.marker(pos, {
        icon: createPinIcon(memo.id === selectedMemoId),
      });

      const title = loc.placeholder || `${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}`;
      const preview = memo.content.slice(0, 80).replace(/</g, "&lt;");
      marker.bindTooltip(`<strong>${title}</strong><br/>${preview}`, {
        direction: "top",
        offset: [0, -8],
      });
      marker.on("click", () => {
        setSelectedMemoId(memo.id);
        map.panTo(pos, { animate: true });
      });
      marker.addTo(group);
    }

    if (bounds.length === 1 && !selectedMemoId) {
      map.setView(bounds[0], 13);
    } else if (bounds.length > 1 && !selectedMemoId) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [45, 45], maxZoom: 14 });
    }
  }, [locatedMemos, selectedMemoId]);

  const handleFitAll = () => {
    const map = mapInstanceRef.current;
    if (!map || locatedMemos.length === 0) return;
    const bounds = L.latLngBounds(
      locatedMemos.map((m) => [m.location!.latitude, m.location!.longitude] as [number, number])
    );
    map.fitBounds(bounds, { padding: [45, 45], maxZoom: 14 });
  };

  return (
    <div className="h-full flex flex-col gap-3">
      {/* Top Map Controls */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300">
          <Compass className="w-4 h-4 text-emerald-500" />
          <span>
            共 <strong className="text-slate-900 dark:text-zinc-100">{locatedMemos.length}</strong> 条带地理位置的笔记
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-0.5 rounded-xl">
            <Layers className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5" />
            {(Object.keys(TILE_PROVIDERS) as TileProvider[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setProvider(key)}
                className={`px-2.5 py-1 rounded-lg text-xs transition ${
                  provider === key
                    ? "bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-300 font-medium shadow-xs"
                    : "text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
                }`}
              >
                {TILE_PROVIDERS[key].label}
              </button>
            ))}
          </div>

          {locatedMemos.length > 0 && (
            <button
              type="button"
              onClick={handleFitAll}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:border-emerald-500 transition"
            >
              <LocateFixed className="w-3.5 h-3.5 text-emerald-500" />
              全览
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Interactive Map + Located Memos List */}
      <div className="flex-1 min-h-[420px] grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 relative rounded-2xl overflow-hidden border border-slate-200/80 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 shadow-sm">
          <div ref={mapContainerRef} className="w-full h-full min-h-[380px]" />

          {selectedMemo && (
            <div className="absolute bottom-3 left-3 right-3 z-[400] rounded-2xl border border-slate-200 dark:border-zinc-700 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md p-3.5 shadow-xl">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {selectedMemo.location?.placeholder ||
                        `${selectedMemo.location?.latitude.toFixed(4)}, ${selectedMemo.location?.longitude.toFixed(4)}`}
                    </span>
                    <span className="text-[11px] font-normal text-slate-400">
                      · {formatRelativeTime(selectedMemo.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-zinc-200 mt-1.5 line-clamp-2 whitespace-pre-line">
                    {selectedMemo.content}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onFocusMemo(selectedMemo)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-500 hover:bg-emerald-600 text-white transition"
                  >
                    <Maximize2 className="w-3 h-3" />
                    聚焦查看
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedMemoId(null)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right List of Located Memos */}
        <div className="rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 flex flex-col overflow-hidden">
          <div className="text-xs font-semibold text-slate-700 dark:text-zinc-200 px-1 pb-2 border-b border-slate-100 dark:border-zinc-800">
            足迹列表
          </div>

          {locatedMemos.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-5 text-slate-400 dark:text-zinc-500 gap-2">
              <MapPin className="w-7 h-7 opacity-40 text-emerald-500" />
              <div className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                还没有带位置的笔记
              </div>
              <p className="text-[11px] leading-relaxed">
                在新建或编辑笔记时，点击工具栏的 <strong>📍 位置</strong> 按钮在地图上选点，即可在此处查看所有足迹。
              </p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto mt-2 space-y-1.5 pr-0.5">
              {locatedMemos.map((memo) => {
                const active = memo.id === selectedMemoId;
                return (
                  <button
                    key={memo.id}
                    type="button"
                    onClick={() => {
                      setSelectedMemoId(memo.id);
                      if (mapInstanceRef.current && memo.location) {
                        mapInstanceRef.current.setView(
                          [memo.location.latitude, memo.location.longitude],
                          14,
                          { animate: true }
                        );
                      }
                    }}
                    className={`w-full text-left p-2.5 rounded-xl border transition ${
                      active
                        ? "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40"
                        : "border-slate-100 dark:border-zinc-800/80 hover:bg-slate-50 dark:hover:bg-zinc-800/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                      <span className="truncate flex items-center gap-1">
                        <MapPin className="w-3 h-3 shrink-0" />
                        {memo.location?.placeholder ||
                          `${memo.location?.latitude.toFixed(3)}, ${memo.location?.longitude.toFixed(3)}`}
                      </span>
                      <span className="text-slate-400 font-normal shrink-0">
                        {formatRelativeTime(memo.createdAt)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700 dark:text-zinc-300 line-clamp-2 mt-1">
                      {memo.content}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* Reusable Interactive Map Location Picker Modal for Composer / Editor */
export const LocationPickerModal: React.FC<{
  open: boolean;
  initialLocation?: MemoLocation | null;
  onClose: () => void;
  onConfirm: (location: MemoLocation | null) => void;
}> = ({ open, initialLocation, onClose, onConfirm }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  const [placeholder, setPlaceholder] = useState(initialLocation?.placeholder || "");
  const [lat, setLat] = useState<number>(initialLocation?.latitude || 31.2304);
  const [lng, setLng] = useState<number>(initialLocation?.longitude || 121.4737);

  useEffect(() => {
    if (open) {
      setPlaceholder(initialLocation?.placeholder || "");
      setLat(initialLocation?.latitude || 31.2304);
      setLng(initialLocation?.longitude || 121.4737);
    }
  }, [open, initialLocation]);

  useEffect(() => {
    if (!open || !containerRef.current) return;

    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: initialLocation ? 13 : 5,
    });
    L.tileLayer(TILE_PROVIDERS.amap.url, {
      attribution: TILE_PROVIDERS.amap.attribution,
      maxZoom: 18,
    }).addTo(map);

    const marker = L.marker([lat, lng], { icon: createPinIcon(true) }).addTo(map);
    markerRef.current = marker;
    mapRef.current = map;

    map.on("click", (e: L.LeafletMouseEvent) => {
      const nextLat = Number(e.latlng.lat.toFixed(6));
      const nextLng = Number(e.latlng.lng.toFixed(6));
      setLat(nextLat);
      setLng(nextLng);
      marker.setLatLng([nextLat, nextLng]);
    });

    setTimeout(() => map.invalidateSize(), 120);

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-zinc-100">
            <MapPin className="w-4 h-4 text-emerald-500" />
            选择地理位置（点击地图即可打点）
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div ref={containerRef} className="w-full h-[300px] bg-slate-100 dark:bg-zinc-950" />

        <div className="p-4 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
              地点名称（可选）
            </label>
            <input
              type="text"
              value={placeholder}
              onChange={(e) => setPlaceholder(e.target.value)}
              placeholder="例如：上海 · 静安寺 / 家里书房"
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 mb-0.5">纬度 (Latitude)</label>
              <input
                type="number"
                step="0.0001"
                value={lat}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setLat(v);
                  markerRef.current?.setLatLng([v, lng]);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-0.5">经度 (Longitude)</label>
              <input
                type="number"
                step="0.0001"
                value={lng}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setLng(v);
                  markerRef.current?.setLatLng([lat, v]);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            {initialLocation ? (
              <button
                type="button"
                onClick={() => {
                  onConfirm(null);
                  onClose();
                }}
                className="px-3 py-1.5 rounded-xl text-xs text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
              >
                清除位置
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-xl text-xs text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  onConfirm({
                    placeholder: placeholder.trim() || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
                    latitude: lat,
                    longitude: lng,
                  });
                  onClose();
                }}
                className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white transition"
              >
                确定位置
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
