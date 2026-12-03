import { render, screen, within, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { TrackerScreen } from '@/feature/tracker/presentation/TrackerScreen';
import { initialBoardState } from '@/feature/tracker/presentation/BoardModel';
import { board } from './fixtures';
describe('structured board', () => {
  it('renders text safely and closes a vacancy without changing submission data', () => {
    const change = vi.fn();
    render(
      <TrackerScreen
        state={{
          ...initialBoardState,
          phase: 'ready',
          board: {
            ...board,
            openings: [
              {
                ...board.openings[0]!,
                company: '<img src=x onerror=alert(1)>',
              },
            ],
          },
        }}
        authenticate={vi.fn()}
        change={change}
        onCopy={vi.fn()}
        onReload={vi.fn()}
      />,
    );
    expect(document.querySelector('img')).toBeNull();
    const article = screen.getByRole('article');
    fireEvent.change(within(article).getByLabelText('מצב המשרה'), {
      target: { value: 'closed' },
    });
    expect(change).toHaveBeenCalledWith({
      key: 'availability:opening',
      before: null,
      after: { state: 'closed' },
    });
  });
  it('filters closed jobs and blocks copying application requests', () => {
    render(
      <TrackerScreen
        state={{
          ...initialBoardState,
          phase: 'ready',
          board: {
            ...board,
            statuses: {
              'availability:opening': { state: 'closed' },
              opening: { state: 'confirmed', resume: 'resume.pdf' },
            },
          },
        }}
        authenticate={vi.fn()}
        change={vi.fn()}
        onCopy={vi.fn()}
        onReload={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'העתקת בקשת הגשה', hidden: true }),
    ).toBeDisabled();
    fireEvent.change(screen.getByLabelText('סינון מצב משרה'), {
      target: { value: 'open' },
    });
    expect(screen.queryByRole('article')).toBeNull();
  });
});
it('preserves explicitly unknown resume on a later progress change', () => {
  const change = vi.fn();
  render(
    <TrackerScreen
      state={{
        ...initialBoardState,
        phase: 'ready',
        board: {
          ...board,
          applications: [{ ...board.applications[0]!, resume: 'known.pdf' }],
          statuses: { 'history:application': { state: 'receipt', resume: '' } },
        },
      }}
      authenticate={vi.fn()}
      change={change}
      onCopy={vi.fn()}
      onReload={vi.fn()}
    />,
  );
  const row = screen.getByRole('row', { name: /Employer/ });
  fireEvent.change(within(row).getByLabelText('סטטוס הגשה'), {
    target: { value: 'interview' },
  });
  expect(change).toHaveBeenCalledWith({
    key: 'history:application',
    before: { state: 'receipt', resume: '' },
    after: { state: 'interview', resume: '' },
  });
});
