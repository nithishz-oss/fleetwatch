import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { LIMITS, changePasswordSchema } from '@fleet/contracts';
import { api } from '../../shared/api/client';
import { showFormError } from '../../shared/api/formErrors';
import { FormDialog, PasswordField } from '../../shared/ui/FormDialog';
import { useToast } from '../../shared/ui/toast';

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' };

/** The signed-in person changes their own password. Their other signed-in browsers are signed out. */
export function ChangePasswordDialog({ open, onClose }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const showToast = useToast();
  const change = useMutation({ mutationFn: (input) => api.post('/auth/me/password', input) });

  function close() {
    setForm(EMPTY);
    setErrors({});
    onClose();
  }

  function onSubmit(event) {
    event.preventDefault();
    const { confirmPassword, ...input } = form;
    const parsed = changePasswordSchema.safeParse(input);
    const found = {};
    if (!parsed.success) parsed.error.issues.forEach((issue) => (found[String(issue.path[0])] ??= issue.message));
    if (!found.newPassword && confirmPassword !== form.newPassword)
      found.confirmPassword = 'The two new passwords don’t match.';
    if (Object.keys(found).length > 0) return setErrors(found);
    setErrors({});
    change.mutate(parsed.data, {
      onSuccess: () => {
        showToast('Password changed. Your other signed-in browsers were signed out.', 'success');
        close();
      },
      onError: (error) => showFormError(error, setErrors, showToast),
    });
  }

  const set = (key) => (value) => setForm({ ...form, [key]: value });
  return (
    <FormDialog
      open={open}
      title="Change password"
      submitLabel="Change password"
      busyLabel="Changing…"
      busy={change.isPending}
      onCancel={close}
      onSubmit={onSubmit}
    >
      <PasswordField
        label="Current password"
        value={form.currentPassword}
        error={errors.currentPassword}
        autoComplete="current-password"
        autoFocus
        onChange={set('currentPassword')}
      />
      <PasswordField
        label="New password"
        value={form.newPassword}
        error={errors.newPassword}
        hint={`At least ${LIMITS.password.min} characters.`}
        autoComplete="new-password"
        onChange={set('newPassword')}
      />
      <PasswordField
        label="New password again"
        value={form.confirmPassword}
        error={errors.confirmPassword}
        autoComplete="new-password"
        onChange={set('confirmPassword')}
      />
    </FormDialog>
  );
}
