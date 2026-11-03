import Link from 'next/link';
import { Icon } from './icon';
import { getDictionary } from '../lib/i18n';
import type { ContactView } from '../lib/types';

interface FooterProps {
  locale?: string;
  contact?: ContactView;
}

export function Footer({ locale = 'en', contact }: FooterProps) {
  const dict = getDictionary(locale);
  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') {
      return path;
    }
    return `/${locale}${path}`;
  };

  const phone = contact?.phone || '+91 40 4000 1234';
  const email = contact?.email || 'hello@abratravels.in';
  const address = contact?.address || 'Hitech City, Hyderabad, Telangana';

  return (
    <footer>
      <div className="w g4">
        <div>
          <div className="logo" style={{ color: '#fff' }}>
            <span>
              <Icon name="bus" size={20} />
            </span>
            Abra Travels
          </div>
          <p className="sm" style={{ marginTop: '8px' }}>
            {dict.footer.tagline}
          </p>
          <p className="sm" style={{ marginTop: '4px' }}>
            {phone} · {email}
          </p>
        </div>

        <div>
          <h4>{dict.footer.company}</h4>
          <Link href={getLocalizedHref('/about')}>{dict.footer.aboutUs}</Link>
          <Link href={getLocalizedHref('/contact')}>{dict.footer.contactUs}</Link>
          <Link href={getLocalizedHref('/partner')}>{dict.footer.partnerWithUs}</Link>
          <Link href={getLocalizedHref('/help')}>{dict.footer.help}</Link>
        </div>

        <div>
          <h4>{dict.footer.travel}</h4>
          <Link href={getLocalizedHref('/routes')}>{dict.popularRoutes.title}</Link>
          <Link href={getLocalizedHref('/offers')}>{dict.offers.title}</Link>
          <Link href={getLocalizedHref('/track')}>{dict.nav.trackBus}</Link>
        </div>

        <div>
          <h4>{dict.footer.legal}</h4>
          <Link href={getLocalizedHref('/terms')}>{dict.footer.terms}</Link>
          <Link href={getLocalizedHref('/privacy')}>{dict.footer.privacy}</Link>
          <Link href={getLocalizedHref('/refund')}>{dict.footer.refund}</Link>
          <Link href={getLocalizedHref('/grievance')}>{dict.footer.grievance}</Link>
        </div>
      </div>

      <div
        className="w sm"
        style={{
          marginTop: '24px',
          borderTop: '1px solid rgba(255, 255, 255, 0.15)',
          paddingTop: '14px',
        }}
      >
        © {new Date().getFullYear()} Abra Travels Pvt Ltd · {address} · GSTIN 36AAAAA0000A1Z5
      </div>
    </footer>
  );
}
