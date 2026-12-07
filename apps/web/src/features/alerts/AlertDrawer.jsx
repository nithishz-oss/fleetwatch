import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LIMITS } from '@fleet/contracts';
import { ApiError } from '../../shared/api/client';
import { formatDuration, formatTime, secondsSince, utcTitle } from '../../shared/format';
import { useCan } from '../../shared/hooks/useAuth';
import { useNow } from '../../shared/hooks/useNow';
import { Drawer } from '../../shared/ui/Drawer';
import { ErrorCard, SkeletonRows } from '../../shared/ui/States';
import { useToast } from '../../shared/ui/toast';
import { severityPillClass } from '../../shared/ui/StatusPill';
import { alertSubject } from '../../shared/wording';
import { useAcknowledgeAlert, useAddAlertNote, useAlert, useDismissAlert } from './api';
import { buildTimeline, severityAndType } from './alertWording';

function Timeline({ alert }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="m-0 text-sm font-semibold">Timeline</h3>
      {buildTimeline(alert).map((line) => (
        <div key={line.id} className="flex gap-3">
          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${line.dot}`} aria-hidden="true" />
          <div className="flex flex-col">
            <span className="text-[13px] font-medium">{line.title}</span>
            <span className="text-xs text-ink-3">{line.meta}</span>
          </div>
        </div>
      ))}
    </section>
  );
}

function Notes({ alert }) {
  const canAddNotes = useCan('addNotes');
  const addNote = useAddAlertNote();
  const showToast = useToast();
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const isAtLimit = alert.myNoteCount >= LIMITS.notesPerPersonPerAlert || alert.totalNoteCount >= LIMITS.notesPerAlert;

  function postNote() {
    if (!text.trim()) return setError('Write a note first.');
    setError(null);
    addNote.mutate(
      { alertId: alert.id, body: text.trim() },
      {
        onSuccess: () => {
          setText('');
          showToast('Note added', 'success');
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not add the note. Try again.'),
      },
    );
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="m-0 text-sm font-semibold">Notes</h3>
      {alert.notes.length === 0 && <p className="m-0 text-[13px] text-ink-3">No notes yet.</p>}
      {alert.notes.map((note) => (
        <div key={note.id} className="rounded-lg bg-page px-3 py-2.5 text-[13px] leading-relaxed">
          <strong>{note.userName}</strong>{' '}
          <span className="text-ink-3" title={utcTitle(note.createdAt)}>
            · {formatTime(note.createdAt)}
          </span>
          <br />
          <span className="whitespace-pre-wrap">{note.body}</span>
        </div>
      ))}
      {alert.totalNoteCount > alert.notes.length && (
        <p className="m-0 text-xs text-ink-3">
          Showing the latest {alert.notes.length} of {alert.totalNoteCount} notes.
        </p>
      )}
      {canAddNotes && (
        <div className="flex flex-col gap-2">
          <label className="label">
            Add a note
            <textarea
              rows={3}
              maxLength={LIMITS.noteLength.max}
              placeholder="What's being done?"
              value={text}
              disabled={isAtLimit}
              onChange={(event) => setText(event.target.value)}
              className={`input h-auto py-2 font-normal ${error ? 'input-error' : ''}`}
            />
          </label>
          {error && <span className="field-error">{error}</span>}
          {isAtLimit && !error && (
            <span className="hint">
              {alert.myNoteCount >= LIMITS.notesPerPersonPerAlert
                ? `You've added the most notes allowed on one alert (${LIMITS.notesPerPersonPerAlert}).`
                : `This alert already has the most notes allowed (${LIMITS.notesPerAlert}).`}
            </span>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="hint">
              Your notes: {alert.myNoteCount} of {LIMITS.notesPerPersonPerAlert}
            </span>
            <button
              type="button"
              className="btn-secondary h-9"
              disabled={addNote.isPending || isAtLimit}
              onClick={postNote}
            >
              Post note
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function AcknowledgeButton({ alert }) {
  const canAcknowledge = useCan('acknowledgeAlerts');
  const acknowledge = useAcknowledgeAlert();
  const showToast = useToast();
  if (alert.state === 'RESOLVED') return null;
  if (alert.acknowledgedBy) {
    return (
      <span className="pill bg-online-bg px-3 py-1.5 text-[13px] text-online-fg">
        {alert.acknowledgedBy.name} is on it
      </span>
    );
  }
  if (!canAcknowledge) return null;
  return (
    <button
      type="button"
      className="btn-primary"
      disabled={acknowledge.isPending}
      onClick={() =>
        acknowledge.mutate(alert.id, {
          onSuccess: () => showToast("Thanks — the team can see you're on it", 'success'),
          onError: (err) => showToast(err instanceof ApiError ? err.message : 'Could not update the alert.', 'error'),
        })
      }
    >
      I'm on it
    </button>
  );
}

/** System alerts (not about a vessel) don't close by themselves: someone dismisses them. */
function DismissButton({ alert }) {
  const canDismiss = useCan('acknowledgeAlerts');
  const dismiss = useDismissAlert();
  const showToast = useToast();
  if (alert.state === 'RESOLVED' || !canDismiss) return null;
  return (
    <button
      type="button"
      className="btn-primary"
      disabled={dismiss.isPending}
      onClick={() =>
        dismiss.mutate(alert.id, {
          onSuccess: () => showToast('Alert dismissed', 'success'),
          onError: (err) => showToast(err instanceof ApiError ? err.message : 'Could not update the alert.', 'error'),
        })
      }
    >
      Dismiss
    </button>
  );
}

function DrawerBody({ alert }) {
  const now = useNow();
  const canAcknowledge = useCan('acknowledgeAlerts');
  const canAdminister = useCan('administer');
  const isOpen = alert.state !== 'RESOLVED';
  const isVesselAlert = Boolean(alert.vesselId);
  const durationSeconds = isOpen
    ? secondsSince(alert.openedAt, now)
    : (new Date(alert.resolvedAt ?? alert.openedAt).getTime() - new Date(alert.openedAt).getTime()) / 1000;
  return (
    <div className="flex flex-col gap-5 p-6">
      <div className="flex flex-col gap-2 pr-10">
        <span className={`pill self-start ${severityPillClass(alert.severity)}`}>{severityAndType(alert)}</span>
        <h2 className="m-0 text-xl font-bold">{alertSubject(alert)}</h2>
        <span className="text-[13px] text-ink-2">
          {alert.summary.split(' · ').slice(1).join(' · ') || alert.summary} · {isOpen ? 'open for' : 'lasted'}{' '}
          <strong className="font-mono">{formatDuration(durationSeconds)}</strong>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        {isVesselAlert ? (
          <>
            <AcknowledgeButton alert={alert} />
            <Link to={`/vessels/${alert.vesselId}`} className="btn-secondary">
              View vessel
            </Link>
          </>
        ) : (
          <>
            <DismissButton alert={alert} />
            {canAdminister && (
              <Link to="/admin/quality-rules" className="btn-secondary">
                View quality rules
              </Link>
            )}
          </>
        )}
      </div>
      {isVesselAlert && isOpen && canAcknowledge && !alert.acknowledgedBy && (
        <p className="m-0 text-xs leading-relaxed text-ink-3">
          “I'm on it” tells the team you're handling this and stops reminder emails.
        </p>
      )}
      <Timeline alert={alert} />
      <Notes alert={alert} />
    </div>
  );
}

/** Side drawer with one alert's timeline, notes and the "I'm on it" button. */
export function AlertDrawer({ alertId, onClose }) {
  const alert = useAlert(alertId);
  return (
    <Drawer open={Boolean(alertId)} onClose={onClose} label="Alert detail">
      {alert.isPending && <SkeletonRows rows={6} />}
      {alert.isError && (
        <ErrorCard title="Couldn't load this alert" onRetry={() => alert.refetch()} error={alert.error} />
      )}
      {alert.data && <DrawerBody alert={alert.data} />}
    </Drawer>
  );
}
