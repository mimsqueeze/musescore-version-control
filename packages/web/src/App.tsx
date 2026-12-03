import { useEffect, useState } from 'react';
import { HubView } from './components/HubView.tsx';
import { ResolverView } from './components/ResolverView.tsx';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [serverMode, setServerMode] = useState<'loading' | 'hub' | 'resolver'>('loading');
  const [inMerge, setInMerge] = useState(false);

  useEffect(() => {
    fetch('/api/mode')
      .then((r) => (r.ok ? r.json() : { mode: 'resolver', hasActiveMerge: true }))
      .then((data: { mode?: string; hasActiveMerge?: boolean }) => {
        if (data.mode === 'hub') {
          setServerMode('hub');
          setInMerge(Boolean(data.hasActiveMerge));
        } else {
          setServerMode('resolver');
          setInMerge(true);
        }
      })
      .catch(() => {
        setServerMode('resolver');
        setInMerge(true);
      });
  }, []);

  const toggleTheme = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'));

  async function handleBackToHub() {
    await fetch('/api/hub/merge/close', { method: 'POST' }).catch(() => {});
    setInMerge(false);
  }

  if (serverMode === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#efeae0] text-sm text-stone-500">
        Connecting to MuseScore Version Control...
      </div>
    );
  }

  if (serverMode === 'hub' && !inMerge) {
    return (
      <HubView
        theme={theme}
        onToggleTheme={toggleTheme}
        onEnterMerge={() => setInMerge(true)}
      />
    );
  }

  return (
    <ResolverView
      theme={theme}
      onToggleTheme={toggleTheme}
      onBackToHub={serverMode === 'hub' ? handleBackToHub : undefined}
      onPublishedToMain={serverMode === 'hub' ? handleBackToHub : undefined}
    />
  );
}
