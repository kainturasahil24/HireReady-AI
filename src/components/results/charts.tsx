"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

/** Renders children only after mount so responsive charts size correctly. */
function ChartFrame({
  height = 260,
  children,
  label,
}: {
  height?: number;
  children: React.ReactElement;
  label: string;
}) {
  const mounted = useIsClient();

  return (
    <div style={{ height }} className="w-full" role="img" aria-label={label}>
      {mounted ? (
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      ) : (
        <div className="h-full w-full animate-pulse rounded-lg bg-muted" aria-hidden />
      )}
    </div>
  );
}

const subscribeToNothing = () => () => {};

/** True only after hydration, so charts measure their container correctly. */
function useIsClient(): boolean {
  return React.useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

const tooltipStyle = {
  borderRadius: 12,
  border: "1px solid #dde5f0",
  boxShadow: "0 12px 32px -12px rgb(11 20 40 / 0.25)",
  fontSize: 12,
};

function scoreColor(score: number): string {
  if (score >= 80) return "#059669";
  if (score >= 60) return "#2563eb";
  if (score >= 40) return "#d97706";
  return "#dc2626";
}

export function SectionScoreChart({
  data,
}: {
  data: { section: string; score: number }[];
}) {
  return (
    <ChartFrame height={280} label="Bar chart of resume section scores">
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e8edf5" horizontal={false} />
        <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 12, fill: "#5a6b84" }} axisLine={false} tickLine={false} />
        <YAxis
          type="category"
          dataKey="section"
          width={112}
          tick={{ fontSize: 12, fill: "#0b1428" }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgb(37 99 235 / 0.06)" }} />
        <Bar dataKey="score" name="Score" radius={[0, 6, 6, 0]} barSize={18}>
          {data.map((entry) => (
            <Cell key={entry.section} fill={scoreColor(entry.score)} />
          ))}
        </Bar>
      </BarChart>
    </ChartFrame>
  );
}

/** Stacked bars: matched vs missing skills for required and preferred skills. */
export function SkillGapChart({
  requiredMatched,
  requiredMissing,
  preferredMatched,
  preferredMissing,
}: {
  requiredMatched: number;
  requiredMissing: number;
  preferredMatched: number;
  preferredMissing: number;
}) {
  const data = [
    {
      label: "Required",
      matched: requiredMatched,
      missing: requiredMissing,
    },
    {
      label: "Preferred",
      matched: preferredMatched,
      missing: preferredMissing,
    },
  ];
  return (
    <ChartFrame height={200} label="Stacked bar chart of matched and missing skills for the job">
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 8, right: 16, bottom: 4, left: 8 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="#e8edf5" horizontal={false} />
        <XAxis
          type="number"
          allowDecimals={false}
          tick={{ fontSize: 12, fill: "#5a6b84" }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={80}
          tick={{ fontSize: 12, fill: "#0b1428" }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgb(37 99 235 / 0.06)" }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar
          dataKey="matched"
          name="Matched"
          stackId="skills"
          fill="#059669"
          barSize={22}
        />
        <Bar
          dataKey="missing"
          name="Missing"
          stackId="skills"
          fill="#dc2626"
          barSize={22}
        />
      </BarChart>
    </ChartFrame>
  );
}

export function ScoreTrendChart({
  data,
}: {
  data: { label: string; score: number }[];
}) {
  return (
    <ChartFrame height={250} label="Line chart of recent scores">
      <LineChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: -16 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e8edf5" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#5a6b84" }} axisLine={false} tickLine={false} />
        <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#5a6b84" }} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltipStyle} />
        <Line
          type="monotone"
          dataKey="score"
          name="Score"
          stroke="#1d4ed8"
          strokeWidth={2.5}
          dot={{ r: 4, fill: "#7c3aed", strokeWidth: 0 }}
          activeDot={{ r: 6 }}
        />
      </LineChart>
    </ChartFrame>
  );
}
