import React, { useEffect, useState } from 'react';
import { ControlPanel } from './components/ControlPanel';
import { PowerWidget } from './components/widgets/PowerWidget';
import { NearbyWidget } from './components/widgets/NearbyWidget';
import { LadderWidget } from './components/widgets/LadderWidget';
import { GroupsWidget } from './components/widgets/GroupsWidget';
import { RouteInfoWidget } from './components/widgets/RouteInfoWidget';
import { MusicWidget } from './components/widgets/MusicWidget';
import { PowerGraphWidget } from './components/widgets/PowerGraphWidget';
import { MiniMapWidget } from './components/widgets/MiniMapWidget';
import { ElevationZoomWidget } from './components/widgets/ElevationZoomWidget';

function normalizeHash(rawHash: string): string {
  const withoutHash = rawHash.replace(/^#/, '');
  const pathOnly = withoutHash.split('?')[0] ?? '';
  return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
}

export const App: React.FC = () => {
  const [route, setRoute] = useState<string>(() => normalizeHash(window.location.hash));

  useEffect(() => {
    const handleHashChange = (): void => {
      setRoute(normalizeHash(window.location.hash));
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  switch (route) {
    case '/widget/power':
      return <PowerWidget />;
    case '/widget/nearby':
      return <NearbyWidget />;
    case '/widget/ladder':
      return <LadderWidget />;
    case '/widget/groups':
      return <GroupsWidget />;
    case '/widget/route-info':
      return <RouteInfoWidget />;
    case '/widget/music':
      return <MusicWidget />;
    case '/widget/power-graph':
      return <PowerGraphWidget />;
    case '/widget/minimap':
      return <MiniMapWidget />;
    case '/widget/elevation':
      return <ElevationZoomWidget />;
    default:
      return <ControlPanel />;
  }
};
