import type { Meta, StoryObj } from "@storybook/react";

import { Chart, type ChartProps } from "./Chart";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
const series = [
  { key: "a", label: "Direct", values: [12, 18, 9, 22, 30, 26] },
  { key: "b", label: "Partners", values: [6, 7, 11, 9, 14, 12] },
  { key: "c", label: "Website", values: [3, 5, 4, 8, 6, 10] },
];
const base: ChartProps = {
  type: "bar",
  title: "Orders",
  categories: months,
  series,
  stacked: true,
  formatValue: (v) => v.toLocaleString(),
};

const meta: Meta<typeof Chart> = { title: "Patterns/Chart", component: Chart, args: base };
export default meta;
type Story = StoryObj<typeof Chart>;

export const StackedBars: Story = {};
export const GroupedBars: Story = { args: { stacked: false } };
export const OneSeries: Story = { args: { series: series.slice(0, 1) } };
export const Lines: Story = { args: { type: "line" } };
export const Ring: Story = { args: { type: "pie" } };
/** Twelve series: the seven largest keep their colour, the rest fold into "Other". */
export const ManySeries: Story = {
  args: {
    series: Array.from({ length: 12 }, (_, i) => ({
      key: String(i),
      label: `Team ${i + 1}`,
      values: months.map((_, m) => ((i * 7 + m * 3) % 11) + 1),
    })),
  },
};
export const AsTable: Story = { args: { asTable: true } };
