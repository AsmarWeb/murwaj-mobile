const WHATSAPP_SHIPPING_METHODS = new Set([
  'Standard Shipping',
  'Express Shipping',
  'Free Shipping',
  'Pickup',
]);

/** Only accept the normalized digit-only number returned by our own API. */
export function buildWhatsAppUrl(number: string, message: string): string | null {
  if (!/^[1-9]\d{7,14}$/.test(number) || !message.trim()) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

/**
 * Normalize UAE local and international phone formats to the strict
 * international format required by the WhatsApp checkout API.
 */
export function normalizeUaePhoneNumber(value: string): string | null {
  const asciiDigits = value.replace(/[٠-٩]/g, (digit) =>
    String(digit.charCodeAt(0) - '٠'.charCodeAt(0)),
  );
  const compact = asciiDigits.trim().replace(/[\s()-]/g, '');
  let digits: string;

  if (compact.startsWith('+971')) {
    digits = compact.slice(1);
  } else if (compact.startsWith('00971')) {
    digits = compact.slice(2);
  } else if (compact.startsWith('971')) {
    digits = compact;
  } else if (/^0[0-9]{8,9}$/.test(compact)) {
    digits = `971${compact.slice(1)}`;
  } else {
    return null;
  }

  return /^971[0-9]{8,9}$/.test(digits) ? `+${digits}` : null;
}

const WHATSAPP_EMIRATES = new Set([
  'abu_dhabi',
  'dubai',
  'sharjah',
  'ajman',
  'umm_al_quwain',
  'ras_al_khaimah',
  'fujairah',
]);

export function isSupportedUaeEmirate(value: string | null | undefined): boolean {
  return typeof value === 'string' && WHATSAPP_EMIRATES.has(value);
}

export function isSupportedWhatsAppShippingMethod(method: string | null | undefined): boolean {
  return typeof method === 'string' && WHATSAPP_SHIPPING_METHODS.has(method);
}

/** Any method other than Pickup requires a delivery address; unsupported methods are blocked separately. */
export function requiresWhatsAppDeliveryAddress(
  methods: readonly (string | null | undefined)[],
): boolean {
  return methods.some((method) => method !== 'Pickup');
}
