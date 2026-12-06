import React from 'react';
import { router } from 'expo-router';
import { Page } from '../../components/page';
import { CartScreen } from '../../screens/shopping';
import { nav } from '../../navigation';
export default function Cart() {
  return (
    <Page privatePage>
      <CartScreen
        discover={() => router.navigate('/search')}
        recoverCheckout={() => router.push('/checkout')}
        product={nav.product}
whatsappCheckout={(shopId) =>
          router.push({ pathname: '/whatsapp-checkout', params: { shopId: String(shopId) } })
        }
      />
    </Page>
  );
}
