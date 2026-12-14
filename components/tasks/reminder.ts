export function afterDeadline(due: string | null | undefined, reminder: string | null | undefined) {
  return !!due && !!reminder && Date.parse(reminder) > Date.parse(due);
}
