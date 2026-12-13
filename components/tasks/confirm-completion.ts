import { useT } from "@/lib/i18n";

type Progress = { status: string; checklist_total: number; checklist_done: number };

export function unfinishedItems(tasks: readonly Progress[]) {
  return tasks.reduce((n, task) => n + (task.status === "done" ? 0 : Math.max(0, task.checklist_total - task.checklist_done)), 0);
}

export function useConfirmCompletion() {
  const t = useT("tasks");
  return (tasks: readonly Progress[]) => {
    const count = unfinishedItems(tasks);
    return count === 0 || window.confirm(t("drawer.confirmIncomplete", { count }));
  };
}
