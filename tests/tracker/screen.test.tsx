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
        onReload={vi.fn()}
      />,
    );
    expect(document.querySelector('img')).toBeNull();
    const article = screen.getByRole('article');
    fireEvent.click(within(article).getByText('פרטים'));
    fireEvent.change(within(article).getByLabelText('מצב המשרה'), {
      target: { value: 'closed' },
    });
    expect(change).toHaveBeenCalledWith({
      key: 'availability:opening',
      before: null,
      after: { state: 'closed' },
    });
  });
  it('filters closed jobs and only offers a manual link', () => {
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
        onReload={vi.fn()}
      />,
    );
    expect(screen.queryByRole('article')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'סגורות 1' }));
    expect(
      screen.queryByRole('button', { name: 'העתקת בקשת הגשה', hidden: true }),
    ).toBeNull();
    expect(
      screen.getByRole('link', { name: 'צפייה במודעה שנסגרה' }),
    ).toBeVisible();
    expect(screen.queryByRole('textbox', { name: /בקשת הגשה/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'להגשה 0' }));
    expect(screen.queryByRole('article')).toBeNull();
  });
});
it('preserves explicitly unknown resume on a later progress change', () => {
  const change = vi.fn();
  render(
    <TrackerScreen
      fragment="applications"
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

it('shows the latest scan first, supports search and keeps older statuses accessible', () => {
  const example = board.openings[0]!;
  const latest = [
    {
      ...example,
      id: 'consist',
      company: 'Consist / אלעד מערכות',
      role: 'תמיכה טכנית',
    },
    {
      ...example,
      id: 'unframe',
      company: 'Unframe',
      role: 'Full Stack Software Engineer',
    },
    {
      ...example,
      id: 'walkme',
      company: 'WalkMe (SAP)',
      role: 'Digital Adoption Solutions Engineer',
    },
  ].map((job) => ({ ...job, addedAt: '2026-12-03T15:52:45Z' }));
  render(
    <TrackerScreen
      state={{
        ...initialBoardState,
        phase: 'ready',
        board: {
          ...board,
          openings: [
            example,
            { ...example, id: 'applied', company: 'Applied Inc.' },
            ...latest,
          ],
          statuses: { applied: { state: 'confirmed' } },
        },
      }}
      authenticate={vi.fn()}
      change={vi.fn()}
      onReload={vi.fn()}
    />,
  );
  expect(screen.getByRole('button', { name: 'להגשה 4' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const cards = screen.getAllByRole('article');
  expect(
    cards
      .slice(0, 3)
      .map((card) => within(card).getByRole('heading').textContent),
  ).toEqual(
    expect.arrayContaining([
      'תמיכה טכנית',
      'Full Stack Software Engineer',
      'Digital Adoption Solutions Engineer',
    ]),
  );
  expect(cards[3]).toHaveTextContent('Example');
  expect(
    cards.every((card) => !card.textContent?.includes('Applied Inc.')),
  ).toBe(true);
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.change(screen.getByRole('searchbox', { name: 'חיפוש משרה' }), {
    target: { value: 'walkme adoption' },
  });
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(
    screen.getByRole('heading', {
      name: 'Digital Adoption Solutions Engineer',
    }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'ניקוי חיפוש וסינון' }));
  fireEvent.click(screen.getByRole('button', { name: 'הוגשו 1' }));
  expect(
    within(screen.getByRole('article')).getByText('Applied Inc.'),
  ).toBeVisible();
});
it('opens a direct card link even when the job is outside the default view', () => {
  render(
    <TrackerScreen
      fragment="job-opening"
      state={{
        ...initialBoardState,
        phase: 'ready',
        board: {
          ...board,
          statuses: { 'availability:opening': { state: 'closed' } },
        },
      }}
      authenticate={vi.fn()}
      change={vi.fn()}
      onReload={vi.fn()}
    />,
  );
  expect(screen.getByRole('button', { name: 'הכול 1' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.getByText('Example', { exact: true })).toBeVisible();
});

it('shows only job discovery data and hides an absent report', () => {
  const jobsScanAt = '2026-12-04T19:45:00Z';
  const view = (data: typeof board) => (
    <TrackerScreen
      authenticate={vi.fn()}
      change={vi.fn()}
      onReload={vi.fn()}
      state={{ ...initialBoardState, phase: 'ready', board: data }}
    />
  );
  const legacy = {
    ...board,
    mailScanAt: jobsScanAt,
    mailSyncPending: 2,
    scannedAt: jobsScanAt,
  };
  const { rerender } = render(view({ ...legacy, jobsScanAt, jobsAdded: 0 }));
  expect(document.querySelector('.job-scan time')).toHaveAttribute(
    'datetime',
    jobsScanAt,
  );
  expect(screen.getByText(/לא נוספו משרות/)).toBeVisible();
  expect(screen.queryByText(/מייל|עדכונים שטרם/)).toBeNull();
  rerender(view({ ...board, jobsScanAt, jobsAdded: 3 }));
  expect(screen.getByText(/נוספו 3 משרות/)).toBeVisible();
  rerender(view(legacy));
  expect(document.querySelector('.job-scan')).toBeNull();
  expect(screen.getByRole('article')).toBeVisible();
});

it('keeps only the active section visible and supports application links', () => {
  const view = (fragment: string) => (
    <TrackerScreen
      fragment={fragment}
      authenticate={vi.fn()}
      change={vi.fn()}
      onReload={vi.fn()}
      state={{ ...initialBoardState, phase: 'ready', board }}
    />
  );
  const { rerender } = render(view('application-application'));
  expect(screen.getByRole('link', { name: 'מעקב הגשות' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.getByRole('row', { name: /Employer/ })).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
  rerender(view('resumes'));
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByRole('link', { name: 'resume.pdf' })).toHaveAttribute(
    'href',
    expect.stringContaining('file_id=fixture'),
  );
});

it('tracks the manual submission and the following employer receipt on one row', () => {
  const job = {
    ...board.openings[0]!,
    id: 'zota',
    company: 'Zota',
    role: 'Help Desk and System Administrator',
  };
  const change = vi.fn();
  const view = (statuses: typeof board.statuses, fragment = 'applications') => (
    <TrackerScreen
      fragment={fragment}
      state={{
        ...initialBoardState,
        phase: 'ready',
        board: { ...board, openings: [job], applications: [], statuses },
      }}
      authenticate={vi.fn()}
      change={change}
      onReload={vi.fn()}
    />
  );
  const { rerender } = render(view({}));
  expect(screen.queryByRole('row', { name: /Zota/ })).toBeNull();
  const metric = (label: string) =>
    screen.getByText(label, { exact: true }).closest('.metric');
  expect(metric('הגשות')).toHaveTextContent('0');
  rerender(view({}, 'openings'));
  const card = screen.getByRole('article');
  fireEvent.click(within(card).getByText('פרטים'));
  fireEvent.change(within(card).getByLabelText('סטטוס הגשה'), {
    target: { value: 'submitted' },
  });
  expect(change).toHaveBeenCalledWith({
    key: 'zota',
    before: null,
    after: { state: 'submitted' },
  });
  rerender(view({ zota: { state: 'submitted' } }));
  const submitted = screen.getByRole('row', { name: /Zota/ });
  expect(within(submitted).getByLabelText('סטטוס הגשה')).toHaveValue(
    'submitted',
  );
  expect(metric('הגשות')).toHaveTextContent('1');
  expect(metric('אישורי קבלה')).toHaveTextContent('0');
  rerender(view({ zota: { state: 'confirmed' } }));
  expect(screen.getAllByRole('row', { name: /Zota/ })).toHaveLength(1);
  expect(
    within(screen.getByRole('row', { name: /Zota/ })).getByLabelText(
      'סטטוס הגשה',
    ),
  ).toHaveValue('confirmed');
  expect(metric('הגשות')).toHaveTextContent('1');
  expect(metric('אישורי קבלה')).toHaveTextContent('1');
  fireEvent.change(screen.getByLabelText('סינון הגשות במעקב'), {
    target: { value: 'receipt' },
  });
  expect(screen.getByRole('row', { name: /Zota/ })).toBeVisible();
  fireEvent.change(screen.getByLabelText('סינון הגשות במעקב'), {
    target: { value: 'rejected' },
  });
  expect(screen.queryByRole('row', { name: /Zota/ })).toBeNull();
  expect(metric('אישורי קבלה')).toHaveTextContent('1');
});
