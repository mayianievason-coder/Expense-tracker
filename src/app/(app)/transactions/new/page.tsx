import Link from "next/link";
import { can, requireContext } from "@/lib/workspace";
import { getCategories, getPaymentMethods } from "@/lib/queries";
import { TransactionForm } from "@/components/forms";
import { Card, Notice, PageHeader } from "@/components/ui";

export const metadata = { title: "Add expense" };

export default async function NewExpensePage({ searchParams }: PageProps<"/transactions/new">) {
  const { workspace, today } = await requireContext();
  const { saved } = await searchParams;
  if (!can(workspace.role, "expense:create")) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Add expense" />
        <Notice tone="info">
          You have view-only access to this workspace. <Link href="/transactions" className="underline">Back to expenses</Link>
        </Notice>
      </div>
    );
  }
  const [categories, methods] = await Promise.all([getCategories(workspace.id), getPaymentMethods(workspace.id)]);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Add expense" description={`Recording in ${workspace.name}. Everyone in this workspace will see it.`} />
      <Card>
        <TransactionForm
          key={String(saved)}
          categories={categories}
          currency={workspace.currency}
          today={today}
          customMethods={methods.map((m) => m.name)}
          saved={saved === "1"}
        />
      </Card>
    </div>
  );
}
