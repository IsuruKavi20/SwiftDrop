import { useEffect, useRef, useState } from 'react';
import { CheckIcon, FilterIcon } from '../common/Icons';

export interface StatusFilterOptionItem<T extends string> {
  key: T;
  label: string;
}

interface StatusFilterDropdownProps<T extends string> {
  value: T;
  options: readonly StatusFilterOptionItem<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
}

export function StatusFilterDropdown<T extends string>({
  value,
  options,
  onChange,
  ariaLabel = 'Filter deliveries by status',
}: StatusFilterDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isFiltered = value !== 'ALL';
  const activeOption = options.find((opt) => opt.key === value) ?? options[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="filter-dropdown-wrap">
      <button
        type="button"
        className={`filter-icon-btn ${open ? 'open' : ''} ${isFiltered ? 'filtered' : ''}`}
        aria-label={`${ariaLabel}${activeOption ? ` (${activeOption.label})` : ''}`}
        aria-expanded={open}
        aria-haspopup="menu"
        title={isFiltered ? `Filtered: ${activeOption?.label}` : 'Filter by status'}
        onClick={() => setOpen((prev) => !prev)}
      >
        <FilterIcon size={16} />
      </button>

      {open && (
        <div className="filter-popover" role="menu" aria-label={ariaLabel}>
          <div className="filter-popover-header">Filter by status</div>
          <div className="filter-popover-list">
            {options.map((option) => {
              const selected = option.key === value;
              return (
                <button
                  key={option.key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={`filter-popover-item ${selected ? 'selected' : ''}`}
                  onClick={() => {
                    onChange(option.key);
                    setOpen(false);
                  }}
                >
                  <span className="filter-option-label">{option.label}</span>
                  {selected && <CheckIcon size={14} color="var(--text-primary)" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
