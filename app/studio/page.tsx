import { redirect } from "next/navigation";
import { Suspense } from "react";
import { StudioView } from "@/components/studio/StudioView";
import { studioState } from "@/lib/studio/server";

export const metadata = {
  title: "Creator Studio | YapTok",
  description: "Analytics, audience growth, engagement trends, and clip performance for your YapTok channel.",
};

function StudioSkeleton() {
  return (
    <div className="mx-auto max-w-[1220px] space-y-5 px-4 py-6 sm:px-6" aria-hidden>
      <div className="flex items-center justify-between border-b border-divider pb-5">
        <div className="flex items-center gap-3.5">
          <div className="h-12 w-12 rounded-full bg-skeleton" />
          <div className="space-y-2">
            <div className="h-6 w-44 rounded bg-skeleton" />
            <div className="h-3.5 w-60 rounded bg-skeleton" />
          </div>
        </div>
        <div className="h-9 w-56 rounded-full bg-skeleton" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card h-28 bg-skeleton/60" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card h-64 bg-skeleton/60" />
        <div className="card h-64 bg-skeleton/60" />
      </div>
      <div className="card h-72 bg-skeleton/60" />
    </div>
  );
}

async function StudioContent({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const params = await searchParams;
  const state = await studioState(params.days);
  if (state.kind === "signed-out") {
    redirect("/login?next=/studio");
  }
  if (state.kind === "needs-onboarding") {
    redirect("/welcome?next=/studio");
  }
  return <StudioView analytics={state.analytics} mediaBase={state.mediaBase} />;
}

export default function StudioPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  return (
    <Suspense fallback={<StudioSkeleton />}>
      <StudioContent searchParams={searchParams} />
    </Suspense>
  );
}
