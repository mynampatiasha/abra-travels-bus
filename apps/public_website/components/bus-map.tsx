'use client';

import { useEffect, useRef, useState } from 'react';
import type { JourneyStop } from '../lib/types';

interface Position {
  lat: number;
  lng: number;
}

interface MapMarker {
  setPosition(position: Position): void;
  setMap(map: null): void;
}

interface MapInstance {
  panTo(position: Position): void;
}

interface MapsLibrary {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => MapInstance;
  Marker: new (options: Record<string, unknown>) => MapMarker;
}

type MapsWindow = Window & { google?: { maps?: Partial<MapsLibrary> } };

const SCRIPT_ID = 'abra-google-maps';

/** Loads the Google Maps script once for the whole site. */
function loadMaps(key: string): Promise<MapsLibrary> {
  return new Promise((resolve, reject) => {
    const ready = () => {
      const maps = (window as MapsWindow).google?.maps;
      return maps?.Map && maps.Marker ? (maps as MapsLibrary) : null;
    };
    const now = ready();
    if (now) return resolve(now);
    let script = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = SCRIPT_ID;
      script.async = true;
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}`;
      document.head.appendChild(script);
    }
    script.addEventListener('load', () => {
      const maps = ready();
      if (maps) resolve(maps);
      else reject(new Error('Google Maps did not start'));
    });
    script.addEventListener('error', () => reject(new Error('Google Maps could not be loaded')));
  });
}

function GoogleBusMap({ apiKey, position, stops, onFail }: { apiKey: string; position: Position; stops: JourneyStop[]; onFail: () => void }) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<MapInstance | null>(null);
  const bus = useRef<MapMarker | null>(null);
  const latest = useRef(position);
  useEffect(() => {
    latest.current = position;
  }, [position]);

  useEffect(() => {
    let gone = false;
    loadMaps(apiKey)
      .then((maps) => {
        if (gone || !element.current || map.current) return;
        map.current = new maps.Map(element.current, { center: latest.current, zoom: 11, streetViewControl: false });
        for (const stop of stops) {
          new maps.Marker({
            map: map.current,
            position: { lat: stop.latitude, lng: stop.longitude },
            title: stop.name,
            label: stop.name.slice(0, 1),
            opacity: stop.arrived ? 0.5 : 1,
          });
        }
        bus.current = new maps.Marker({
          map: map.current,
          position: latest.current,
          title: 'Bus',
          icon: 'https://maps.google.com/mapfiles/ms/icons/bus.png',
          zIndex: 10,
        });
      })
      .catch(() => {
        if (!gone) onFail();
      });
    return () => {
      gone = true;
    };
    // The map is made once; later positions only move the bus (next effect)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  useEffect(() => {
    const next = { lat: position.lat, lng: position.lng };
    bus.current?.setPosition(next);
    map.current?.panTo(next);
  }, [position.lat, position.lng]);

  return <div ref={element} className="bus-map" role="img" aria-label="Map showing the bus" />;
}

/**
 * The bus on a map: Google Maps when NEXT_PUBLIC_GOOGLE_MAPS_KEY is set (a browser key
 * restricted to this website), otherwise an OpenStreetMap view that needs no key.
 */
export function BusMap({ latitude, longitude, stops = [] }: { latitude: number; longitude: number; stops?: JourneyStop[] }) {
  const [failed, setFailed] = useState(false);
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
  if (apiKey && !failed) {
    return <GoogleBusMap apiKey={apiKey} position={{ lat: latitude, lng: longitude }} stops={stops} onFail={() => setFailed(true)} />;
  }
  const span = 0.05;
  const box = [longitude - span, latitude - span, longitude + span, latitude + span].map((v) => v.toFixed(5)).join(',');
  return (
    <div className="bus-map">
      <iframe
        title="Map showing the bus"
        loading="lazy"
        src={`https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik&marker=${latitude.toFixed(5)},${longitude.toFixed(5)}`}
      />
    </div>
  );
}
