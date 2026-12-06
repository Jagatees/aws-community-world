import { lazy, Suspense } from 'react';
import LoadingState from './LoadingState';

const CommunityDaySingaporeApp = lazy(() => import('./CommunityDaySingaporeApp.jsx'));

export default function CommunityDaySingaporeRoute() {
  return (
    <Suspense fallback={<LoadingState message="Loading Community Day Singapore..." />}>
      <CommunityDaySingaporeApp />
    </Suspense>
  );
}
