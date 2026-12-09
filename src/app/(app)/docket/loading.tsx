import { Bar, Placeholder } from "@/components/Skeleton";

/**
 * What Today looks like the instant the tab is clicked: the headline's line,
 * the panel beside the bars, and the latest rows — shapes only, because every
 * word on this page depends on the register.
 */
export default function Loading() {
  return (
    <div className="flex flex-col gap-10">
      <Placeholder label="today" className="flex flex-col gap-6">
        <Bar className="h-11 w-2/3" />
        <Bar className="h-64 w-full" />
      </Placeholder>
      <Placeholder label="the latest entries" className="flex flex-col gap-2.5">
        <Bar className="h-20 w-full" />
        <Bar className="h-20 w-full" />
        <Bar className="h-20 w-full" />
      </Placeholder>
    </div>
  );
}
