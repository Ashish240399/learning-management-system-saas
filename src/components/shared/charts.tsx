"use client";

import * as React from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const CHART_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

const tooltipStyle = {
  contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, color: "var(--popover-foreground)" },
  labelStyle: { color: "var(--muted-foreground)" },
  cursor: { fill: "var(--muted)", opacity: 0.5 },
};
const axis = { stroke: "var(--muted-foreground)", fontSize: 11, tickLine: false, axisLine: false } as const;

export function SimpleBarChart({ data, x, y, height = 240, suffix = "", layout = "horizontal", color = CHART_COLORS[0] }: {
  data: object[]; x: string; y: string; height?: number; suffix?: string; layout?: "horizontal" | "vertical"; color?: string;
}) {
  const vertical = layout === "vertical";
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout={layout} margin={{ left: vertical ? 8 : -16, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={vertical} horizontal={!vertical} />
          {vertical ? (
            <>
              <XAxis type="number" {...axis} unit={suffix} />
              <YAxis type="category" dataKey={x} {...axis} width={110} />
            </>
          ) : (
            <>
              <XAxis dataKey={x} {...axis} interval={0} tick={{ fontSize: 10 }} />
              <YAxis {...axis} unit={suffix} />
            </>
          )}
          <Tooltip {...tooltipStyle} formatter={(v) => `${v}${suffix}`} />
          <Bar animationDuration={600} dataKey={y} fill={color} radius={vertical ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SimpleAreaChart({ data, x, y, height = 240, suffix = "", domain }: {
  data: object[]; x: string; y: string; height?: number; suffix?: string; domain?: [number, number];
}) {
  const id = React.useId().replace(/:/g, "");
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ left: -16, right: 8, top: 8, bottom: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey={x} {...axis} />
          <YAxis {...axis} unit={suffix} domain={domain} />
          <Tooltip {...tooltipStyle} formatter={(v) => `${v}${suffix}`} />
          <Area animationDuration={600} type="monotone" dataKey={y} stroke="var(--chart-1)" strokeWidth={2} fill={`url(#${id})`} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DonutChart({ data, name, value, height = 220 }: { data: object[]; name: string; value: string; height?: number }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Tooltip {...tooltipStyle} />
          <Pie animationDuration={600} data={data} dataKey={value} nameKey={name} innerRadius="58%" outerRadius="85%" paddingAngle={3} stroke="none">
            {data.map((_, i) => (
              <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Legend({ items }: { items: { label: string; value?: React.ReactNode }[] }) {
  return (
    <ul className="grid gap-1.5 text-sm">
      {items.map((it, i) => (
        <li key={it.label} className="flex items-center gap-2">
          <span className="size-2.5 rounded-full" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
          <span className="text-muted-foreground flex-1 capitalize">{it.label}</span>
          {it.value !== undefined && <span className="font-medium">{it.value}</span>}
        </li>
      ))}
    </ul>
  );
}
