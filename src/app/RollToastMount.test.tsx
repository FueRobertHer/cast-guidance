// @vitest-environment jsdom
// The shell hands the roll toast the table rule sheet its crit chip opens.
import { render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CritRuleSheet } from '@/ui/RollToast';
import { RollToastMount } from './RollToastMount';

const given = vi.hoisted(() => ({ sheet: undefined as unknown }));
vi.mock('@/ui/LazyRollToast', () => ({
  LazyRollToast: ({ ruleSheet }: { ruleSheet?: unknown }) => {
    given.sheet = ruleSheet;
    return null;
  },
}));

describe('RollToastMount', () => {
  it('gives the toast a sheet that opens as the Critical hits rule', async () => {
    render(<RollToastMount />);
    const Sheet = given.sheet as CritRuleSheet | undefined;
    expect(Sheet).toBeDefined();
    if (Sheet === undefined) return;
    render(
      <Suspense fallback={null}>
        <Sheet
          rule="critDamage"
          onClose={() => undefined}
          character={null}
          mine={false}
          returnFocus={null}
        />
      </Suspense>,
    );
    expect(
      await screen.findByRole('dialog', { name: 'Critical hits' }, { timeout: 5000 }),
    ).toBeTruthy();
  });
});
