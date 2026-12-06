import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Page } from '../components/page';
import { WhatsAppCheckoutScreen } from '../screens/whatsapp-checkout';

export default function WhatsAppCheckout() {
  const { shopId } = useLocalSearchParams<{ shopId?: string }>();
  const id =
    shopId && /^[1-9]\d*$/.test(shopId) && Number.isSafeInteger(Number(shopId))
      ? Number(shopId)
      : undefined;

  return (
    <Page privatePage>
      <WhatsAppCheckoutScreen shopId={id} />
    </Page>
  );
}
