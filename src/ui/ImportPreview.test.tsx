// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ImportPreviewDialog } from './ImportPreview';

beforeAll(() => {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    }) as MediaQueryList;
});

afterEach(cleanup);

describe('ImportPreviewDialog', () => {
  it('pins the action row as a non-shrinking sibling of the scrolling details inside an overflow-hidden panel', () => {
    const onImport = vi.fn();
    const onCancel = vi.fn();
    render(
      <ImportPreviewDialog
        title={'Import "Complete_Compendium_5.5e_2024_Ultra_Long_Filename.xml"?'}
        description="Nothing is added until you choose Import."
        onDismiss={onCancel}
        actions={[
          { label: 'Cancel', onClick: onCancel },
          { label: 'Import 141 books', onClick: onImport, primary: true },
        ]}
      >
        <p>Lots of clashes and details</p>
      </ImportPreviewDialog>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('max-h-[85dvh]');
    expect(dialog.className).toContain('flex-col');
    expect(dialog.className).toContain('overflow-hidden');

    const title = within(dialog).getByRole('heading', { level: 2 });
    expect(title.className).toContain('break-words');
    expect(title.parentElement?.className).toContain('shrink-0');

    const descId = dialog.getAttribute('aria-describedby');
    const description = descId === null ? null : document.getElementById(descId);
    expect(description?.className).toContain('shrink-0');

    const details = within(dialog).getByRole('region', { name: 'Import details' });
    expect(details.className).toContain('min-h-0');
    expect(details.className).toContain('flex-1');
    expect(details.className).toContain('overflow-y-auto');
    expect(details.parentElement).toBe(dialog);

    const importBtn = within(dialog).getByRole('button', { name: 'Import 141 books' });
    const actionsRow = importBtn.parentElement;
    expect(actionsRow?.className).toContain('shrink-0');
    expect(actionsRow?.parentElement).toBe(dialog);

    fireEvent.click(importBtn);
    expect(onImport).toHaveBeenCalledOnce();
  });
});
