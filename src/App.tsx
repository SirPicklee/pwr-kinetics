import { useState } from 'react';
import { ControlRoomTab } from './ui/ControlRoomTab.tsx';
import { ControllersTab } from './ui/ControllersTab.tsx';
import { ModelTab } from './ui/ModelTab.tsx';
import { ScenariosTab } from './ui/ScenariosTab.tsx';

type TabId = 'control-room' | 'scenarios' | 'controllers' | 'model';

const TABS: { id: TabId; label: string }[] = [
  { id: 'control-room', label: 'Control room' },
  { id: 'scenarios', label: 'Accident scenarios' },
  { id: 'controllers', label: 'Controller comparison' },
  { id: 'model', label: 'Validation & model' },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('control-room');
  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>PWR Point Kinetics</h1>
          <p className="subtitle">
            Six-group point kinetics, lumped fuel–cladding–coolant heat transfer, Doppler and moderator feedback,
            decay heat, reactor protection and rod control — for a 3411 MWt four-loop PWR, running in your browser.
          </p>
        </div>
      </header>
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === tab}
            className={t.id === tab ? 'active' : ''}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'control-room' && <ControlRoomTab />}
        {tab === 'scenarios' && <ScenariosTab />}
        {tab === 'controllers' && <ControllersTab />}
        {tab === 'model' && <ModelTab />}
      </main>
    </div>
  );
}
