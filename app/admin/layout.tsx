import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Bell, LayoutDashboard, LogOut, UserRound } from "lucide-react";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { logout } from "@/app/login/actions";
import { createAuthClient } from "@/lib/supabase/auth-server";
import { AdminIdleLogout } from "./admin-idle-logout";
import { AdminNavigationFeedback } from "./admin-navigation-feedback";

export const metadata: Metadata = {
  title: "Amministrazione | Il Caffè delle Valli",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/area-riservata");
  let unreadNotifications = 0;
  if (profile.role !== "employee") {
    const supabase = await createAuthClient();
    const today = new Date().toISOString().slice(0, 10);
    const { count } = await supabase.from("admin_notifications").select("id", { count: "exact", head: true }).eq("is_read", false).is("archived_at", null).or(`remind_on.is.null,remind_on.lte.${today}`);
    unreadNotifications = count ?? 0;
  }

  return (
    <div className="admin-app-shell min-h-dvh bg-cream text-ink">
      <AdminIdleLogout />
      <Suspense fallback={null}><AdminNavigationFeedback /></Suspense>
      <header className="admin-header">
        <Link className="admin-brand" href={profile.role === "employee" ? "/admin/i-miei-turni" : "/admin"}><Image src="/Logo_black_trasparent.png" alt="Il Caffè delle Valli" width={2843} height={820} /><span><LayoutDashboard size={14} /> {profile.role === "employee" ? "I miei turni" : "Dashboard"}</span></Link>
        <div className="flex items-center gap-4">
          {profile.role !== "employee" && <Link className="admin-notification-link" href="/admin/notifiche" aria-label={`${unreadNotifications} notifiche da leggere`}><Bell size={19} />{unreadNotifications > 0 && <span>{unreadNotifications > 99 ? "99+" : unreadNotifications}</span>}</Link>}
          <Link className="admin-profile-link" href="/admin/profilo" aria-label="Profilo e sicurezza"><UserRound size={17} /><span className="hidden text-right sm:block"><strong>{profile.displayName || profile.email}</strong><small>{profile.role === "consultant" ? "Consulente" : profile.role === "employee" ? "Dipendente" : "Admin"}</small></span></Link>
          <form action={logout}><button className="admin-logout" type="submit" aria-label="Esci"><LogOut size={17} /><span className="hidden sm:inline">Esci</span></button></form>
        </div>
      </header>
      {children}
    </div>
  );
}
