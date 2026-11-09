import {
  BarChart3, BookMarked, BookOpen, CalendarCheck, CalendarDays, ClipboardList, GraduationCap, LayoutDashboard, Library, Megaphone,
  MessagesSquare, NotebookPen, School, Sparkles, UserPlus, Users, Wallet, type LucideIcon,
} from "lucide-react";
import type { ModuleId } from "@/core/domain/types";

/** UI-only metadata for modules (kept out of the framework-agnostic core). */
export const MODULE_UI: Record<ModuleId, { icon: LucideIcon; href: string; color: string }> = {
  dashboard: { icon: LayoutDashboard, href: "/app", color: "text-indigo-500 bg-indigo-500/10" },
  people: { icon: Users, href: "/app/people", color: "text-sky-500 bg-sky-500/10" },
  classes: { icon: School, href: "/app/classes", color: "text-violet-500 bg-violet-500/10" },
  attendance: { icon: CalendarCheck, href: "/app/attendance", color: "text-emerald-500 bg-emerald-500/10" },
  timetable: { icon: CalendarDays, href: "/app/timetable", color: "text-cyan-500 bg-cyan-500/10" },
  curriculum: { icon: NotebookPen, href: "/app/curriculum", color: "text-fuchsia-500 bg-fuchsia-500/10" },
  assignments: { icon: ClipboardList, href: "/app/assignments", color: "text-orange-500 bg-orange-500/10" },
  gradebook: { icon: GraduationCap, href: "/app/gradebook", color: "text-blue-500 bg-blue-500/10" },
  exams: { icon: BookMarked, href: "/app/exams", color: "text-rose-500 bg-rose-500/10" },
  portfolio: { icon: Sparkles, href: "/app/portfolio", color: "text-amber-500 bg-amber-500/10" },
  announcements: { icon: Megaphone, href: "/app/announcements", color: "text-pink-500 bg-pink-500/10" },
  messages: { icon: MessagesSquare, href: "/app/messages", color: "text-teal-500 bg-teal-500/10" },
  fees: { icon: Wallet, href: "/app/fees", color: "text-green-600 bg-green-500/10" },
  library: { icon: Library, href: "/app/library", color: "text-yellow-600 bg-yellow-500/10" },
  admissions: { icon: UserPlus, href: "/app/admissions", color: "text-purple-500 bg-purple-500/10" },
  reports: { icon: BarChart3, href: "/app/reports", color: "text-slate-500 bg-slate-500/10" },
};

export const FallbackModuleIcon = BookOpen;
