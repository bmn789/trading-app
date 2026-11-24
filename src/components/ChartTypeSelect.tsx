export type ChartType = 'line' | 'candle';

const OPTIONS: { value: ChartType; label: string }[] = [
  { value: 'line', label: 'Line' },
  { value: 'candle', label: 'Candles' },
];

export default function ChartTypeSelect({ value, onChange }: { value: ChartType; onChange: (t: ChartType) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as ChartType)} aria-label="Chart type">
      {OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
