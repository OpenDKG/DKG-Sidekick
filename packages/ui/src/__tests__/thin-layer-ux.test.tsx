// SPDX-License-Identifier: GPL-3.0-or-later
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuickStartBanner } from '../components/workspace/QuickStartBanner';
import { RelaySyncCard } from '../components/workspace/RelaySyncCard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: Array<() => void> = [];

function mount(element: ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return container;
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  localStorage.clear();
});

describe('Thin Layer & General-Pop UX components', () => {
  it('renders QuickStartBanner with plain-language actions and dismisses cleanly', () => {
    const onWriteNote = vi.fn();
    const onConnectAi = vi.fn();
    const onClaimHandle = vi.fn();

    const container = mount(
      <QuickStartBanner
        accentHex="#2dd4bf"
        hasHandle={false}
        onWriteNote={onWriteNote}
        onConnectAi={onConnectAi}
        onClaimHandle={onClaimHandle}
      />,
    );

    expect(container.querySelector('[data-testid="quickstart-banner"]')).not.toBeNull();
    expect(container.textContent).toContain('DKG Sidekick');

    const buttons = Array.from(container.querySelectorAll('button'));
    const findBtn = (label: string) => buttons.find((b) => b.textContent?.includes(label));

    act(() => {
      findBtn('Write a note')?.click();
      findBtn('Connect AI tool')?.click();
      findBtn('Claim @handle')?.click();
    });

    expect(onWriteNote).toHaveBeenCalledTimes(1);
    expect(onConnectAi).toHaveBeenCalledTimes(1);
    expect(onClaimHandle).toHaveBeenCalledTimes(1);

    act(() => {
      (container.querySelector('button[aria-label="Dismiss welcome guide"]') as HTMLButtonElement | null)?.click();
    });
    expect(container.querySelector('[data-testid="quickstart-banner"]')).toBeNull();
  });

  it('renders RelaySyncCard with Cloud Relay recommended default and Advanced options', () => {
    const container = mount(<RelaySyncCard accentHex="#2dd4bf" daemonOnline={false} />);

    expect(container.querySelector('[data-testid="relay-sync-card"]')).not.toBeNull();
    expect(container.textContent).toContain('OpenDKG Cloud Relay (Recommended)');
    expect(container.textContent).toContain('Remote DKG Node (BYO)');
    expect(container.textContent).toContain('Local DKG V10 Node (Advanced)');
  });
});
