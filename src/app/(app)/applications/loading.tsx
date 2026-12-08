import { Bar, Placeholder } from "@/components/Skeleton";
import { SectionHeader } from "@/components/SectionHeader";

export default function Loading() {
  return (
    <>
      <SectionHeader section="applications" />
      <div className="mt-6 flex flex-col gap-5">
        <Placeholder label="the filters" className="flex flex-wrap gap-3">
          <Bar className="h-11 min-w-80 flex-1" />
          <Bar className="h-11 w-72" />
        </Placeholder>
        <Placeholder label="the register" className="flex flex-col gap-2.5">
          <Bar className="h-20 w-full" />
          <Bar className="h-20 w-full" />
          <Bar className="h-20 w-full" />
        </Placeholder>
      </div>
    </>
  );
}
