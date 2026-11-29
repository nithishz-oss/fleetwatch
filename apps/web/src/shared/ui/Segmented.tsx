/** Grey pill group with one selected option (time ranges, ANY/ALL, chart tabs). */
export function Segmented<T extends string>(props: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  role?: 'group' | 'tablist';
}) {
  const isTabs = props.role === 'tablist';
  return (
    <div role={props.role ?? 'group'} aria-label={props.label} className="inline-flex flex-wrap gap-1 rounded-lg bg-[#EEF1F5] p-1">
      {props.options.map((option) => {
        const selected = option.value === props.value;
        return (
          <button
            key={option.value}
            type="button"
            role={isTabs ? 'tab' : undefined}
            aria-selected={isTabs ? selected : undefined}
            aria-pressed={isTabs ? undefined : selected}
            onClick={() => props.onChange(option.value)}
            className={`min-h-[34px] rounded-md px-3 text-[13px] font-semibold ${selected ? 'bg-white text-ink shadow-sm' : 'text-ink-2 hover:text-ink'}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
