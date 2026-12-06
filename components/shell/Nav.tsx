"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { signOut as firebaseSignOut } from "firebase/auth";
import { Avatar } from "@/components/Avatar";
import {
  BellIcon,
  ChartIcon,
  CompassIcon,
  DarkThemeIcon,
  HomeIcon,
  LogoMark,
  MessageIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  SignOutIcon,
  SquarePlusIcon,
  UserIcon,
  UsersIcon,
} from "@/components/icons";
import { useSession } from "@/lib/store/session";
import { useUi } from "@/lib/store/ui";
import { unreadBadge } from "@/lib/social/inbox";
import { auth } from "@/src/lib/firebase.ts";
import { setMemoryToken } from "@/src/lib/client-token.ts";

type Item = { href: string; label: string; icon: ReactNode; active: boolean; key: string; badge?: string | null };

function useUnreadCounts(inboxOn: boolean, messagesOn: boolean): { inboxUnread: number; dmUnread: number } {
  const inboxUnread = useUi((s) => s.unread);
  const dmUnread = useUi((s) => s.dmUnread);
  return {
    inboxUnread: inboxOn ? inboxUnread : 0,
    dmUnread: messagesOn ? dmUnread : 0,
  };
}

function useNavItems(): Item[] {
  const path = usePathname();
  const user = useSession((s) => s.user);
  const flags = useSession((s) => s.flags);
  const admin = useSession((s) => s.admin);
  const { inboxUnread, dmUnread } = useUnreadCounts(
    user !== null && flags.inbox === true,
    user !== null && flags.messages === true,
  );
  const items: Item[] = [];
  if (flags.feed) {
    items.push({
      key: "home",
      href: "/",
      label: "Home",
      icon: <HomeIcon className="h-[22px] w-[22px]" />,
      active: path === "/" || path.startsWith("/v/"),
    });
  }
  if (flags.search) {
    items.push({
      key: "search",
      href: "/search",
      label: "Discover",
      icon: <CompassIcon className="h-[22px] w-[22px]" />,
      active: path === "/search" || path.startsWith("/tag/"),
    });
  }
  if (flags.feed && flags.following !== false) {
    items.push({
      key: "following",
      href: "/following",
      label: "Following",
      icon: <UsersIcon className="h-[22px] w-[22px]" />,
      active: path === "/following",
    });
  }
  if (flags.upload) {
    items.push({
      key: "upload",
      href: user ? "/upload" : "/login?next=/upload",
      label: "Upload",
      icon: <SquarePlusIcon className="h-[22px] w-[22px]" />,
      active: path === "/upload",
    });
  }
  if (user && flags.inbox) {
    items.push({
      key: "inbox",
      href: "/inbox",
      label: "Notifications",
      icon: <BellIcon className="h-[22px] w-[22px]" />,
      active: path === "/inbox",
      badge: unreadBadge(inboxUnread),
    });
  }
  if (user && flags.messages) {
    items.push({
      key: "messages",
      href: "/messages",
      label: "Messages",
      icon: <MessageIcon className="h-[22px] w-[22px]" />,
      active: path.startsWith("/messages"),
      badge: unreadBadge(dmUnread),
    });
  }
  if (user) {
    items.push({
      key: "studio",
      href: "/studio",
      label: "Studio",
      icon: <ChartIcon className="h-[22px] w-[22px]" />,
      active: path === "/studio",
    });
  }
  if (user && flags.profiles) {
    const href = `/@${user.username}`;
    items.push({
      key: "profile",
      href,
      label: "Profile",
      icon: <UserIcon className="h-[22px] w-[22px]" />,
      active: path === href || path === `/u/${user.username}`,
    });
  }
  if (!user && flags.accounts) {
    items.push({
      key: "login",
      href: "/login",
      label: "Sign in",
      icon: <UserIcon className="h-[22px] w-[22px]" />,
      active: path === "/login" || path === "/signup",
    });
  }
  if (admin && flags.admin) {
    items.push({
      key: "admin",
      href: "/admin",
      label: "Admin",
      icon: <ShieldIcon className="h-[22px] w-[22px]" />,
      active: path.startsWith("/admin"),
    });
  }
  return items;
}

function Badge({ text }: { text: string }) {
  return (
    <span
      data-unread-badge
      className="anim-pop absolute -right-2 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--brand)] px-1 text-[10px] font-bold leading-none text-white shadow-sm"
    >
      {text}
    </span>
  );
}

