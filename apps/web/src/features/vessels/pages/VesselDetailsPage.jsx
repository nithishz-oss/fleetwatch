import { useParams } from 'react-router-dom';
import { VesselAlertsTab } from '../../alerts';
import { ErrorCard, SkeletonRows } from '../../../shared/ui/States';
import { useVessel } from '../api';
import { VesselHeader } from '../components/VesselHeader';
import { HistoryTab } from '../tabs/HistoryTab';
import { OverviewTab } from '../tabs/OverviewTab';
import { SettingsTab } from '../tabs/SettingsTab';

export function VesselDetailsPage() {
  const { id = '', tab } = useParams();
  const vessel = useVessel(id);
  if (vessel.isPending) {
    return (
      <main className="page-main">
        <div className="card">
          <SkeletonRows rows={5} />
        </div>
      </main>
    );
  }
  if (!vessel.data) {
    return (
      <main className="page-main">
        <div className="card">
          <ErrorCard
            title="Couldn't load this vessel"
            onRetry={() => vessel.refetch()}
            error={vessel.error}
            backTo={{ to: '/vessels', label: 'Back to Vessels' }}
          />
        </div>
      </main>
    );
  }
  return (
    <main className="page-main">
      <VesselHeader vessel={vessel.data} />
      {(tab === undefined || tab === 'overview') && <OverviewTab vessel={vessel.data} />}
      {tab === 'history' && <HistoryTab vessel={vessel.data} />}
      {tab === 'alerts' && <VesselAlertsTab vesselId={vessel.data.id} />}
      {tab === 'settings' && <SettingsTab vessel={vessel.data} />}
    </main>
  );
}
