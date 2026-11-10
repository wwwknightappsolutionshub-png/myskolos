import type { Metadata } from 'next';
import { TransportGateClient } from './gate-client';
import '../../auth.css';
import './gate.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Transport gate',
  robots: { index: false, follow: false },
};

export default function TransportGatePage() {
  return <TransportGateClient />;
}
