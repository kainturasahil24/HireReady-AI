import {
  BarChart3,
  FileSearch,
  LayoutDashboard,
  MessagesSquare,
  Route,
  Settings,
  Target,
  Wand2,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  description: string;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const dashboardNav: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      {
        title: "Overview",
        href: "/dashboard",
        icon: LayoutDashboard,
        description: "Your career preparation at a glance",
      },
      {
        title: "Results",
        href: "/dashboard/results",
        icon: BarChart3,
        description: "Every saved analysis in one place",
      },
    ],
  },
  {
    label: "AI tools",
    items: [
      {
        title: "Resume Analyzer",
        href: "/dashboard/resume-analyzer",
        icon: FileSearch,
        description: "Score your resume and find gaps",
      },
      {
        title: "Job Matcher",
        href: "/dashboard/job-matcher",
        icon: Target,
        description: "Compare your resume with a job description",
      },
      {
        title: "Resume Improver",
        href: "/dashboard/resume-improver",
        icon: Wand2,
        description: "Rewrite weak bullets and summaries",
      },
      {
        title: "AI Mock Interview",
        href: "/dashboard/mock-interview",
        icon: MessagesSquare,
        description: "Practise role-specific interview questions",
      },
      {
        title: "Career Roadmap",
        href: "/dashboard/career-roadmap",
        icon: Route,
        description: "A phased plan to reach your target role",
      },
    ],
  },
  {
    label: "Account",
    items: [
      {
        title: "Settings",
        href: "/dashboard/settings",
        icon: Settings,
        description: "Profile, preferences and system status",
      },
    ],
  },
];

export const allNavItems: NavItem[] = dashboardNav.flatMap((group) => group.items);

export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function findNavTitle(pathname: string): string {
  const match = allNavItems.find((item) => isActivePath(pathname, item.href));
  return match?.title ?? "Dashboard";
}
