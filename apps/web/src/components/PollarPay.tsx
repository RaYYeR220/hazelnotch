'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { PollarProvider, usePollar, addressForChain } from '@pollar/react';
import '@pollar/react/styles.css';
import type { Address } from '@solana/kit';
import { api } from '@/lib/client';
import { deployment } from '@/lib/deployment';
import styles from './PollarPay.module.css';

export const POLLAR_KEY = process.env.NEXT_PUBLIC_POLLAR_KEY ?? '';

type Props = {
  seat: Address;
  inbox: Address;
  contribution: string;
  onSent: (signature: string) => void;
  onError: (message: string) => void;
};

/**
 * Pay a seat's turn from a Pollar email wallet: sign in with an email code,
 * and Pollar sends test dollars into the seat's inbox. The member never signs;
 * the circle's permissionless crank credits the inbox on its next tick.
 */
export function PollarPay(props: Props) {
  const client = useMemo(() => ({ apiKey: POLLAR_KEY }), []);
  if (!POLLAR_KEY) return null;
  return (
    <PollarProvider client={client}>
      <PayButton {...props} />
    </PollarProvider>
  );
}

function PayButton({ seat, inbox, contribution, onSent, onError }: Props) {
  const { isAuthenticated, wallets, openLoginModal, sendPayment } = usePollar();
  const [phase, setPhase] = useState<'idle' | 'login' | 'funding' | 'sending' | 'sent'>('idle');
  const wanted = useRef(false);
  const solana = addressForChain(wallets, 'SOLANA');

  const pay = async () => {
    if (!solana) return;
    try {
      setPhase('funding');
      await api.faucet(solana as Address).catch(() => null);
      setPhase('sending');
      let outcome = await sendPayment({ chain: 'SOLANA', destination: seat, amount: contribution, mint: deployment.testUsdMint });
      if (outcome.status === 'error') {
        // Some routes want the token account itself rather than its owner.
        outcome = await sendPayment({ chain: 'SOLANA', destination: inbox, amount: contribution, mint: deployment.testUsdMint });
      }
      if (outcome.status !== 'success' && outcome.status !== 'pending') {
        const msg = 'message' in outcome && typeof outcome.message === 'string' ? outcome.message : `Pollar: ${outcome.status}`;
        throw new Error(msg);
      }
      setPhase('sent');
      onSent(outcome.hash);
    } catch (e) {
      setPhase('idle');
      onError(String((e as Error).message ?? e));
    }
  };

  // Continue automatically once the email login finishes.
  useEffect(() => {
    if (wanted.current && isAuthenticated && solana && phase === 'login') {
      wanted.current = false;
      void pay();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, solana, phase]);

  const click = () => {
    if (isAuthenticated && solana) return void pay();
    wanted.current = true;
    setPhase('login');
    openLoginModal();
  };

  return (
    <button className={styles.btn} onClick={click} disabled={phase === 'funding' || phase === 'sending'}>
      {phase === 'funding' && 'Topping up the email wallet…'}
      {phase === 'sending' && 'Sending into your seat’s inbox…'}
      {phase === 'sent' && 'Sent — credited on the next tick'}
      {(phase === 'idle' || phase === 'login') && 'Pay by email (Pollar)'}
    </button>
  );
}
