// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeatureInfoSheet } from './FeatureInfoSheet';

// vaul reads this on close and jsdom does not provide it.
window.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  addListener: () => undefined,
  removeListener: () => undefined,
  dispatchEvent: () => false,
})) as typeof window.matchMedia;

vi.mock('@/data5e/hooks', () => ({
  useRegistry: () => ({
    changedEntries: () => [],
  }),
}));

afterEach(cleanup);

describe('FeatureInfoSheet', () => {
  it('renders a visible Close button that dismisses the sheet and restores focus', async () => {
    render(
      <FeatureInfoSheet
        title="Arcane Recovery"
        subtitle="Wizard 1 · 1/long rest"
        entries={['Once per day when you finish a Short Rest, you can recover spell slots.']}
        trigger={<button type="button">Arcane Recovery</button>}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Arcane Recovery' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Wizard 1 · 1/long rest')).toBeTruthy();
    expect(within(dialog).getByText(/recover spell slots/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Arcane Recovery' })),
    );
  });
});
