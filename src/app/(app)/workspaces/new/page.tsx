import { CreateWorkspaceForm } from "@/components/forms";
import { Card, PageHeader } from "@/components/ui";

export const metadata = { title: "New workspace" };

export default function NewWorkspacePage() {
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="New workspace" description="Keep different budgets apart — e.g. your household, your business and a community group." />
      <Card><CreateWorkspaceForm /></Card>
    </div>
  );
}
