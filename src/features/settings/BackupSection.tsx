import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  BACKUP_LIMITS,
  type BackupSummary,
  exportFullBackup,
  parseFullBackup,
  restoreFullBackup,
} from '@/db/backup';
import { readFileTextBounded } from '@/lib/boundedRead';
import { downloadJson } from '@/lib/download';
import { storageErrorText } from '@/lib/storageErrors';
import { announce } from '@/stores/announcer';
import { notify } from '@/stores/notices';
import { Button } from '@/ui/Button';
import { askConfirm } from '@/ui/dialogs';

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

/** Human summary of a backup's contents for confirmations and status messages. */
export function backupCountsText({
  characterCount,
  homebrewCount,
  settingCount,
}: BackupSummary): string {
  const chars = plural(characterCount, 'character');
  const brews = plural(homebrewCount, 'homebrew collection');
  return settingCount > 0
    ? `${chars}, ${brews}, and your device settings`
    : `${chars} and ${brews}`;
}

/** Confirmation detail shown before writing a parsed backup into IndexedDB. */
export function restoreConfirmDetail(summary: BackupSummary): string {
  return `Restore ${backupCountsText(summary)}? Existing items with the same ID will be updated; others are kept.`;
}

function localDateStamp(now = new Date()): string {
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Full-device backup and restore controls rendered in Settings under
 * "Your data & privacy".
 */
export function BackupSection() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'export' | 'restore' | null>(null);
  const [status, setStatus] = useState<string>();
  const [error, setError] = useState<string>();

  const runExport = async () => {
    if (busy !== null) return;
    setBusy('export');
    setError(undefined);
    try {
      const envelope = await exportFullBackup();
      downloadJson(`cast-guidance-backup-${localDateStamp()}`, envelope);
      const summary: BackupSummary = {
        characterCount: envelope.characters.length,
        homebrewCount: envelope.homebrewFiles.length,
        settingCount: envelope.settings.length,
      };
      const message = `Backup exported: ${backupCountsText(summary)}.`;
      setStatus(message);
      announce(message, { key: 'backup-export', repeat: true });
    } catch (err) {
      setError(`Backup export failed: ${storageErrorText(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const runRestore = async (file: File) => {
    if (busy !== null) return;
    setBusy('restore');
    setError(undefined);
    try {
      const text = await readFileTextBounded(file, BACKUP_LIMITS.maxImportBytes);
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new Error('File is not valid JSON.');
      }
      const parsed = parseFullBackup(raw);
      const ok = await askConfirm({
        title: 'Restore from backup?',
        detail: restoreConfirmDetail(parsed.summary),
        confirmLabel: 'Restore',
      });
      if (!ok) return;
      const restored = await restoreFullBackup(parsed, 'merge');
      const detail = `Restored ${backupCountsText(restored)}.`;
      setStatus(detail);
      notify({ title: 'Backup restored', detail, tone: 'good' });
    } catch (err) {
      setError(`Restore failed: ${storageErrorText(err)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          variant="outline"
          aria-disabled={busy !== null}
          aria-busy={busy === 'export'}
          onClick={() => void runExport()}
        >
          <Download size={18} aria-hidden="true" />
          {busy === 'export' ? 'Exporting…' : 'Export full backup'}
        </Button>
        <Button
          variant="outline"
          aria-disabled={busy !== null}
          aria-busy={busy === 'restore'}
          onClick={() => {
            if (busy === null) fileInput.current?.click();
          }}
        >
          <Upload size={18} aria-hidden="true" />
          {busy === 'restore' ? 'Restoring…' : 'Restore from backup'}
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file !== undefined) void runRestore(file);
            e.target.value = '';
          }}
        />
      </div>
      {status !== undefined && <p className="px-1 text-caption text-ink-muted">{status}</p>}
      {error !== undefined && (
        <p role="alert" className="px-1 text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
