import React, { useEffect, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import { useApp } from '../session-context';
import { Button, Busy, ErrorText, Money, styles, Txt, useText } from '../components/ui';
import { stripeUrl, terminal } from '../core/api';
import type { CheckoutState } from '../core/types';
import type { CheckoutJournal } from '../core/checkout';
import { statusLabel } from './shopping';

/** Recovery-only UI for Stripe attempts created before WhatsApp became the purchase path. */
export function CheckoutScreen({
  journal,
  order,
}: {
  journal: CheckoutJournal;
  order: (id: number) => void;
}) {
  const { locale, checked } = useApp();
  const t = useText();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [state, setState] = useState<CheckoutState | null>(null);
  const [, setVersion] = useState(0);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    let active = true;
    void journal.restore().then((attempt) => {
      if (active) {
        setState(attempt?.state ?? null);
        setRestored(true);
      }
    }).catch((e) => {
      if (active) setError(e);
    }).finally(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, [journal]);

  // Returning from Stripe never proves payment; only the server can confirm it.
  useEffect(() => {
    const listener = AppState.addEventListener('change', (next) => {
      if (next === 'active' && checked && journal.attempt?.orderId && !journal.busy) {
        void journal.refresh().then((s) => {
          setState(s);
          setVersion((x) => x + 1);
        }).catch(setError);
      }
    });
    return () => listener.remove();
  }, [journal, checked]);

  async function run(task: () => Promise<CheckoutState>) {
    if (busy || journal.busy || !checked) return;
    setBusy(true);
    setError(null);
    try {
      setState(await task());
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
      setVersion((x) => x + 1);
    }
  }

  async function openPayment() {
    const url = stripeUrl(state?.checkout_url ?? null);
    if (!url) return;
    try {
      await WebBrowser.openBrowserAsync(url);
      if (journal.attempt?.orderId && !journal.busy) await run(() => journal.refresh());
    } catch (e) {
      setError(e);
    }
  }

  const attempt = journal.attempt;
  const inExpoGo = Constants.executionEnvironment === 'storeClient';

  return (
    <View style={{ gap: 16 }}>
      <Txt title>{t('استعادة دفعة سابقة', 'Recover an earlier payment')}</Txt>
      <Txt muted>
        {t(
          'هذا المسار مخصص لمحاولات Stripe القديمة فقط. الطلبات الجديدة للمنتجات تتم مع المتجر عبر WhatsApp.',
          'This screen is only for recovering legacy Stripe attempts. New product requests are sent to stores through WhatsApp.',
        )}
      </Txt>
      <ErrorText error={error} />
      {(!ready || busy) && <Busy />}
      {inExpoGo && attempt?.orderId && (
        <Txt muted>
          {t('فتح صفحة الدفع يحتاج Development Build برابط murwaj.', 'Opening payment requires a Development Build with the murwaj scheme.')}
        </Txt>
      )}

      {attempt ? (
        <>
          <View style={styles.card}>
            <Txt title>{t('محاولة الدفع الأصلية', 'Original checkout attempt')}</Txt>
            <Txt muted>
              {t('لن ننشئ طلباً جديداً. سنستعيد المحاولة القديمة باستخدام مفتاحها الأصلي.', 'No new order will be created. Recovery uses the original attempt key.')}
            </Txt>
            <Txt>{t('المتجر', 'Store')}: {attempt.body.shop_id}</Txt>
            {attempt.orderId && <Txt>{t('رقم الطلب', 'Order ID')}: {attempt.orderId}</Txt>}
            {state && (
              <>
                <Txt>{statusLabel(state.payment_status, locale === 'ar')} · {statusLabel(state.checkout_state, locale === 'ar')}</Txt>
                <Money value={state.total} currency={state.currency} />
              </>
            )}
          </View>

          {attempt.rejected ? (
            <Txt muted>
              {t('لم يعثر الخادم على عملية Stripe قديمة لهذا المفتاح. لم يتم إنشاء طلب أو خصم مخزون.', 'No legacy Stripe attempt exists for this key. No order was created and no inventory was reserved.')}
            </Txt>
          ) : !state || !terminal(state) ? (
            <>
              <Button disabled={busy || !checked} label={t('استعادة الدفع الأصلي', 'Recover original payment')} onPress={() => void run(() => journal.recover())} />
              {attempt.orderId && (
                <>
                  <Button disabled={busy || !checked} secondary label={t('التحقق من حالة الدفع', 'Check payment status')} onPress={() => void run(() => journal.refresh())} />
                  <Button disabled={busy || !checked} secondary label={t('إلغاء محاولة الدفع', 'Cancel payment attempt')} onPress={() => Alert.alert(
                    t('إلغاء الدفع؟', 'Cancel payment?'),
                    t('يؤكد الخادم الإلغاء قبل تحرير المخزون.', 'The server confirms expiry before releasing inventory.'),
                    [
                      { text: t('رجوع', 'Back'), style: 'cancel' },
                      { text: t('إلغاء المحاولة', 'Cancel attempt'), style: 'destructive', onPress: () => void run(() => journal.cancel()) },
                    ],
                  )} />
                </>
              )}
            </>
          ) : (
            <Txt>{state.payment_status === 'paid' ? t('أكد الخادم إتمام الدفع.', 'The server confirmed payment.') : t('انتهت محاولة الدفع.', 'This checkout is closed.')}</Txt>
          )}

          {stripeUrl(state?.checkout_url ?? null) && state && !terminal(state) && (
            <Button disabled={busy || inExpoGo || !checked} label={t('فتح صفحة Stripe الآمنة', 'Open secure Stripe checkout')} onPress={() => void openPayment()} />
          )}
          {attempt.orderId && <Button secondary label={t('عرض الطلب', 'View order')} onPress={() => order(attempt.orderId!)} />}
          {(attempt.rejected || (state && terminal(state))) && (
            <Button secondary disabled={busy} label={t('إغلاق المحاولة المحفوظة', 'Close saved attempt')} onPress={() => {
              void journal.forgetFinished().then(() => {
                setState(null);
                setVersion((x) => x + 1);
              }).catch(setError);
            }} />
          )}
        </>
      ) : ready && restored ? (
        <Txt muted>{t('لا توجد محاولة دفع قديمة محفوظة. يمكنك إرسال طلب جديد من السلة عبر WhatsApp.', 'No saved legacy payment attempt. New product requests can be sent from your basket through WhatsApp.')}</Txt>
      ) : null}
    </View>
  );
}
