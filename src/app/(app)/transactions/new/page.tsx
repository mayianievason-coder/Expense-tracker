import Link from "next/link";
import { can, requireContext } from "@/lib/workspace";
import { getCategories } from "@/lib/queries";
import { TransactionForm } from "@/components/forms";
import { Card, Notice, PageHeader } from "@/components/ui";

export const metadata = { title: "Add expense" };

export default async function NewTransactionPage({ searchParams }: PageProps<"/transactions/new">) {
  const { workspace } = await requireContext();
  const { saved } = await searchParams;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Add expense" description={`Recording in ${workspace.name}. Everyone in this workspace will see it.`} />
      {can(workspace.role, "expense:create") ? (
        <Card>
          <TransactionForm key={String(saved)} categories={(await getCategories(workspace.id))} currency={workspace.currency} saved={saved === "1"} />
        </Card>
      ) : (
        <Notice tone="info">
          You have view-only access to this workspace. <Link href="/transactions" className="underline">Back to transactions</Link>
        </Notice>
      )}
    </div>
  );
}
