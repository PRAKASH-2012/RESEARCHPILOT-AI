export function cn(...classes) {
  return classes.filter(Boolean).join(" ");
}

export function parseDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  let text = String(value);
  // Backend emits UTC "Z" timestamps; be defensive about naive strings.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text)) {
    text += "Z";
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value, options = {}) {
  const date = parseDate(value);
  if (!date) return "—";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...options,
  });
}

export function formatDateTime(value) {
  const date = parseDate(value);
  if (!date) return "—";
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeAgo(value) {
  const date = parseDate(value);
  if (!date) return "—";
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value);
}

export function formatNumber(value) {
  return new Intl.NumberFormat(undefined, { notation: value >= 10000 ? "compact" : "standard" }).format(
    Number(value || 0),
  );
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function statusMeta(status) {
  const map = {
    completed: { label: "Completed", tone: "emerald" },
    running: { label: "Running", tone: "gold" },
    queued: { label: "Queued", tone: "slate" },
    planning: { label: "Planning", tone: "gold" },
    discovering: { label: "Discovering", tone: "gold" },
    analyzing: { label: "Analyzing", tone: "gold" },
    comparing: { label: "Comparing", tone: "gold" },
    gapping: { label: "Gap analysis", tone: "gold" },
    reporting: { label: "Reporting", tone: "gold" },
    failed: { label: "Failed", tone: "red" },
    skipped: { label: "Skipped", tone: "slate" },
    active: { label: "Active", tone: "emerald" },
    suggested: { label: "Suggested", tone: "gold" },
  };
  return map[status] || { label: status ? String(status) : "Unknown", tone: "slate" };
}

export function toLocalInputValue(value) {
  const date = parseDate(value) || new Date();
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

export function countdown(value) {
  const date = parseDate(value);
  if (!date) return "—";
  const diff = date.getTime() - Date.now();
  if (diff < 0) {
    const days = Math.abs(Math.floor(diff / 86400000));
    return days > 0 ? `${days}d overdue` : "Overdue";
  }
  const days = Math.floor(diff / 86400000);
  if (days >= 1) return `${days}d left`;
  const hours = Math.floor(diff / 3600000);
  if (hours >= 1) return `${hours}h left`;
  const minutes = Math.max(1, Math.floor(diff / 60000));
  return `${minutes}m left`;
}

export function initials(name) {
  return (name || "R")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export function truncate(text, length = 160) {
  if (!text) return "";
  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
}
