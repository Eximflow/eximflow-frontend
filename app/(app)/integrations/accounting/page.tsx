import { redirect } from "next/navigation";

/** `/integrations/accounting` has no page of its own: back to Integrations (a provider's `?error=` code is kept). */
export default async function Page(props: PageProps<"/integrations/accounting">) {
  const q = await props.searchParams;
  const error = Array.isArray(q.error) ? q.error[0] : q.error;
  redirect(error && /^[a-z_]{1,64}$/.test(error) ? `/integrations?error=${error}` : "/integrations");
}
