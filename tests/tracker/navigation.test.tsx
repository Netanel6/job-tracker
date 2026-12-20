import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TrackerRoute } from '@/app/TrackerRoute';
import { createTrackerServices } from '@/app/composition/tracker-client';
import { board } from './fixtures';

vi.mock('@/app/composition/tracker-client', () => ({
  createTrackerServices: vi.fn(),
}));

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

it('follows fragments through authentication and navigation, with focus on the linked content', async () => {
  const scroll = vi.fn();
  const old = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'scrollIntoView',
  );
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scroll,
  });
  try {
    window.history.replaceState(null, '', '#job-opening');
    vi.mocked(createTrackerServices).mockResolvedValue({
      session: {
        observe(next) {
          next(true);
          return vi.fn();
        },
        signIn: vi.fn(),
        signOut: vi.fn(),
      },
      board: {
        subscribe(next) {
          next({
            ok: true,
            value: {
              ...board,
              statuses: { 'availability:opening': { state: 'closed' } },
            },
          });
          return vi.fn();
        },
        change: vi.fn(),
      },
    });
    const { unmount } = render(
      <StrictMode>
        <TrackerRoute />
      </StrictMode>,
    );
    await waitFor(() => expect(screen.getByRole('article')).toHaveFocus());
    expect(screen.getByRole('button', { name: 'הכול 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const navigate = (fragment: string) => {
      window.history.replaceState(null, '', '#' + fragment);
      fireEvent(window, new HashChangeEvent('hashchange'));
    };
    navigate('applications');
    expect(screen.getByRole('main')).toHaveFocus();
    expect(screen.getByRole('table')).toBeVisible();
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'missing' },
    });
    expect(screen.queryByRole('table')).toBeNull();
    navigate('application-application');
    await waitFor(() =>
      expect(screen.getByRole('row', { name: /Employer/ })).toHaveFocus(),
    );
    navigate('resumes');
    expect(screen.getByRole('link', { name: 'resume.pdf' })).toBeVisible();
    navigate('openings');
    expect(screen.getByRole('button', { name: 'להגשה 0' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    unmount();
    scroll.mockClear();
    navigate('resumes');
    expect(scroll).not.toHaveBeenCalled();
  } finally {
    if (old)
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', old);
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});
