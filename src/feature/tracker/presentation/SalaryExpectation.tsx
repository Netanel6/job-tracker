import salary from './salary-bands.json';

const bands = salary.bands.map((band) => ({
  ...band,
  pattern: new RegExp(band.match, 'iu'),
}));
const format = new Intl.NumberFormat('en-IL');
const review = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'UTC',
  dateStyle: 'short',
}).format(new Date(salary.asOf));

export function estimateSalary(role: string) {
  return bands.find((band) => band.pattern.test(role));
}

export function SalaryExpectation({
  role,
  compact = false,
}: {
  role: string;
  compact?: boolean;
}) {
  const band = estimateSalary(role);
  return (
    <div className="salary-expectation">
      {!compact && <span className="salary-eyebrow">ציפיות שכר מומלצות</span>}
      {band ? (
        <>
          <strong className="salary-value">
            <bdi dir="ltr">
              {band.range.map((n) => format.format(n)).join('–')} ₪
            </bdi>
          </strong>
          <span className="salary-qualifier">
            {compact
              ? 'הערכת ברוטו לחודש'
              : 'ברוטו לחודש · הערכה, לא שכר שפורסם'}
          </span>
        </>
      ) : (
        <span className="salary-qualifier">
          {compact ? 'אין הערכת שכר' : 'אין הערכה אמינה לתפקיד הזה עדיין'}
        </span>
      )}
    </div>
  );
}

export function SalaryBasis({ role }: { role: string }) {
  const band = estimateSalary(role);
  if (!band) return null;
  return (
    <div className="salary-basis">
      <p>
        <strong>איך הוערך השכר:</strong> {band.basis} שכר בסיס למשרה מלאה, ללא
        בונוסים או מניות.
      </p>
      <p>
        נבדק ב־<time dateTime={salary.asOf}>{review}</time> ·{' '}
        {band.sources.map((key, index) => {
          const source = salary.sources[key as keyof typeof salary.sources];
          return (
            <span key={key}>
              {index > 0 && ', '}
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                {source.name}
              </a>
            </span>
          );
        })}
      </p>
    </div>
  );
}
