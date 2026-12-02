// @vitest-environment jsdom
// Only a failed load is quietly left out: an error the toast throws while it
// renders goes on up, to the app's error boundary, as it did before the toast
// loaded lazily.
import { act, render, screen } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LazyRollToast } from './LazyRollToast';

vi.mock('./RollToast', () => ({
  RollToast: () => {
    throw new Error('A bug in the toast');
  },
}));

class Caught extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { message: e.message };
  }
  render() {
    return this.state.message === null ? this.props.children : <p>Caught: {this.state.message}</p>;
  }
}

describe('LazyRollToast, the toast throwing as it renders', () => {
  it('lets the error reach the boundary above it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <Caught>
        <LazyRollToast />
      </Caught>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(screen.getByText('Caught: A bug in the toast')).toBeTruthy();
    vi.restoreAllMocks();
  });
});
