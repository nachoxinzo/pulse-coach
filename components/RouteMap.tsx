'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap, Polyline as LeafletPolyline, Marker as LeafletMarker, TileLayer } from 'leaflet';
import { Layers, Trees, MousePointerClick, Check, Crosshair } from 'lucide-react';

export type MapClickMode = 'none' | 'set_start' | 'add_via' | 'set_end';

export interface HighlightedClimbOverlay {
  id: string;
  startCoord?: [number, number];
  summitCoord?: [number, number];
  climbCoordinates?: [number, number][];
}

interface RouteMapProps {
  coordinates: [number, number][];
  center: [number, number];
  sport: string;
  customStart?: [number, number] | null;
  customViaPoints?: [number, number][];
  customEnd?: [number, number] | null;
  clickMode?: MapClickMode;
  onMapClickPoint?: (lat: number, lng: number) => void;
  onRemoveViaPoint?: (index: number) => void;
  onMoveWaypoint?: (type: 'start' | 'via' | 'end', index: number, lat: number, lng: number) => void;
  highlightedClimb?: HighlightedClimbOverlay | null;
  hoverCoord?: [number, number] | null;
  className?: string;
}

export type MapLayerType = 'osm' | 'cyclosm' | 'topo' | 'satellite';

export default function RouteMap({
  coordinates,
  center,
  sport,
  customStart = null,
  customViaPoints = [],
  customEnd = null,
  clickMode = 'none',
  onMapClickPoint,
  onRemoveViaPoint,
  onMoveWaypoint,
  highlightedClimb = null,
  hoverCoord = null,
  className = '',
}: RouteMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<LeafletMap | null>(null);
  const tileLayerRef = useRef<TileLayer | null>(null);
  const overlayLayerRef = useRef<TileLayer | null>(null);
  const polylineRef = useRef<LeafletPolyline | null>(null);
  const climbPolylineRef = useRef<LeafletPolyline | null>(null);
  const markerRef = useRef<LeafletMarker | null>(null);
  const hoverMarkerRef = useRef<LeafletMarker | null>(null);
  const waypointMarkersRef = useRef<LeafletMarker[]>([]);
  const leafletLibRef = useRef<any>(null);

  const interactionRef = useRef({
    clickMode,
    onMapClickPoint,
    onRemoveViaPoint,
    onMoveWaypoint,
  });

  useEffect(() => {
    interactionRef.current = {
      clickMode,
      onMapClickPoint,
      onRemoveViaPoint,
      onMoveWaypoint,
    };
    if (mapContainerRef.current) {
      mapContainerRef.current.style.cursor = clickMode !== 'none' ? 'crosshair' : '';
    }
  }, [clickMode, onMapClickPoint, onRemoveViaPoint, onMoveWaypoint]);

  const [activeLayer, setActiveLayer] = useState<MapLayerType>('osm');
  const [showTrailsOverlay, setShowTrailsOverlay] = useState<boolean>(true);
  const [layersOpen, setLayersOpen] = useState<boolean>(false);
  const [mapReady, setMapReady] = useState<boolean>(false);

  const layerConfigs: Record<MapLayerType, { url: string; attribution: string; maxZoom: number; maxNativeZoom?: number; label: string }> = {
    osm: {
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; OpenStreetMap contributors | Pistas y sendas',
      maxZoom: 19,
      label: 'Sendas',
    },
    cyclosm: {
      url: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
      attribution: '&copy; CyclOSM | OpenStreetMap contributors',
      maxZoom: 20,
      label: 'CyclOSM',
    },
    topo: {
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      attribution: '&copy; OpenTopoMap | Curvas de nivel',
      maxZoom: 19,
      maxNativeZoom: 17,
      label: 'Topo',
    },
    satellite: {
      url: 'https://tms-pnoa-ma.ign.es/1.0.0/pnoa-ma/{z}/{x}/{-y}.jpeg',
      attribution: '&copy; PNOA / IGN | Esri World Imagery',
      maxZoom: 18,
      label: 'Satélite',
    },
  };

  const getStrokeColor = (sportType: string) => {
    switch (sportType) {
      case 'mtb':
        return '#C97A16';
      case 'trail':
        return '#1F4E35';
      case 'cycling':
        return '#2563EB';
      default:
        return '#3B7A47';
    }
  };

  const attachSatelliteFallback = (layer: TileLayer, L: any, map: LeafletMap) => {
    let switchedToEsri = false;
    let errorCount = 0;
    layer.on('tileerror', () => {
      errorCount++;
      if (!switchedToEsri && errorCount >= 3) {
        switchedToEsri = true;
        try {
          if (tileLayerRef.current === layer) {
            map.removeLayer(layer);
            const esri = L.tileLayer(
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
              { attribution: '&copy; Esri World Imagery', maxZoom: 18 }
            ).addTo(map);
            tileLayerRef.current = esri;
            if (overlayLayerRef.current) overlayLayerRef.current.bringToFront();
            if (polylineRef.current) polylineRef.current.bringToFront();
          }
        } catch {
          // Ignorar fallo en fallback
        }
      }
    });
  };

  // 1. Inicialización ÚNICA del mapa al montar
  useEffect(() => {
    let isMounted = true;

    async function init() {
      if (!mapContainerRef.current || mapInstanceRef.current) return;
      const leafletModule = await import('leaflet');
      const L = leafletModule && leafletModule.default ? leafletModule.default : leafletModule;
      leafletLibRef.current = L;

      if (!isMounted || !mapContainerRef.current) return;

      try {
        const map = L.map(mapContainerRef.current, {
          zoomControl: true,
          scrollWheelZoom: false,
          fadeAnimation: false,
          zoomAnimation: false,
        }).setView(center, 13);

        const config = layerConfigs['osm'];
        const tileLayer = L.tileLayer(config.url, {
          attribution: config.attribution,
          maxZoom: config.maxZoom,
        }).addTo(map);

        tileLayerRef.current = tileLayer;
        mapInstanceRef.current = map;

        map.on('click', (e: any) => {
          const { clickMode: mode, onMapClickPoint: cb } = interactionRef.current;
          if (mode && mode !== 'none' && cb && e?.latlng) {
            cb(e.latlng.lat, e.latlng.lng);
          }
        });

        setMapReady(true);
      } catch (err) {
        console.warn('Map initialization caught error:', err);
      }
    }

    init();

    return () => {
      isMounted = false;
      setMapReady(false);
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.stop();
          mapInstanceRef.current.remove();
        } catch {
          // Ignorar error al desmontar
        }
        mapInstanceRef.current = null;
      }
      tileLayerRef.current = null;
      overlayLayerRef.current = null;
      polylineRef.current = null;
      climbPolylineRef.current = null;
      hoverMarkerRef.current = null;
      markerRef.current = null;
      waypointMarkersRef.current = [];
      leafletLibRef.current = null;
    };
  }, []);

  // 1b. Sincronizar overlay de senderos homologados según el deporte activo
  useEffect(() => {
    const map = mapInstanceRef.current;
    const L = leafletLibRef.current;
    if (!map || !L) return;

    try {
      if (overlayLayerRef.current) {
        map.removeLayer(overlayLayerRef.current);
        overlayLayerRef.current = null;
      }

      const isMountain = sport === 'mtb' || sport === 'trail' || sport === 'hiking';
      if (showTrailsOverlay && isMountain) {
        const overlayUrl =
          sport === 'mtb'
            ? 'https://tile.waymarkedtrails.org/mtb/{z}/{x}/{y}.png'
            : 'https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png';
        const overlayLayer = L.tileLayer(overlayUrl, {
          opacity: 0.85,
          maxZoom: 18,
        }).addTo(map);
        overlayLayerRef.current = overlayLayer;
        if (polylineRef.current) polylineRef.current.bringToFront();
      }
    } catch (err) {
      console.warn('Overlay sync error:', err);
    }
  }, [mapReady, sport, showTrailsOverlay]);

  // 2. Actualización de coordenadas y trazado SIN recrear el mapa
  useEffect(() => {
    if (!mapReady) return;
    const map = mapInstanceRef.current;
    const L = leafletLibRef.current;
    if (!map || !L || coordinates.length === 0) return;

    try {
      const strokeColor = getStrokeColor(sport);

      if (polylineRef.current) {
        polylineRef.current.setLatLngs(coordinates);
        polylineRef.current.setStyle({ color: strokeColor });
      } else {
        polylineRef.current = L.polyline(coordinates, {
          color: strokeColor,
          weight: 5,
          opacity: 0.95,
          lineJoin: 'round',
        }).addTo(map);
      }

      const startCoords = customStart || coordinates[0];
      if (markerRef.current) {
        markerRef.current.setLatLng(startCoords);
      } else {
        const startIcon = L.divIcon({
          className: 'custom-start-marker',
          html: `<div title="Punto de Inicio (Arrastra para mover)" style="background-color: #1F4E35; color: #F6F7F4; width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 800; border: 2.5px solid #FCFDFB; box-shadow: 0 3px 8px rgba(20,34,27,0.38); cursor: grab;">INI</div>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
        const marker = L.marker(startCoords, { icon: startIcon, draggable: true }).addTo(map);
        marker.on('dragend', (ev: any) => {
          const pos = ev.target.getLatLng();
          if (pos && interactionRef.current.onMoveWaypoint) {
            interactionRef.current.onMoveWaypoint('start', 0, pos.lat, pos.lng);
          }
        });
        markerRef.current = marker;
      }

      if (customViaPoints.length === 0 && !customEnd) {
        map.invalidateSize();
        map.fitBounds(polylineRef.current.getBounds(), { padding: [36, 36], animate: false });
      }
    } catch (err) {
      console.warn('Map route update error:', err);
    }
  }, [mapReady, coordinates, sport]);

  // 2b. Marcadores de Inicio, Puntos de Paso (1..N) y Meta
  useEffect(() => {
    if (!mapReady) return;
    const map = mapInstanceRef.current;
    const L = leafletLibRef.current;
    if (!map || !L) return;

    try {
      if (markerRef.current && customStart) {
        markerRef.current.setLatLng(customStart);
      }

      waypointMarkersRef.current.forEach((m) => {
        try {
          map.removeLayer(m);
        } catch {
          // ignore
        }
      });
      waypointMarkersRef.current = [];

      customViaPoints.forEach((pt, idx) => {
        const viaIcon = L.divIcon({
          className: `custom-via-marker-${idx}`,
          html: `<div title="Punto de paso #${idx + 1} (Arrastra para mover o haz clic para eliminar)" style="background-color: #C97A16; color: #FCFDFB; width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 800; border: 2.5px solid #FCFDFB; box-shadow: 0 3px 8px rgba(20,34,27,0.38); cursor: pointer;">${idx + 1}</div>`,
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        });

        const viaMarker = L.marker(pt, { icon: viaIcon, draggable: true }).addTo(map);
        viaMarker.on('click', (ev: any) => {
          if (ev?.originalEvent) ev.originalEvent.stopPropagation();
          interactionRef.current.onRemoveViaPoint?.(idx);
        });
        viaMarker.on('dragend', (ev: any) => {
          const pos = ev.target.getLatLng();
          if (pos) {
            interactionRef.current.onMoveWaypoint?.('via', idx, pos.lat, pos.lng);
          }
        });

        waypointMarkersRef.current.push(viaMarker);
      });

      if (customEnd) {
        const endIcon = L.divIcon({
          className: 'custom-end-marker',
          html: `<div title="Punto Final / Meta (Arrastra para mover)" style="background-color: #B93829; color: #FCFDFB; width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 800; border: 2.5px solid #FCFDFB; box-shadow: 0 3px 8px rgba(20,34,27,0.4); cursor: grab;">FIN</div>`,
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        });

        const endMarker = L.marker(customEnd, { icon: endIcon, draggable: true }).addTo(map);
        endMarker.on('dragend', (ev: any) => {
          const pos = ev.target.getLatLng();
          if (pos) {
            interactionRef.current.onMoveWaypoint?.('end', 0, pos.lat, pos.lng);
          }
        });

        waypointMarkersRef.current.push(endMarker);
      }
    } catch (err) {
      console.warn('Error rendering custom waypoint markers:', err);
    }
  }, [mapReady, customStart, customViaPoints, customEnd]);

  // 2c. Subida seleccionada desde ClimbPro
  useEffect(() => {
    if (!mapReady) return;
    const map = mapInstanceRef.current;
    const L = leafletLibRef.current;
    if (!map || !L) return;

    try {
      if (climbPolylineRef.current) {
        map.removeLayer(climbPolylineRef.current);
        climbPolylineRef.current = null;
      }
      if (highlightedClimb?.climbCoordinates && highlightedClimb.climbCoordinates.length > 1) {
        const climbLine = L.polyline(highlightedClimb.climbCoordinates, {
          color: '#B93829',
          weight: 7,
          opacity: 0.95,
          lineJoin: 'round',
        }).addTo(map);
        climbPolylineRef.current = climbLine;
        map.fitBounds(climbLine.getBounds(), { padding: [48, 48], animate: false });
      }
    } catch {
      // ignore
    }
  }, [mapReady, highlightedClimb]);

  // 2d. Cursor sincronizado desde el perfil de elevación
  useEffect(() => {
    if (!mapReady) return;
    const map = mapInstanceRef.current;
    const L = leafletLibRef.current;
    if (!map || !L) return;

    try {
      if (!hoverCoord) {
        if (hoverMarkerRef.current) {
          map.removeLayer(hoverMarkerRef.current);
          hoverMarkerRef.current = null;
        }
        return;
      }

      if (hoverMarkerRef.current) {
        hoverMarkerRef.current.setLatLng(hoverCoord);
      } else {
        const dotIcon = L.divIcon({
          className: 'custom-hover-dot',
          html: `<div style="width: 16px; height: 16px; border-radius: 50%; background: #1F4E35; border: 3px solid #FCFDFB; box-shadow: 0 2px 6px rgba(0,0,0,0.4);"></div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        });
        hoverMarkerRef.current = L.marker(hoverCoord, { icon: dotIcon, interactive: false }).addTo(map);
      }
    } catch {
      // ignore
    }
  }, [mapReady, hoverCoord]);

  const handleChangeLayer = (layerKey: MapLayerType) => {
    setActiveLayer(layerKey);
    setLayersOpen(false);
    const map = mapInstanceRef.current;
    const L = leafletLibRef.current;
    if (!map || !L) return;

    try {
      if (tileLayerRef.current) {
        map.removeLayer(tileLayerRef.current);
      }
      const config = layerConfigs[layerKey];
      const newLayer = L.tileLayer(config.url, {
        attribution: config.attribution,
        maxZoom: config.maxZoom,
        ...(config.maxNativeZoom ? { maxNativeZoom: config.maxNativeZoom } : {}),
      }).addTo(map);

      if (layerKey === 'satellite') {
        attachSatelliteFallback(newLayer, L, map);
      }

      tileLayerRef.current = newLayer;
      if (overlayLayerRef.current) overlayLayerRef.current.bringToFront();
      if (polylineRef.current) polylineRef.current.bringToFront();
      if (climbPolylineRef.current) climbPolylineRef.current.bringToFront();
    } catch (err) {
      console.warn('Map layer change error:', err);
    }
  };

  const handleRecenterRoute = () => {
    const map = mapInstanceRef.current;
    if (!map || !polylineRef.current) return;
    try {
      map.invalidateSize();
      map.fitBounds(polylineRef.current.getBounds(), { padding: [36, 36], animate: true });
    } catch {
      // ignore
    }
  };

  const toggleTrailsOverlay = () => {
    setShowTrailsOverlay((prev) => !prev);
  };

  return (
    <div className={`w-full relative rounded-2xl overflow-hidden border border-border/60 shadow-sm ${className || 'h-[360px] sm:h-[460px] lg:h-[580px]'}`}>
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Indicador de Modo de Edición de Puntos en Mapa */}
      {clickMode !== 'none' && (
        <div className="absolute bottom-3 left-3 right-16 sm:right-auto z-20 bg-foreground/90 backdrop-blur-md text-background px-3.5 py-2 rounded-full shadow-lg flex items-center gap-2 text-xs font-semibold pointer-events-none">
          <MousePointerClick className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="truncate">
            {clickMode === 'set_start' && 'Toca el mapa para fijar el Inicio (INI)'}
            {clickMode === 'add_via' && `Toca el mapa para añadir Paso #${customViaPoints.length + 1}`}
            {clickMode === 'set_end' && 'Toca el mapa para fijar la Meta (FIN)'}
          </span>
        </div>
      )}

      {/* Controles Flotantes AllTrails */}
      <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5">
          {/* Botón Centrar Ruta */}
          <button
            type="button"
            onClick={handleRecenterRoute}
            title="Centrar ruta en el mapa"
            aria-label="Centrar ruta"
            className="w-10 h-10 rounded-full bg-card/95 backdrop-blur-md border border-border/60 text-foreground shadow-md flex items-center justify-center hover:bg-accent transition-all active:scale-95"
          >
            <Crosshair className="w-4 h-4 stroke-[2]" />
          </button>

          {/* Interruptor Capas */}
          <button
            type="button"
            onClick={() => setLayersOpen((o) => !o)}
            className="h-10 px-3 rounded-full bg-card/95 backdrop-blur-md border border-border/60 text-foreground shadow-md flex items-center gap-1.5 text-xs font-semibold hover:bg-accent transition-all active:scale-95"
          >
            <Layers className="w-3.5 h-3.5 text-primary" />
            <span>{layerConfigs[activeLayer].label}</span>
          </button>
        </div>

        {/* Selector desplegable de capas base */}
        {layersOpen && (
          <div className="bg-card/95 backdrop-blur-md p-1.5 rounded-2xl border border-border/60 shadow-lg flex flex-wrap items-center gap-1 text-xs max-w-[260px] justify-end">
            {(['osm', 'cyclosm', 'topo', 'satellite'] as MapLayerType[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => handleChangeLayer(key)}
                className={`px-2.5 py-1.5 rounded-full font-semibold transition-all min-h-[34px] ${
                  activeLayer === key
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-foreground hover:bg-accent'
                }`}
              >
                {layerConfigs[key].label}
              </button>
            ))}
          </div>
        )}

        {/* Interruptor Capa de Senderos Oficiales */}
        {(sport === 'mtb' || sport === 'trail' || sport === 'hiking') && (
          <button
            type="button"
            onClick={toggleTrailsOverlay}
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border shadow-md backdrop-blur-md transition-all active:scale-95 ${
              showTrailsOverlay
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card/95 text-foreground border-border/60 hover:bg-accent'
            }`}
            title="Superpone la red oficial de senderos PR-G, GR y circuitos BTT"
          >
            {showTrailsOverlay ? <Check className="w-3.5 h-3.5" /> : <Trees className="w-3.5 h-3.5" />}
            <span>{showTrailsOverlay ? 'Senderos Oficiales' : 'Ver Senderos'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
