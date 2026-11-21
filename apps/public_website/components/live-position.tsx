import { Icon } from './icon';

interface LivePositionProps {
  latitude?: number | undefined;
  longitude?: number | undefined;
  lastSeenSecondsAgo?: number | undefined;
  isLive?: boolean | undefined;
  etaMinutes?: number | undefined;
  waitingText: string;
}

function agoText(seconds: number): string {
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} h ago`;
}

/**
 * The last position the driver app sent (Phase 5 live tracking). No position means no map: the
 * page says so plainly instead of drawing one. The map opens on OpenStreetMap until the owner
 * picks the map provider for the website.
 */
export function LivePosition({ latitude, longitude, lastSeenSecondsAgo, isLive, etaMinutes, waitingText }: LivePositionProps) {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    return (
      <div className="hb b" style={{ marginTop: '16px' }}>
        <Icon name="nav" size={18} />
        <div>{waitingText}</div>
      </div>
    );
  }
  const mapUrl = `https://www.openstreetmap.org/?mlat=${latitude.toFixed(5)}&mlon=${longitude.toFixed(5)}#map=12/${latitude.toFixed(5)}/${longitude.toFixed(5)}`;
  return (
    <div className={`hb ${isLive ? 'g' : 'a'}`} style={{ marginTop: '16px' }}>
      <Icon name="nav" size={18} />
      <div>
        <div>
          {isLive ? 'Live position' : 'Last known position'}, {agoText(lastSeenSecondsAgo ?? 0)}
          {typeof etaMinutes === 'number' ? ` · about ${etaMinutes} min to arrival` : ''}
        </div>
        <a href={mapUrl} target="_blank" rel="noopener noreferrer">
          Open the bus position on a map
        </a>
      </div>
    </div>
  );
}
