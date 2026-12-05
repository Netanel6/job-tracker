import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  estimateSalary,
  SalaryBasis,
  SalaryExpectation,
} from '@/feature/tracker/presentation/SalaryExpectation';

describe('salary benchmarks', () => {
  it.each([
    ['Senior Android Engineer', [29000, 35000]],
    ['Forward Deployed Specialist · ED.579', [18000, 24000]],
    ['Junior Integration & Automation Developer', [12000, 16000]],
    ['Help Desk and System Administrator', [12000, 16000]],
    ['בודק תוכנה Mobile', [13000, 17000]],
    ['AI Solutions & Automation Engineer', [18000, 24000]],
    ['מתאם מחשוב מוסדות חינוך ותמיכה טכנית', [10000, 14000]],
    ['תומך אפליקטיבי', [13000, 17000]],
  ])('selects a reviewed peer range for %s', (role, range) => {
    expect(estimateSalary(role)?.range).toEqual(range);
  });

  it('shows an estimate, date and references without implying an employer offer', () => {
    render(
      <>
        <SalaryExpectation role="Senior Android Engineer" />
        <SalaryBasis role="Senior Android Engineer" />
      </>,
    );
    expect(screen.getByText('29,000–35,000 ₪')).toBeVisible();
    expect(
      screen.getByText('ברוטו לחודש · הערכה, לא שכר שפורסם'),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'נישה' })).toHaveAttribute(
      'href',
      'https://www.nisha.co.il/salary-tables/',
    );
    expect(document.querySelector('time')).toHaveAttribute(
      'datetime',
      '2026-12-05',
    );
  });

  it('does not fabricate a range for an ambiguous title', () => {
    render(<SalaryExpectation role="Generalist" />);
    expect(screen.getByText(/אין הערכה אמינה/)).toBeVisible();
    expect(document.querySelector('.salary-value')).toBeNull();
  });
});
