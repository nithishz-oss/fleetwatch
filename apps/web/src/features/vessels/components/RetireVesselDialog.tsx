import { ConfirmDialog } from '../../../shared/ui/Drawer';
import { useToast } from '../../../shared/ui/toast';
import { useRetireVessel } from '../api';

/** "Retire vessel" confirmation. Retired vessels keep their history but are no longer monitored. */
export function RetireVesselDialog(props: { vessel: { id: string; name: string } | null; onClose: () => void; onRetired?: () => void }) {
  const retire = useRetireVessel();
  const showToast = useToast();
  const vessel = props.vessel;
  return (
    <ConfirmDialog
      open={vessel !== null}
      title={`Retire ${vessel?.name ?? 'vessel'}?`}
      text="It will stop being monitored and won't count on the dashboard. Its history is kept, and its IMO number stays reserved."
      confirmLabel="Retire vessel"
      danger
      busy={retire.isPending}
      onCancel={props.onClose}
      onConfirm={() => {
        if (!vessel) return;
        retire.mutate(vessel.id, {
          onSuccess: () => {
            showToast(`${vessel.name} was retired`, 'success');
            props.onClose();
            props.onRetired?.();
          },
          onError: (error) => showToast(error.message, 'error'),
        });
      }}
    />
  );
}
