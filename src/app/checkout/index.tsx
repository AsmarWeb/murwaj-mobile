import React from 'react';
import { router } from 'expo-router';
import { Page } from '../../components/page';
import { CheckoutScreen } from '../../screens/checkout';
import { useCheckout } from '../../checkout-context';

export default function CheckoutRecovery() {
  const journal = useCheckout();
  return (
    <Page privatePage>
      {journal && (
        <CheckoutScreen
          journal={journal}
          order={(orderId) => router.replace({ pathname: '/order/[id]', params: { id: String(orderId) } })}
        />
      )}
    </Page>
  );
}
