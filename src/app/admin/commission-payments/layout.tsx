import ProtectedRoute from '@/components/shared/ProtectedRoute';
import { PERMISSIONS } from '@/lib/permissions';

export default function CommissionPaymentsLayout({ children }: { children: React.ReactNode }) {
  return <ProtectedRoute permissions={[PERMISSIONS.MANAGE_AGENT_LEDGER, PERMISSIONS.MANAGE_COMMISSION_SETTINGS]}>{children}</ProtectedRoute>;
}
