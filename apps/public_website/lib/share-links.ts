/**
 * WhatsApp and email links with the message already written, the same rules as the apps'
 * shared helper (packages/shared_ui AbraShareLinks): nothing is sent for the visitor, they
 * press Send themselves.
 */

/** The number as wa.me takes it: a 10-digit Indian mobile gets 91 in front; null if none. */
export function whatsAppNumber(phone?: string | null): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

/** `https://wa.me/<number>?text=…`; without a number the visitor chooses the chat. */
export function whatsAppLink(message: string, phone?: string | null): string {
  return `https://wa.me/${whatsAppNumber(phone) ?? ''}?text=${encodeURIComponent(message)}`;
}

/** `mailto:<to>?subject=…&body=…` with spaces as %20. */
export function emailLink(subject: string, body: string, to = ''): string {
  const address = encodeURIComponent(to.trim()).replace(/%40/g, '@');
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Fills `{name}` placeholders of a message from the catalogue. */
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}

/**
 * Opens a WhatsApp link in a new tab (an email link in the visitor's email app). When nothing
 * opens (a blocked pop-up), the message is copied instead and `false` is returned so the page
 * can say so.
 */
export async function openShare(url: string, message: string): Promise<boolean> {
  let opened = false;
  try {
    if (url.startsWith('mailto:')) {
      window.location.href = url;
      opened = true;
    } else {
      opened = window.open(url, '_blank', 'noopener,noreferrer') !== null;
    }
  } catch {
    opened = false;
  }
  if (!opened) {
    try {
      await navigator.clipboard.writeText(message);
    } catch {
      // Nothing more can be done; the page still tells the visitor
    }
  }
  return opened;
}
