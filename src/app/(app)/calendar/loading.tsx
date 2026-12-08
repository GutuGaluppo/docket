import { Bar, MonthSkeleton, Placeholder } from "@/components/Skeleton";
import { SectionHeader } from "@/components/SectionHeader";

export default function Loading() {
  return (
    <>
      <SectionHeader section="calendar" />
      <div className="mt-6 flex flex-col gap-6">
        <Placeholder label="the calendar actions" className="flex gap-2.5">
          <Bar className="h-11 w-52" />
          <Bar className="h-11 w-44" />
        </Placeholder>
        <Placeholder label="the month" className="flex items-center gap-3">
          <Bar className="h-11 w-24" />
          <Bar className="h-6 w-44" />
          <Bar className="h-11 w-24" />
        </Placeholder>
        <MonthSkeleton />
      </div>
    </>
  );
}
