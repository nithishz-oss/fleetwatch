import { useState } from 'react';
import { format } from 'date-fns';
import { checkCustomRange } from './historyRange';

const DAY = 86_400_000;

const dateText = (date) => format(date, 'yyyy-MM-dd');
const timeText = (date) => format(date, 'HH:mm');
const combine = (day, time) => new Date(`${day}T${time || '00:00'}`);

/** "Choose dates and times" — only the last 30 days can be picked. */
export function CustomRangePicker({ initialFrom, initialTo, onApply, onCancel }) {
  const now = Date.now();
  const [fromDay, setFromDay] = useState(dateText(initialFrom));
  const [fromTime, setFromTime] = useState(timeText(initialFrom));
  const [toDay, setToDay] = useState(dateText(initialTo));
  const [toTime, setToTime] = useState(timeText(initialTo));
  const [error, setError] = useState(null);
  const minDay = dateText(new Date(now - 30 * DAY));
  const maxDay = dateText(new Date(now));

  function apply() {
    const from = combine(fromDay, fromTime);
    const to = combine(toDay, toTime);
    const problem = checkCustomRange(from, to, Date.now());
    setError(problem);
    if (!problem) onApply(from, to);
  }

  const inputClass = 'input h-10';
  return (
    <div
      role="dialog"
      aria-label="Choose a custom date range"
      className="card flex w-full flex-col gap-3.5 p-4 shadow-lg sm:max-w-[620px]"
    >
      <strong className="text-sm">Choose dates and times</strong>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="label">
          From date
          <input
            type="date"
            className={inputClass}
            value={fromDay}
            min={minDay}
            max={maxDay}
            onChange={(e) => setFromDay(e.target.value)}
          />
        </label>
        <label className="label">
          From time
          <input type="time" className={inputClass} value={fromTime} onChange={(e) => setFromTime(e.target.value)} />
        </label>
        <label className="label">
          To date
          <input
            type="date"
            className={inputClass}
            value={toDay}
            min={minDay}
            max={maxDay}
            onChange={(e) => setToDay(e.target.value)}
          />
        </label>
        <label className="label">
          To time
          <input type="time" className={inputClass} value={toTime} onChange={(e) => setToTime(e.target.value)} />
        </label>
      </div>
      <span className="text-xs text-ink-3">
        History is kept for 30 days, so you can pick any time from {format(new Date(now - 30 * DAY), 'd MMM')} to now.
        Up to 30 days at once.
      </span>
      {error && (
        <span role="alert" className="field-error">
          {error}
        </span>
      )}
      <div className="flex justify-end gap-2.5">
        <button type="button" className="btn-secondary h-9" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn-primary h-9" onClick={apply}>
          Show this range
        </button>
      </div>
    </div>
  );
}
