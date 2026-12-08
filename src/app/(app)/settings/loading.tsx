import { Bar, Placeholder } from "@/components/Skeleton";
import { SectionHeader } from "@/components/SectionHeader";

export default function Loading() {
  return (
    <>
      <SectionHeader section="settings" />
      <div className="mt-6">
        {Array.from({ length: 3 }, (_, index) => (
          <Placeholder key={index} label="the account" className="set-sec">
            <Bar className="h-4 w-24" />
            <div className="flex flex-col gap-3">
              <Bar className="h-3 w-full max-w-[52ch]" />
              <Bar className="h-11 w-64" />
            </div>
          </Placeholder>
        ))}
      </div>
    </>
  );
}
