import { showFormError } from '../../shared/api/formErrors';
import { useState } from 'react';
import { createUserSchema, ROLES } from '@fleet/contracts';
import { useToast } from '../../shared/ui/toast';
import { roleLabel } from '../../shared/wording';
import { useCreateUser } from './api';

const EMPTY = { name: '', email: '', role: 'VIEWER', password: '' };

/** Small inline form: name, email, role and a temporary password. */
export function AddUserForm({ onDone }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const create = useCreateUser();
  const showToast = useToast();

  function onSubmit(event) {
    event.preventDefault();
    const parsed = createUserSchema.safeParse(form);
    if (!parsed.success) {
      const found = {};
      parsed.error.issues.forEach((issue) => (found[String(issue.path[0])] ??= issue.message));
      return setErrors(found);
    }
    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: (user) => {
        showToast(`${user.name} can now sign in as ${roleLabel(user.role)}`, 'success');
        onDone();
      },
      onError: (error) => showFormError(error, setErrors, showToast),
    });
  }

  const field = (key, label, type = 'text', hint) => (
    <label className="label">
      {label}
      <input
        type={type}
        className={`input font-normal ${errors[key] ? 'input-error' : ''}`}
        value={form[key]}
        autoComplete={type === 'password' ? 'new-password' : 'off'}
        onChange={(event) => setForm({ ...form, [key]: event.target.value })}
      />
      {errors[key] ? <span className="field-error">{errors[key]}</span> : hint && <span className="hint">{hint}</span>}
    </label>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="card flex flex-col gap-4 p-5">
      <h2 className="m-0 text-base font-semibold">Add user</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        {field('name', 'Name')}
        {field('email', 'Email', 'email')}
        <label className="label">
          Role
          <select
            className="input font-normal"
            value={form.role}
            onChange={(event) => setForm({ ...form, role: event.target.value })}
          >
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {roleLabel(role)}
              </option>
            ))}
          </select>
        </label>
        {field('password', 'Temporary password', 'password', 'At least 10 characters. Share it with them privately.')}
      </div>
      <div className="flex justify-end gap-2.5">
        <button type="button" className="btn-secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={create.isPending}>
          {create.isPending ? 'Adding…' : 'Add user'}
        </button>
      </div>
    </form>
  );
}
