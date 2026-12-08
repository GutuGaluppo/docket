import { Bar, FiguresSkeleton, Placeholder } from "@/components/Skeleton";
import { SectionHeader } from "@/components/SectionHeader";

export default function Loading() {
  return (
    <>
      <SectionHeader
        section="archive"
        aside={
          <div>
            <FiguresSkeleton count={1} label="the counters" />
          </div>
        }
      />
      <Placeholder label="the archive" className="mt-6 flex flex-col gap-3">
        <Bar className="h-11 w-full max-w-[420px]" />
        <Bar className="h-28 w-full" />
        <Bar className="h-28 w-full" />
        <Bar className="h-28 w-full" />
      </Placeholder>
    </>
  );
}
