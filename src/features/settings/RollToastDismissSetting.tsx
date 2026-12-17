import { type KeyboardEvent, useState } from 'react';
import {
  clampRollToastSeconds,
  DEFAULT_ROLL_TOAST_SECONDS,
  MAX_ROLL_TOAST_SECONDS,
  MIN_ROLL_TOAST_SECONDS,
  ROLL_TOAST_PRESETS,
  setRollToastDismiss,
  useRollToastDismiss,
} from '@/lib/rollToastDismissPref';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { SettingSwitch } from '@/ui/SettingSwitch';
import { TextField } from '@/ui/TextField';

type Segment = '4' | '6' | '10' | 'custom';

const SEGMENTS: ReadonlyArray<{ value: Segment; label: string }> = [
  ...ROLL_TOAST_PRESETS.map((seconds) => ({
    value: String(seconds) as Segment,
    label: `${seconds} s`,
  })),
  { value: 'custom', label: 'Custom' },
];

const isPreset = (seconds: number) => (ROLL_TOAST_PRESETS as readonly number[]).includes(seconds);

/**
 * "Auto-dismiss roll results": on, a finished roll result hides after the
 * chosen pause (4, 6 or 10 seconds, or a custom 2 to 60); off, it stays until
 * it is closed or another roll replaces it. Prompts and results with an offer
 * still to decide stay open either way. Turning it off and on again during
 * this visit brings back the length chosen before.
 */
export function RollToastDismissSetting() {
  const choice = useRollToastDismiss();
  const on = choice !== 'off';
  // The length to bring back when the switch is turned on again.
  const [lastSeconds, setLastSeconds] = useState(DEFAULT_ROLL_TOAST_SECONDS);
  const seconds = on ? choice : lastSeconds;
  // Custom picked while a preset length is stored: the field shows it to change.
  const [customPicked, setCustomPicked] = useState(false);
  // What is typed in the field and not kept yet; null shows the stored length.
  const [draft, setDraft] = useState<string | null>(null);

  const toggle = (next: boolean) => {
    if (next) {
      setRollToastDismiss(lastSeconds);
    } else {
      setLastSeconds(seconds);
      setRollToastDismiss('off');
    }
  };

  const pick = (segment: Segment) => {
    setDraft(null);
    if (segment === 'custom') {
      setCustomPicked(true);
      return;
    }
    setCustomPicked(false);
    setRollToastDismiss(Number(segment));
  };

  const commit = () => {
    if (draft === null) return;
    const typed = draft.trim();
    const value = typed === '' ? Number.NaN : Number(typed);
    // Nothing, or not a number: the field goes back to the length kept.
    if (Number.isFinite(value)) setRollToastDismiss(clampRollToastSeconds(value));
    // A preset length typed here stays in Custom, so the field is not taken
    // away from under the cursor.
    setCustomPicked(true);
    setDraft(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') commit();
  };

  const custom = customPicked || !isPreset(seconds);

  return (
    <div className="flex flex-col gap-3">
      <SettingSwitch
        label="Auto-dismiss roll results"
        hint="Hide finished results after a pause. Prompts and undecided offers stay open until you act or close them."
        on={on}
        onChange={toggle}
      />
      {on ? (
        <>
          <SegmentedControl
            label="Auto-dismiss delay"
            options={SEGMENTS}
            value={custom ? 'custom' : (String(seconds) as Segment)}
            onChange={pick}
            block
          />
          {custom && (
            <TextField
              label="Seconds"
              help={`Seconds (${MIN_ROLL_TOAST_SECONDS} to ${MAX_ROLL_TOAST_SECONDS}). Pauses on hover or focus.`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              className="min-h-tap tabular-nums"
              value={draft ?? String(seconds)}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
              onKeyDown={onKeyDown}
            />
          )}
        </>
      ) : (
        <p className="text-caption text-ink-muted">
          Finished results stay open until you close them or make another roll.
        </p>
      )}
    </div>
  );
}
