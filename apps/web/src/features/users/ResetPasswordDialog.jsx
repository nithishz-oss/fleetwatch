import { useState } from 'react';
import { LIMITS, resetPasswordSchema } from '@fleet/contracts';
import { showFormError } from '../../shared/api/formErrors';
import { FormDialog, PasswordField } from '../../shared/ui/FormDialog';
import { useToast } from '../../shared/ui/toast';
import { useResetPassword } from './api';

/** Admin › Users: set a new temporary password for someone who forgot theirs. */
export function ResetPasswordDialog({ user, onClose }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const reset = useResetPassword();
  const showToast = useToast();

  function close() {
    setPassword('');
    setError(null);
    onClose();
  }

  function onSubmit(event) {
    event.preventDefault();
    const parsed = resetPasswordSchema.safeParse({ password });
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    setError(null);
    reset.mutate(
      { id: user.id, password: parsed.data.password },
      {
        onSuccess: () => {
          showToast(`New password set for ${user.name}. They were signed out everywhere.`, 'success');
          close();
        },
        onError: (failure) => showFormError(failure, (found) => setError(found.password ?? null), showToast),
      },
    );
  }

  return (
    <FormDialog
      open={user !== null}
      title={`Set a new password for ${user?.name}`}
      text="Use this when someone forgot their password. Share the new one with them privately; they can change it from their user menu."
      submitLabel="Set password"
      busyLabel="Saving…"
      busy={reset.isPending}
      onCancel={close}
      onSubmit={onSubmit}
    >
      <PasswordField
        label="New temporary password"
        value={password}
        error={error}
        hint={`At least ${LIMITS.password.min} characters.`}
        autoComplete="new-password"
        autoFocus
        onChange={setPassword}
      />
    </FormDialog>
  );
}
