import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const GOLD = "#e3bf68";
const GOLD_DIM = "#b98a28";
const PIE_COLORS = ["#e3bf68", "#b98a28", "#8a6d1f", "#d1d5db", "#6b7280", "#4b5563", "#f7e8bd"];

const TOOLTIP_STYLE = {
  backgroundColor: "#111216",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: "10px",
  fontSize: "12px",
  color: "#fff",
  boxShadow: "0 16px 40px rgba(0,0,0,0.5)",
};

function ChartTooltip({ active, payload, label, suffix = "" }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-white/10 bg-ink-850/95 px-3 py-2 shadow-lift backdrop-blur">
      <p className="text-[10px] uppercase tracking-wider text-white/35">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-gold-200">
        {payload[0].value}
        {suffix}
      </p>
    </div>
  );
}

function EmptyChart({ height = 220, label = "No data yet" }) {
  return (
    <div className="flex items-center justify-center rounded-xl border border-dashed border-white/10" style={{ height }}>
      <p className="text-xs text-white/30">{label}</p>
    </div>
  );
}

export function DiscoveriesAreaChart({ data = [], height = 230 }) {
  const rows = (data || []).map((item) => ({ ...item, label: item.label || item.month }));
  if (!rows.some((item) => item.count > 0)) return <EmptyChart height={height} label="No discovery activity yet" />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={rows} margin={{ top: 10, right: 6, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id="goldArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={GOLD} stopOpacity={0.32} />
            <stop offset="100%" stopColor={GOLD} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="rgba(255,255,255,0.055)" vertical={false} />
        <XAxis dataKey="label" tick={{ fill: "rgba(255,255,255,0.35)", fontSize: 10 }} axisLine={false} tickLine={false} dy={6} />
        <YAxis tick={{ fill: "rgba(255,255,255,0.3)", fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip content={<ChartTooltip suffix=" papers" />} cursor={{ stroke: "rgba(227,191,104,0.25)" }} />
        <Area
          type="monotone"
          dataKey="count"
          stroke={GOLD}
          strokeWidth={2}
          fill="url(#goldArea)"
          dot={{ r: 2.5, fill: "#0b0c0e", stroke: GOLD, strokeWidth: 1.5 }}
          activeDot={{ r: 4, fill: GOLD, stroke: "#0b0c0e" }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function PapersByYearChart({ data = [], height = 230 }) {
  const rows = (data || []).filter((item) => item.year);
  if (!rows.length) return <EmptyChart height={height} label="No publication years available" />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 10, right: 6, left: -20, bottom: 0 }}>
        <CartesianGrid stroke="rgba(255,255,255,0.055)" vertical={false} />
        <XAxis dataKey="year" tick={{ fill: "rgba(255,255,255,0.35)", fontSize: 10 }} axisLine={false} tickLine={false} dy={6} />
        <YAxis tick={{ fill: "rgba(255,255,255,0.3)", fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip content={<ChartTooltip suffix=" papers" />} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
        <Bar dataKey="count" fill={GOLD_DIM} radius={[4, 4, 0, 0]} maxBarSize={34}>
          {rows.map((entry, index) => (
            <Cell key={entry.year} fill={index === rows.length - 1 ? GOLD : GOLD_DIM} fillOpacity={index === rows.length - 1 ? 1 : 0.65} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function SourceDonutChart({ data = [], height = 220 }) {
  const rows = (data || []).filter((item) => item.count > 0);
  const total = rows.reduce((sum, item) => sum + item.count, 0);
  if (!rows.length) return <EmptyChart height={height} label="No sources yet" />;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={rows}
              dataKey="count"
              nameKey="source"
              innerRadius="58%"
              outerRadius="82%"
              paddingAngle={2}
              stroke="none"
            >
              {rows.map((entry, index) => (
                <Cell key={entry.source} fill={PIE_COLORS[index % PIE_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip suffix=" papers" />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-2xl font-semibold text-white">{total}</span>
          <span className="text-[9px] uppercase tracking-[0.18em] text-white/30">papers</span>
        </div>
      </div>
      <div className="flex w-full flex-wrap justify-center gap-x-4 gap-y-1.5">
        {rows.map((entry, index) => (
          <span key={entry.source} className="inline-flex items-center gap-1.5 text-[10.5px] text-white/45">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: PIE_COLORS[index % PIE_COLORS.length] }} />
            {entry.source} <span className="text-white/25">{entry.count}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export default DiscoveriesAreaChart;
