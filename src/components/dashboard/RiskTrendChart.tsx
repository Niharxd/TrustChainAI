import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

type TrendPoint = { month: string; score: number }

export default function RiskTrendChart({ data }: { data: TrendPoint[] }) {
  return <div className="chart-area"><ResponsiveContainer width="100%" height="100%">
    <AreaChart data={data} margin={{ top: 14, right: 8, bottom: 0, left: -18 }}>
      <defs><linearGradient id="riskFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--gold)" stopOpacity={0.24} /><stop offset="100%" stopColor="var(--gold)" stopOpacity={0} /></linearGradient></defs>
      <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
      <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} dy={10} />
      <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
      <Tooltip contentStyle={{ background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text-primary)' }} />
      <Area type="monotone" dataKey="score" stroke="var(--gold)" strokeWidth={2.2} fill="url(#riskFill)" activeDot={{ r: 4, fill: 'var(--gold)' }} />
    </AreaChart>
  </ResponsiveContainer></div>
}