export function Logo() {
  return (
    <Link href="/" prefetch={true} aria-label="YapTok home" className="group flex h-14 items-center gap-2 px-4">
      <LogoMark className="h-7 w-7 transition-transform duration-300 ease-out group-hover:scale-110 group-hover:-rotate-6" />
      <span className="text-[21px] font-bold leading-none tracking-[-0.03em] text-text">
        <span className="text-[var(--logo-word)]">Yap</span>Tok
      </span>
    </Link>
  );
}

export function SideRail() {
  const path = usePathname();
  const router = useRouter();
  const allItems = useNavItems();
  const inboxItem = allItems.find((item) => item.key === "inbox") ?? null;
  const items = allItems.filter((item) => item.key !== "inbox");
  const user = useSession((s) => s.user);
  const flags = useSession((s) => s.flags);
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const syncTheme = useUi((s) => s.syncTheme);
  useEffect(syncTheme, [syncTheme]);

  async function signOut() {
    setMemoryToken(null);
    useSession.getState().setUser(null, false);
    await firebaseSignOut(auth).catch(() => {});
    await fetch("/api/auth/session", { method: "DELETE", credentials: "include" }).catch(() => {});
    router.push("/");
    router.refresh();
  }

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[240px] flex-col border-r border-divider bg-[var(--sidebar)] desk:flex" data-side-rail>
      <div className="flex items-center justify-between pr-2 pt-1">
        <Logo />
        <button
          type="button"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          title={theme === "dark" ? "Light theme" : "Dark theme"}
          data-theme-toggle
          className="juicy-btn grid h-8 w-8 place-items-center rounded-full text-text-3 hover:bg-hover hover:text-text"
        >
          <DarkThemeIcon className="h-4 w-4" />
        </button>
      </div>

      {flags.search && (
        <form method="get" action="/search" role="search" className="px-3 pb-3 pt-1">
          <label className="flex h-10 items-center gap-2.5 rounded-full border border-divider bg-white/[0.03] px-3.5 transition-all focus-within:border-[var(--nav-active-border)] focus-within:bg-hover">
            <SearchIcon className="h-4 w-4 shrink-0 text-text-2" />
            <input
              type="search"
              name="q"
              placeholder="Search"
              aria-label="Search"
              maxLength={60}
              autoComplete="off"
              className="w-full bg-transparent text-[14px] text-text placeholder:text-text-2 focus:outline-none"
            />
          </label>
        </form>
      )}

      <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto px-3 pt-1">
        {items.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            prefetch={true}
            aria-current={item.active ? "page" : undefined}
            className={`group flex h-11 items-center gap-3.5 rounded-full border px-3.5 text-[15px] transition-all duration-200 active:scale-[0.97] ${
              item.active
                ? "border-[var(--nav-active-border)] bg-hover font-semibold text-text shadow-[0_4px_18px_rgba(0,0,0,0.22)]"
                : "border-transparent font-medium text-text-2 hover:bg-hover hover:text-text"
            }`}
          >
            <span className={`relative transition-transform duration-200 group-hover:scale-110 ${item.active ? "text-text" : "text-text-2 group-hover:text-text"}`}>
              {item.icon}
              {item.badge && <Badge text={item.badge} />}
            </span>
            <span className="truncate">{item.label}</span>
          </Link>
        ))}
      </nav>

      {user && (
        <div className="p-3">
          <div className="rounded-2xl border border-divider bg-white/[0.025] p-2.5 transition-colors hover:border-[var(--nav-active-border)]">
            <Link href={`/@${user.username}`} prefetch={true} className="flex min-w-0 items-center gap-2.5">
              <Avatar name={user.displayName} url={user.avatarUrl} size={34} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold leading-4 text-text">{user.displayName}</p>
                <p className="truncate text-[11px] leading-4 text-text-2">@{user.username}</p>
              </div>
            </Link>
            <div className="mt-2 flex items-center gap-1 border-t border-divider pt-2">
              {inboxItem && (
                <Link
                  href={inboxItem.href}
                  prefetch={true}
                  aria-label="Notifications"
                  title="Notifications"
                  aria-current={inboxItem.active ? "page" : undefined}
                  className={`juicy-btn grid h-8 flex-1 place-items-center rounded-xl transition-colors ${
                    inboxItem.active ? "bg-hover text-text" : "text-text-2 hover:bg-hover hover:text-text"
                  }`}
                >
                  <span className="relative">
                    <BellIcon className="h-4 w-4" />
                    {inboxItem.badge && <Badge text={inboxItem.badge} />}
                  </span>
                </Link>
              )}
              <Link
                href="/studio"
                prefetch={true}
                aria-label="Studio"
                title="Creator Studio"
                aria-current={path === "/studio" ? "page" : undefined}
                className={`juicy-btn grid h-8 flex-1 place-items-center rounded-xl transition-colors ${
                  path === "/studio" ? "bg-hover text-text" : "text-text-2 hover:bg-hover hover:text-text"
                }`}
              >
                <ChartIcon className="h-4 w-4" />
              </Link>
              <Link
                href="/settings"
                prefetch={true}
                aria-label="Settings"
                title="Settings"
                aria-current={path.startsWith("/settings") ? "page" : undefined}
                className={`juicy-btn grid h-8 flex-1 place-items-center rounded-xl transition-colors ${
                  path.startsWith("/settings") ? "bg-hover text-text" : "text-text-2 hover:bg-hover hover:text-text"
                }`}
              >
                <SettingsIcon className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                aria-label="Sign out"
                title="Sign out"
                className="juicy-btn grid h-8 flex-1 place-items-center rounded-xl text-text-2 hover:bg-hover hover:text-text"
              >
                <SignOutIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

export function MobileNotificationsButton() {
  const path = usePathname();
  const user = useSession((s) => s.user);
  const inboxOn = useSession((s) => s.flags.inbox === true);
  const inboxUnread = useUi((s) => s.unread);

  if (!user || !inboxOn) return null;

  const badge = unreadBadge(inboxUnread);
  const active = path === "/inbox";
  const overFeed = path === "/" || path === "/following" || path.startsWith("/v/");

  return (
    <Link
      href="/inbox"
      prefetch={true}
      aria-label="Notifications"
      title="Notifications"
      aria-current={active ? "page" : undefined}
      data-mobile-notifications
      className={`juicy-btn fixed right-3 top-[calc(var(--banner,0px)+env(safe-area-inset-top,0px)+10px)] z-40 grid h-11 w-11 place-items-center rounded-full border backdrop-blur-md transition-all duration-200 desk:hidden ${
        active
          ? "border-[var(--brand)] bg-[var(--brand)] text-white shadow-[0_6px_22px_rgba(252,106,57,0.45)]"
          : overFeed
            ? "border-white/15 bg-black/50 text-white shadow-[0_6px_20px_rgba(0,0,0,0.45)] hover:bg-black/70"
            : "border-divider bg-surface/90 text-text shadow-[0_6px_20px_rgba(0,0,0,0.18)] hover:bg-hover"
      }`}
    >
      <span className="relative">
        <BellIcon className="h-[22px] w-[22px]" />
        {badge && <Badge text={badge} />}
      </span>
    </Link>
  );
}

export function BottomBar() {
  const items = useNavItems().filter(
    (item) => item.key !== "following" && item.key !== "admin" && item.key !== "studio" && item.key !== "inbox",
  );
  return (
    <nav
      aria-label="Main"
      data-bottom-bar
      className="fixed inset-x-0 bottom-0 z-40 flex h-[var(--bottom-bar)] items-start justify-around border-t border-divider bg-[var(--sidebar)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md desk:hidden"
    >
      {items.map((item) =>
        item.key === "upload" ? (
          <Link
            key={item.key}
            href={item.href}
            prefetch={true}
            aria-label="Upload"
            className="juicy-btn mx-1 mt-2 grid h-10 w-12 shrink-0 place-items-center rounded-2xl bg-[var(--brand)] text-white shadow-[0_4px_16px_rgba(252,106,57,0.35)]"
          >
            {item.icon}
          </Link>
        ) : (
          <Link
            key={item.key}
            href={item.href}
            prefetch={true}
            aria-current={item.active ? "page" : undefined}
            className={`juicy-btn flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium ${item.active ? "text-text" : "text-text-2"}`}
          >
            <span className="relative">
              {item.icon}
              {item.badge && <Badge text={item.badge} />}
            </span>
            <span className="max-w-full truncate">{item.label}</span>
          </Link>
        ),
      )}
    </nav>
  );
}

export function Banner() {
  const banner = useSession((s) => s.settings.banner);
  if (!banner) return null;
  return (
    <p role="status" data-banner className="flex h-9 items-center justify-center truncate bg-[var(--brand-strong)] px-4 text-[13px] font-medium text-white">
      <span className="truncate">{banner}</span>
    </p>
  );
}
