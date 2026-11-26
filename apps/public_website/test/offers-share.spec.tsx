import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emailLink, whatsAppLink, whatsAppNumber } from '../lib/share-links';
import { OffersView } from '../views/offers-view';

const offer = {
  code: 'WELCOME50',
  title: 'Rs 50 off',
  description: 'Rs 50 off & more',
  validTill: '2026-12-31',
  terms: [],
};
const encoded = 'Use%20code%20WELCOME50%20on%20Abra%20Travels%20to%20get%20Rs%2050%20off%20%26%20more.';

describe('share links', () => {
  it('builds the WhatsApp address with and without a number', () => {
    expect(whatsAppLink('Hi & bye', '+91 98765 43210')).toBe('https://wa.me/919876543210?text=Hi%20%26%20bye');
    expect(whatsAppLink('Hi & bye')).toBe('https://wa.me/?text=Hi%20%26%20bye');
    expect(whatsAppNumber('09876543210')).toBe('919876543210');
    expect(whatsAppNumber('123')).toBeNull();
  });

  it('builds the email address with %20 for spaces', () => {
    expect(emailLink('A b', 'Line 1\nLine 2', 'a@b.test')).toBe('mailto:a@b.test?subject=A%20b&body=Line%201%0ALine%202');
  });
});

describe('OffersView sharing', () => {
  const writeText = vi.fn(() => Promise.resolve());
  beforeEach(() => {
    writeText.mockClear();
    Object.assign(navigator, { clipboard: { writeText } });
  });
  afterEach(() => vi.restoreAllMocks());

  it('Copy puts the code on the clipboard', () => {
    render(<OffersView offers={[offer]} />);
    fireEvent.click(screen.getByText('Copy'));
    expect(writeText).toHaveBeenCalledWith('WELCOME50');
    expect(screen.getByRole('alert')).toHaveTextContent('Coupon code copied!');
  });

  it('WhatsApp opens a new tab with the code and the offer written', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    render(<OffersView offers={[offer]} />);
    const button = screen.getByRole('button', { name: 'Send code WELCOME50 on WhatsApp' });
    await act(async () => fireEvent.click(button));
    expect(open).toHaveBeenCalledWith(`https://wa.me/?text=${encoded}`, '_blank', 'noopener,noreferrer');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('when WhatsApp cannot open, the message is copied and the visitor told', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    render(<OffersView offers={[offer]} />);
    await act(async () => fireEvent.click(screen.getByTestId('offer-whatsapp-WELCOME50')));
    expect(writeText).toHaveBeenCalledWith('Use code WELCOME50 on Abra Travels to get Rs 50 off & more.');
    expect(screen.getByRole('alert')).toHaveTextContent('WhatsApp could not open. The message is copied');
  });

  it('Email opens the mail app with the subject and the message', async () => {
    const location = { href: '' };
    vi.spyOn(window, 'location', 'get').mockReturnValue(location as unknown as Location);
    render(<OffersView offers={[offer]} />);
    await act(async () => fireEvent.click(screen.getByTestId('offer-email-WELCOME50')));
    expect(location.href).toBe(`mailto:?subject=Abra%20Travels%20offer%3A%20code%20WELCOME50&body=${encoded}`);
  });

  it('uses the page language for the buttons', () => {
    render(<OffersView offers={[offer]} locale="hi" />);
    expect(screen.getByText('कॉपी करें')).toBeInTheDocument();
  });
});
