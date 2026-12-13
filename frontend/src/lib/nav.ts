import {
  Beaker,
  FileText,
  FlaskConical,
  GitCompareArrows,
  History,
  LayoutDashboard,
  type LucideIcon,
  Scale,
  Settings,
  ShieldAlert,
} from "lucide-react";

export interface NavItem {
  label: string;
  /** Short name for the top navigation pill. */
  short: string;
  to: string;
  icon: LucideIcon;
  description: string;
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Overview", short: "Overview", to: "/app", icon: LayoutDashboard, description: "Workspace summary and system state" },
  { label: "Evaluations", short: "Evaluations", to: "/app/evaluations", icon: FlaskConical, description: "Create and inspect evaluation runs" },
  { label: "Judge Reliability", short: "Judges", to: "/app/reliability", icon: Scale, description: "Compare judge verdicts with human labels" },
  { label: "Security Testing", short: "Security", to: "/app/security", icon: ShieldAlert, description: "Prompt injection, jailbreak and leakage tests" },
  { label: "Model Comparison", short: "Compare", to: "/app/comparison", icon: GitCompareArrows, description: "Compare target models under the same conditions" },
  { label: "Adaptive Testing", short: "Adaptive", to: "/app/adaptive", icon: Beaker, description: "Fixed vs random vs adaptive test generation" },
  { label: "Experiment History", short: "History", to: "/app/history", icon: History, description: "Every run, its config and its lineage" },
  { label: "Reports", short: "Reports", to: "/app/reports", icon: FileText, description: "Readable reports for every finished run" },
  { label: "Settings", short: "Settings", to: "/app/settings", icon: Settings, description: "Models, datasets, theme and storage" },
];
