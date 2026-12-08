import { redirect } from 'next/navigation';

/** The board lives on Leads and follows the workspace's configured columns. */
export default function PipelineRedirectPage() {
  redirect('/leads?view=kanban');
}
