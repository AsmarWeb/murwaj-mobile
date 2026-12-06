import React, { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { useApp } from '../session-context';
import {
  Button,
  Busy,
  ErrorText,
  Field,
  Money,
  styles,
  Txt,
  useText,
  colors,
} from '../components/ui';
import type { Cart } from '../core/types';
import {
  buildWhatsAppUrl,
  isSupportedUaeEmirate,
  isSupportedWhatsAppShippingMethod,
  normalizeUaePhoneNumber,
  requiresWhatsAppDeliveryAddress,
} from '../core/whatsapp';

type WhatsAppRequestBody = {
  shop_id: number;
  recipient_name: string;
  recipient_phone: string;
  emirate: string;
  city: string;
  area: string;
  address_line: string;
  building: string;
  unit: string;
  landmark: string;
  map_url: string;
  delivery_notes: string;
};

type WhatsAppRequestReply = {
  data: {
    shop: { id: number; name: string };
    whatsapp_number: string;
    message: string;
    currency: 'AED';
    subtotal: string;
    request_type: 'inquiry_only';
  };
};

const emirates = [
  ['abu_dhabi', 'أبوظبي', 'Abu Dhabi'],
  ['dubai', 'دبي', 'Dubai'],
  ['sharjah', 'الشارقة', 'Sharjah'],
  ['ajman', 'عجمان', 'Ajman'],
  ['umm_al_quwain', 'أم القيوين', 'Umm Al Quwain'],
  ['ras_al_khaimah', 'رأس الخيمة', 'Ras Al Khaimah'],
  ['fujairah', 'الفجيرة', 'Fujairah'],
];

function shippingLabel(method: string | null | undefined, arabic: boolean): string {
  switch (method) {
    case 'Standard Shipping':
      return arabic ? 'شحن عادي' : 'Standard shipping';
    case 'Express Shipping':
      return arabic ? 'شحن سريع' : 'Express shipping';
    case 'Free Shipping':
      return arabic ? 'شحن مجاني' : 'Free shipping';
    case 'Pickup':
      return arabic ? 'استلام من المتجر' : 'Store pickup';
    default:
      return arabic ? 'طريقة شحن غير مدعومة' : 'Unsupported shipping method';
  }
}

export function WhatsAppCheckoutScreen({ shopId }: { shopId?: number }) {
  const { api, session, locale, checked } = useApp();
  const t = useText();
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [preparedLink, setPreparedLink] = useState<string | null>(null);
  const [body, setBody] = useState<WhatsAppRequestBody>({
    shop_id: shopId ?? 0,
    recipient_name: session?.user.name ?? '',
    recipient_phone: session?.user.phone ?? '',
    emirate: '',
    city: '',
    area: '',
    address_line: '',
    building: '',
    unit: '',
    landmark: '',
    map_url: '',
    delivery_notes: '',
  });

  useEffect(() => {
    let active = true;
    if (!checked || !session || !shopId) return;
    void api
      .request<{ data: Cart }>('/cart', session.token, locale)
      .then((reply) => {
        if (active) {
          setCart(reply.data);
          setError(null);
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, checked, locale, session, shopId]);

  const items = (cart?.items ?? []).filter((item) => item.product?.shop.id === shopId);
  const shop = items.find((item) => item.product)?.product?.shop ?? null;
  const shopName = shop ? (locale === 'ar' ? shop.name_ar || shop.name : shop.name) : '';
  const hasUnavailableItems = items.some((item) => !item.available || !item.product);
  const hasUnsupportedShipping = items.some(
    (item) => !isSupportedWhatsAppShippingMethod(item.product?.shipping_method),
  );
  const needsAddress = requiresWhatsAppDeliveryAddress(
    items.map((item) => item.product?.shipping_method),
  );
  const hasShippingFeeToConfirm = items.some((item) =>
    ['Standard Shipping', 'Express Shipping'].includes(item.product?.shipping_method ?? ''),
  );
  const direction = locale === 'ar' ? 'row-reverse' : 'row';

  async function openPreparedLink() {
    if (!preparedLink) return;
    try {
      await Linking.openURL(preparedLink);
    } catch (openError) {
      setError(openError);
    }
  }

  async function prepareRequest() {
    if (busy || !session || !checked || !shopId || !shop?.whatsapp_enabled) return;
    if (hasUnavailableItems || hasUnsupportedShipping) return;
    if (!body.recipient_name.trim() || !body.recipient_phone.trim()) {
      setError(
        new Error(t('أدخل اسم المستلم ورقم هاتفه.', 'Enter the recipient name and phone number.')),
      );
      return;
    }

    const normalizedPhone = normalizeUaePhoneNumber(body.recipient_phone);
    if (!normalizedPhone) {
      setError(
        new Error(
          t(
            'رقم الهاتف غير صالح. أدخل رقماً إماراتياً مثل 0501234567 أو +971501234567.',
            'Enter a valid UAE phone number, e.g. 0501234567 or +971501234567.',
          ),
        ),
      );
      return;
    }

    if (
      needsAddress &&
      (
        !isSupportedUaeEmirate(body.emirate) ||
        [body.city, body.area, body.address_line, body.building].some((value) => !value.trim())
      )
    ) {
      setError(
        new Error(
          t(
            'أكمل الإمارة والمدينة والمنطقة والعنوان والمبنى.',
            'Complete the emirate, city, area, street address and building.',
          ),
        ),
      );
      return;
    }

    setBusy(true);
    setError(null);
    setPreparedLink(null);
    try {
      const reply = await api.request<WhatsAppRequestReply>(
        '/cart/whatsapp-checkout',
        session.token,
        locale,
        { method: 'POST', body: { ...body, recipient_phone: normalizedPhone, shop_id: shopId } },
      );
      const data = reply?.data;
      if (
        !data ||
        data.request_type !== 'inquiry_only' ||
        data.shop?.id !== shopId ||
        typeof data.message !== 'string' ||
        typeof data.whatsapp_number !== 'string'
      ) {
        throw new Error(
          t(
            'تعذّر التحقق من بيانات طلب WhatsApp.',
            'Could not validate the WhatsApp request response.',
          ),
        );
      }
      const link = buildWhatsAppUrl(data.whatsapp_number, data.message);
      if (!link) {
        throw new Error(
          t(
            'رقم WhatsApp الذي أعاده المتجر غير صالح.',
            'The store returned an invalid WhatsApp number.',
          ),
        );
      }
      setPreparedLink(link);
      await Linking.openURL(link);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 6 }}>
        <Txt title>{t('طلب عبر WhatsApp', 'WhatsApp order request')}</Txt>
        <Txt muted>
          {t(
            'أرسل استفسار شراء إلى المتجر مباشرة. الطلب غير ملزم حتى يراجعه البائع ويؤكده.',
            'Send a purchase inquiry directly to the store. It is non-binding until the seller reviews and confirms it.',
          )}
        </Txt>
      </View>

      <ErrorText error={error} />
      {loading && (!checked || (!!session && !!shopId)) && <Busy />}

      {!shopId && <Txt muted>{t('رابط المتجر غير صالح.', 'The store link is invalid.')}</Txt>}

      {cart && items.length === 0 && (
        <Txt muted>
          {t(
            'لا توجد منتجات من هذا المتجر في سلتك. ارجع إلى السلة وحدد المتجر من جديد.',
            'There are no items from this store in your basket. Return to the basket and select the store again.',
          )}
        </Txt>
      )}

      {items.length > 0 && (
        <>
          <View style={[styles.card, { gap: 10, padding: 17 }]}>
            <Txt title>{shopName}</Txt>
            {items.map((item) => {
              const product = item.product;
              const title = product
                ? locale === 'ar'
                  ? product.title_ar || product.title
                  : product.title
                : t('منتج غير متاح', 'Unavailable product');
              const method = product?.shipping_method;
              return (
                <View key={item.id} style={{ gap: 6, paddingVertical: 5 }}>
                  <View
                    style={{ flexDirection: direction, justifyContent: 'space-between', gap: 12 }}
                  >
                    <View style={{ flex: 1, gap: 3 }}>
                      <Txt>{title}</Txt>
                      <Txt muted>{t(`الكمية: ${item.quantity}`, `Quantity: ${item.quantity}`)}</Txt>
                    </View>
                    <Money value={item.line_total} currency={cart?.currency || 'AED'} />
                  </View>
                  <View
                    style={{ flexDirection: direction, justifyContent: 'space-between', gap: 8 }}
                  >
                    <Txt muted>{t('طريقة الشحن', 'Shipping method')}</Txt>
                    <Txt>{shippingLabel(method, locale === 'ar')}</Txt>
                  </View>
                  {product?.delivery_days != null && (
                    <View
                      style={{ flexDirection: direction, justifyContent: 'space-between', gap: 8 }}
                    >
                      <Txt muted>{t('مدة التوصيل المحددة', 'Seller-set delivery time')}</Txt>
                      <Txt>
                        {t(`${product.delivery_days} يوم`, `${product.delivery_days} days`)}
                      </Txt>
                    </View>
                  )}
                  <View style={{ height: 1, backgroundColor: colors.line, marginTop: 5 }} />
                </View>
              );
            })}
            {hasShippingFeeToConfirm && (
              <Txt muted>
                {t(
                  'رسوم الشحن العادي أو السريع غير مضافة إلى مجموع المنتجات، وسيتم الاتفاق عليها مباشرة مع البائع عبر WhatsApp.',
                  'Standard or express shipping fees are not included in the product total and will be agreed directly with the seller on WhatsApp.',
                )}
              </Txt>
            )}
          </View>

          {!shop?.whatsapp_enabled && (
            <Txt muted>
              {t(
                'هذا المتجر لم يفعّل استقبال طلبات WhatsApp أو لا يملك رقماً صالحاً.',
                'This store has not enabled WhatsApp requests or has no valid number.',
              )}
            </Txt>
          )}
          {hasUnavailableItems && (
            <Txt muted>
              {t(
                'حدّث السلة أو أزل المنتجات غير المتوفرة قبل المتابعة.',
                'Refresh the basket or remove unavailable items before continuing.',
              )}
            </Txt>
          )}
          {hasUnsupportedShipping && (
            <Txt muted>
              {t(
                'توجد طريقة شحن غير مدعومة في طلب WhatsApp لهذا المتجر.',
                'This store has a shipping method that is not supported for WhatsApp requests.',
              )}
            </Txt>
          )}

          <View style={[styles.card, { gap: 12, padding: 17 }]}>
            <Txt title>{t('بيانات المستلم', 'Recipient details')}</Txt>
            <Field
              label={t('اسم المستلم', 'Recipient name')}
              value={body.recipient_name}
              maxLength={120}
              onChangeText={(value) =>
                setBody((current) => ({ ...current, recipient_name: value }))
              }
            />
            <Field
              label={t('رقم الهاتف الإماراتي', 'UAE phone number')}
              value={body.recipient_phone}
              maxLength={20}
              keyboardType="phone-pad"
              onChangeText={(value) =>
                setBody((current) => ({ ...current, recipient_phone: value }))
              }
            />
            <Txt muted>
              {t(
                'يمكنك إدخال الرقم المحلي أو الدولي، وسيتم تحويله تلقائياً إلى الصيغة الدولية.',
                'Enter a local or international UAE number; it will be normalized automatically.',
              )}
            </Txt>
          </View>

          {needsAddress && (
            <View style={[styles.card, { gap: 12, padding: 17 }]}>
              <Txt title>{t('عنوان التوصيل', 'Delivery address')}</Txt>
              <Txt muted>
                {t(
                  'نطلب العنوان لأن المنتجات المحددة تتضمن توصيلاً. لا يمكن تغيير طريقة الشحن التي حددها البائع.',
                  'An address is needed because these items include delivery. You cannot change the shipping method selected by the seller.',
                )}
              </Txt>
              <Txt title>{t('الإمارة', 'Emirate')}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {emirates.map(([id, ar, en]) => (
                  <Button
                    key={id}
                    secondary={body.emirate !== id}
                    label={t(ar, en)}
                    onPress={() => setBody((current) => ({ ...current, emirate: id }))}
                  />
                ))}
              </View>
              <Field
                label={t('المدينة', 'City')}
                value={body.city}
                maxLength={120}
                onChangeText={(value) => setBody((current) => ({ ...current, city: value }))}
              />
              <Field
                label={t('المنطقة', 'Area')}
                value={body.area}
                maxLength={120}
                onChangeText={(value) => setBody((current) => ({ ...current, area: value }))}
              />
              <Field
                label={t('الشارع والعنوان', 'Street address')}
                value={body.address_line}
                maxLength={500}
                onChangeText={(value) =>
                  setBody((current) => ({ ...current, address_line: value }))
                }
              />
              <Field
                label={t('المبنى', 'Building')}
                value={body.building}
                maxLength={120}
                onChangeText={(value) => setBody((current) => ({ ...current, building: value }))}
              />
              <Field
                label={t('الوحدة (اختياري)', 'Unit (optional)')}
                value={body.unit}
                maxLength={60}
                onChangeText={(value) => setBody((current) => ({ ...current, unit: value }))}
              />
              <Field
                label={t('معلم قريب (اختياري)', 'Nearby landmark (optional)')}
                value={body.landmark}
                maxLength={200}
                onChangeText={(value) => setBody((current) => ({ ...current, landmark: value }))}
              />
              <Field
                label={t('رابط موقع Google Maps (اختياري)', 'Google Maps location link (optional)')}
                value={body.map_url}
                maxLength={2048}
                autoCapitalize="none"
                keyboardType="url"
                onChangeText={(value) => setBody((current) => ({ ...current, map_url: value }))}
              />
            </View>
          )}

          <View style={[styles.card, { gap: 12, padding: 17 }]}>
            <Field
              label={t('ملاحظات التوصيل (اختياري)', 'Delivery notes (optional)')}
              value={body.delivery_notes}
              maxLength={500}
              multiline
              numberOfLines={3}
              onChangeText={(value) =>
                setBody((current) => ({ ...current, delivery_notes: value }))
              }
            />
            <Txt muted>
              {needsAddress
                ? t(
                    'سيتم إرسال تفاصيل المنتجات والعنوان وطريقة الشحن المحددة من البائع.',
                    'The products, address and seller-selected shipping methods will be included.',
                  )
                : t(
                    'جميع المنتجات للاستلام من المتجر، لذلك لا يلزم إدخال عنوان.',
                    'All items are store pickup, so no delivery address is needed.',
                  )}
            </Txt>
            <Txt muted>
              {t(
                'لن يُنشأ طلب أو دفع أو حجز مخزون. سيفتح WhatsApp برسالة جاهزة؛ راجعها واضغط إرسال بنفسك.',
                'No order, payment or stock reservation will be created. WhatsApp opens with a prepared message; review it and press Send yourself.',
              )}
            </Txt>
            <Button
              disabled={
                busy ||
                loading ||
                !checked ||
                !shop?.whatsapp_enabled ||
                hasUnavailableItems ||
                hasUnsupportedShipping ||
                !body.recipient_name.trim() ||
                !body.recipient_phone.trim()
              }
              label={t('متابعة إلى WhatsApp', 'Continue to WhatsApp')}
              onPress={() => void prepareRequest()}
            />
            {preparedLink && (
              <Button
                secondary
                label={t('فتح WhatsApp مرة أخرى', 'Open WhatsApp again')}
                onPress={() => void openPreparedLink()}
              />
            )}
          </View>
        </>
      )}
    </View>
  );
}
