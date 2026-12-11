// @vitest-environment jsdom
// A Play card draws from the tab's model (`usePlay`): drawn anywhere else, it
// says so rather than drawing from nothing. Drawn with one (`renderWithPlay`),
// it reads the character the model was built from.
import { cleanup, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { newCharacterDoc } from '@/engine/types';
import { renderWithPlay } from '../../../../../tests-fixtures/playModel';
import { makeTestContext } from '../../../../../tests-fixtures/testWorld';
import { InspirationConcentration } from './InspirationConcentration';

afterEach(cleanup);

describe('a Play card', () => {
  it('says it is outside the Play tab when no model is above it', () => {
    expect(() => renderToStaticMarkup(<InspirationConcentration />)).toThrow(/PlayContext/);
  });

  it('reads the play state of the character its model was built from', () => {
    const doc = newCharacterDoc('p1', 'Hero', 't');
    doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 1, hp: ['avg'] }];
    doc.play.inspiration = true;
    doc.play.concentratingOn = { label: 'Bless' };
    const sheet = deriveSheet(doc, makeTestContext());
    renderWithPlay(<InspirationConcentration />, { doc, sheet });
    expect(screen.getByRole('button', { name: /Inspiration/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByText('Bless')).toBeTruthy();
  });
});
