import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

interface PlaceLeafletMapProps {
  lat: number;
  lng: number;
  radiusKm?: number | null;
  name: string;
}

const DEFAULT_PIN_ICON = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIcon2x,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

export const PlaceLeafletMap: React.FC<PlaceLeafletMapProps> = ({
  lat,
  lng,
  radiusKm,
  name,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    let resizeTimer: number | null = null;
    try {
      const map = L.map(container, {
        center: [lat, lng],
        zoom: 11,
        scrollWheelZoom: false,
      });

      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '© OpenStreetMap contributors',
      }).addTo(map);

      const marker = L.marker([lat, lng], { icon: DEFAULT_PIN_ICON }).addTo(map);
      const popupEl = document.createElement('div');
      popupEl.textContent = name;
      marker.bindPopup(popupEl);

      if (radiusKm && radiusKm > 0) {
        const circle = L.circle([lat, lng], {
          radius: radiusKm * 1000,
          color: '#1b5e20',
          fillColor: '#2e7d32',
          fillOpacity: 0.18,
          weight: 2,
        }).addTo(map);
        try {
          map.fitBounds(circle.getBounds(), { padding: [24, 24], maxZoom: 12 });
        } catch {
          map.setView([lat, lng], 11);
        }
      }

      mapRef.current = map;

      resizeTimer = window.setTimeout(() => {
        try {
          map.invalidateSize();
        } catch {
          // Ignore if unmounted
        }
      }, 150);
    } catch (err) {
      console.warn('Could not initialize Forest Guide map:', err);
    }

    return () => {
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [lat, lng, radiusKm, name]);

  return (
    <div className="rounded-2xl overflow-hidden border border-outline-variant/30 bg-surface-container-high shadow-sm">
      <div
        ref={containerRef}
        className="w-full h-64 sm:h-72 z-0"
        aria-label={`Map showing ${name}`}
      />
      <div className="px-3.5 py-2 bg-surface-container-low border-t border-outline-variant/20 flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
        <span className="font-mono tabular-nums">
          {lat.toFixed(4)}, {lng.toFixed(4)}
          {radiusKm && radiusKm > 0 ? ` · ~${radiusKm} km area` : ''}
        </span>
        <a
          href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=12/${lat}/${lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary font-semibold hover:underline inline-flex items-center gap-1"
        >
          <span>Open in maps</span>
          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
            open_in_new
          </span>
        </a>
      </div>
    </div>
  );
};
