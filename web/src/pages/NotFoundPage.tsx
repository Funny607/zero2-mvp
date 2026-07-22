import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, PageHeader } from '../components/ui';

export function NotFoundPage() {
  return <div className="page"><PageHeader title="Page not found" /><EmptyState title="This page does not exist" description="The address may be incorrect or the page may have moved." action={<Link className="button button--primary" to="/"><ArrowLeft size={16} /> Return to dashboard</Link>} /></div>;
}
