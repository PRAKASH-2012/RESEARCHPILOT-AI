import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";

export default function SearchBar({
  defaultValue = "",
  placeholder = "Search…",
  onSearch,
  onChange,
  className = "",
  autoFocus = false,
  compact = false,
}) {
  const [value, setValue] = useState(defaultValue);

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  const handleChange = (next) => {
    setValue(next);
    onChange?.(next);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSearch?.(value.trim());
      }}
      className={`group relative flex items-center ${className}`}
      role="search"
    >
      <Search
        size={compact ? 15 : 17}
        className="pointer-events-none absolute left-3.5 text-white/30 transition group-focus-within:text-gold-400"
      />
      <input
        value={value}
        onChange={(event) => handleChange(event.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-label={placeholder}
        className={`w-full rounded-xl border border-white/10 bg-ink-900/70 pl-10 pr-9 text-sm text-white placeholder-white/25 outline-none transition focus:border-gold-500/50 focus:bg-ink-900 focus:ring-2 focus:ring-gold-500/10 ${
          compact ? "py-2" : "py-2.5"
        }`}
      />
      {value ? (
        <button
          type="button"
          onClick={() => handleChange("")}
          className="absolute right-2.5 rounded p-1 text-white/30 transition hover:text-white"
          aria-label="Clear search"
        >
          <X size={14} />
        </button>
      ) : null}
    </form>
  );
}
