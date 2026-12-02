// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_FORMAT, type FullBackupEnvelope, type ParsedFullBackup } from '@/db/backup';
import { getAnnouncerState, resetAnnouncer } from '@/stores/announcer';
import { noticeStore } from '@/stores/notices';
import { namelessControls } from '../../../tests-fixtures/a11y';

const backupMocks = vi.hoisted(() => ({
  exportFullBackup: vi.fn<() => Promise<FullBackupEnvelope>>(),
  restoreFullBackup:
    vi.fn<
      (parsed: ParsedFullBackup, mode?: 'merge' | 'replace') => Promise<ParsedFullBackup['summary']>
    >(),
}));

const downloadMocks = vi.hoisted(() => ({
  downloadJson: vi.fn(),
}));

const dialogMocks = vi.hoisted(() => ({
  askConfirm:
    vi.fn<(opts: { title: string; detail?: string; confirmLabel?: string }) => Promise<boolean>>(),
}));

vi.mock('@/db/backup', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/db/backup')>();
  return {
    ...real,
    exportFullBackup: backupMocks.exportFullBackup,
    restoreFullBackup: backupMocks.restoreFullBackup,
  };
});
vi.mock('@/lib/download', () => ({ downloadJson: downloadMocks.downloadJson }));
vi.mock('@/ui/dialogs', () => ({ askConfirm: dialogMocks.askConfirm }));

const { BackupSection, restoreConfirmDetail } = await import('./BackupSection');

function jsonFile(content: string, name = 'backup.json'): File {
  const file = new File([content], name, { type: 'application/json' });
  // jsdom's File occasionally lacks `.text()` depending on version.
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) });
  }
  return file;
}

afterEach(() => {
  cleanup();
  backupMocks.exportFullBackup.mockReset();
  backupMocks.restoreFullBackup.mockReset();
  downloadMocks.downloadJson.mockReset();
  dialogMocks.askConfirm.mockReset();
  noticeStore.getState().clear();
  resetAnnouncer();
});

describe('BackupSection', () => {
  it('renders accessible backup and restore controls with no nameless buttons', () => {
    render(<BackupSection />);
    expect(namelessControls()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Export full backup' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore from backup' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('exports a dated backup JSON file and announces the exported counts', async () => {
    const envelope: FullBackupEnvelope = {
      $format: BACKUP_FORMAT,
      exportedAt: '2026-12-01T12:00:00.000Z',
      characters: [{ id: 'c1' } as never, { id: 'c2' } as never],
      homebrewFiles: [{ id: 'h1' } as never],
      settings: [{ key: 'sourcePolicy', value: { mode: 'all', except: [] } }],
    };
    backupMocks.exportFullBackup.mockResolvedValueOnce(envelope);

    render(<BackupSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Export full backup' }));

    await waitFor(() => expect(downloadMocks.downloadJson).toHaveBeenCalledOnce());
    const [fileName, payload] = downloadMocks.downloadJson.mock.calls[0] ?? [];
    expect(fileName).toMatch(/^cast-guidance-backup-\d{4}-\d{2}-\d{2}$/);
    expect(payload).toEqual(envelope);

    const expected =
      'Backup exported: 2 characters, 1 homebrew collection, and your device settings.';
    expect(await screen.findByText(expected)).toBeTruthy();
    expect(getAnnouncerState().messages.map((m) => m.text)).toContain(expected);
  });

  it('parses a chosen backup, asks for confirmation with exact counts, restores, and notifies', async () => {
    const raw: FullBackupEnvelope = {
      $format: BACKUP_FORMAT,
      exportedAt: '2026-12-01T12:00:00.000Z',
      characters: [
        { id: 'c1', name: 'Aria' } as never,
        { id: 'c2', name: 'Borin' } as never,
        { id: 'c3', name: 'Cael' } as never,
      ],
      homebrewFiles: [
        {
          id: 'h1',
          fileName: 'a.json',
          json: { _meta: { sources: [{ json: 'A' }] } },
          enabled: true,
          editable: false,
          sourceIds: ['A'],
          counts: {},
          addedAt: 1,
        },
        {
          id: 'h2',
          fileName: 'b.json',
          json: { _meta: { sources: [{ json: 'B' }] } },
          enabled: true,
          editable: false,
          sourceIds: ['B'],
          counts: {},
          addedAt: 2,
        },
      ],
      settings: [{ key: 'sourcePolicy', value: { mode: 'only', sources: ['PHB'] } }],
    };
    dialogMocks.askConfirm.mockResolvedValueOnce(true);
    backupMocks.restoreFullBackup.mockResolvedValueOnce({
      characterCount: 3,
      homebrewCount: 2,
      settingCount: 1,
    });

    const { container } = render(<BackupSection />);
    const input = container.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('missing file input');

    fireEvent.change(input, { target: { files: [jsonFile(JSON.stringify(raw))] } });

    await waitFor(() => expect(dialogMocks.askConfirm).toHaveBeenCalledOnce());
    expect(dialogMocks.askConfirm).toHaveBeenCalledWith({
      title: 'Restore from backup?',
      detail:
        'Restore 3 characters, 2 homebrew collections, and your device settings? Existing items with the same ID will be updated; others are kept.',
      confirmLabel: 'Restore',
    });

    await waitFor(() => expect(backupMocks.restoreFullBackup).toHaveBeenCalledOnce());
    expect(backupMocks.restoreFullBackup.mock.calls[0]?.[1]).toBe('merge');
    expect(noticeStore.getState().notice).toEqual({
      title: 'Backup restored',
      detail: 'Restored 3 characters, 2 homebrew collections, and your device settings.',
      tone: 'good',
    });
    expect(
      await screen.findByText(
        'Restored 3 characters, 2 homebrew collections, and your device settings.',
      ),
    ).toBeTruthy();
  });

  it('does not restore when the user cancels the confirmation dialog', async () => {
    const raw: FullBackupEnvelope = {
      $format: BACKUP_FORMAT,
      exportedAt: '2026-12-01T12:00:00.000Z',
      characters: [{ id: 'c1', name: 'Aria' } as never],
      homebrewFiles: [],
      settings: [],
    };
    dialogMocks.askConfirm.mockResolvedValueOnce(false);

    const { container } = render(<BackupSection />);
    const input = container.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('missing file input');

    fireEvent.change(input, { target: { files: [jsonFile(JSON.stringify(raw))] } });

    await waitFor(() => expect(dialogMocks.askConfirm).toHaveBeenCalledOnce());
    expect(backupMocks.restoreFullBackup).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reports invalid JSON or malformed backups as an alert without opening confirmation', async () => {
    const { container } = render(<BackupSection />);
    const input = container.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('missing file input');

    fireEvent.change(input, { target: { files: [jsonFile('{not json')] } });
    expect((await screen.findByRole('alert')).textContent).toContain('File is not valid JSON.');
    expect(dialogMocks.askConfirm).not.toHaveBeenCalled();

    fireEvent.change(input, {
      target: { files: [jsonFile(JSON.stringify({ $format: 'wrong@1' }))] },
    });
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'This is not a Cast Guidance backup file.',
      ),
    );
    expect(backupMocks.restoreFullBackup).not.toHaveBeenCalled();
  });

  it('omits device settings wording when the backup contains no settings', () => {
    expect(restoreConfirmDetail({ characterCount: 1, homebrewCount: 0, settingCount: 0 })).toBe(
      'Restore 1 character and 0 homebrew collections? Existing items with the same ID will be updated; others are kept.',
    );
  });
});
