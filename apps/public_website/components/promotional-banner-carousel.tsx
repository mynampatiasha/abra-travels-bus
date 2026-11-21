import type { PublicBannerView } from '../lib/types';

interface PromotionalBannerCarouselProps {
  banners: PublicBannerView[];
}

export function PromotionalBannerCarousel({ banners }: PromotionalBannerCarouselProps) {
  if (!banners || banners.length === 0) return null;

  return (
    <section>
      <div className="w g3">
        {banners.map((b, index) => {
          const styleClass = b.colourStyle || `ban${index % 3}`;
          return (
            <div key={b.id} className={`ban ${styleClass}`}>
              <b style={{ fontSize: '20px' }}>{b.title}</b>
              <span>{b.subtitle}</span>
              {b.code && (
                <span
                  className="st"
                  style={{
                    background: 'rgba(255, 255, 255, 0.25)',
                    color: '#fff',
                    alignSelf: 'flex-start',
                  }}
                >
                  Code {b.code}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
