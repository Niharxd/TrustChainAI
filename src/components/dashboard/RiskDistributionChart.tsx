import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

type DistributionPoint = { name: string; value: number; color: string }

export default function RiskDistributionChart({ data }: { data: DistributionPoint[] }) {
  return <ResponsiveContainer width="100%" height="100%">
    <PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius={66} outerRadius={88} paddingAngle={4} stroke="none">
      {data.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
    </Pie><Tooltip contentStyle={{ background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text-primary)' }} /></PieChart>
  </ResponsiveContainer>
}
