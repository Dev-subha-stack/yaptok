import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DbNotConnected } from "@/components/auth/AuthCard";
import { SearchView } from "@/components/discover/SearchView";
import { getCurrentUser } from "@/lib/auth";
import { searchState } from "@/lib/discover/server";
import { flagOn } from "@/lib/flags";

export const metadata = { title: "Discover | YapTok" };

async function SearchGate({ searchParams }: { searchParams: PageProps<"/search">["searchParams"] }) {
  const [state, user] = await Promise.all([searchState((await searchParams).q), getCurrentUser()]);
  if (state.kind === "no-db") {
    return (
      <div className="mx-auto max-w-[480px] px-4 py-10">
        <DbNotConnected />
      </div>
    );
  }
  if (state.kind === "off") notFound();
  const followsOn = await flagOn("follows", user?.id ?? null);
  return (
    <SearchView
      q={state.q}
      results={state.results}
      discover={state.discover}
      mediaBase={state.mediaBase}
      tagsOn={state.tagsOn}
      signedIn={state.signedIn}
      followsOn={followsOn}
    />
  );
}

/** Search, and what is popular before you type. */
export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <Suspense fallback={<div className="mx-auto mt-6 h-12 max-w-[928px] rounded-full bg-skeleton" aria-hidden />}>
      <SearchGate searchParams={searchParams} />
    </Suspense>
  );
}
