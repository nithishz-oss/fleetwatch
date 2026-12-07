import { useState } from 'react';
import { ROLES } from '@fleet/contracts';
import { formatDayTime, utcTitle } from '../../shared/format';
import { useCurrentUser } from '../../shared/hooks/useAuth';
import { useUrlState } from '../../shared/hooks/useUrlState';
import { ConfirmDialog } from '../../shared/ui/Drawer';
import { Pagination } from '../../shared/ui/Pagination';
import { ErrorCard, SkeletonRows } from '../../shared/ui/States';
import { useToast } from '../../shared/ui/toast';
import { roleLabel } from '../../shared/wording';
import { AddUserForm } from './AddUserForm';
import { ResetPasswordDialog } from './ResetPasswordDialog';
import { useUpdateUser, useUsers } from './api';

function UserRow({ user, isMe, isLastAdmin, onRemove, onResetPassword }) {
  const update = useUpdateUser();
  const showToast = useToast();
  const change = (changes, message) =>
    update.mutate(
      { id: user.id, changes },
      { onSuccess: () => showToast(message, 'success'), onError: (error) => showToast(error.message, 'error') },
    );
  return (
    <tr>
      <td className="font-semibold">
        {user.name} {isMe && <span className="font-normal text-ink-3">(you)</span>}
      </td>
      <td className="text-ink-2">{user.email}</td>
      <td>
        <select
          aria-label={`Role for ${user.name}`}
          className="input h-9 w-auto pr-8"
          value={user.role}
          disabled={isLastAdmin || !user.isActive || update.isPending}
          onChange={(event) =>
            change({ role: event.target.value }, `${user.name} is now ${roleLabel(event.target.value)}`)
          }
        >
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {roleLabel(role)}
            </option>
          ))}
        </select>
        {isLastAdmin && <div className="mt-1 text-[11px] text-ink-3">The only admin: role can’t be changed</div>}
      </td>
      <td>
        <span className={`pill ${user.isActive ? 'bg-online-bg text-online-fg' : 'bg-[#E2E8F0] text-[#334155]'}`}>
          {user.isActive ? 'Active' : 'No access'}
        </span>
      </td>
      <td className="text-ink-2" title={user.lastLoginAt ? utcTitle(user.lastLoginAt) : undefined}>
        {user.lastLoginAt ? formatDayTime(user.lastLoginAt) : 'Never'}
      </td>
      <td>
        {user.isActive ? (
          <div className="flex flex-wrap gap-1">
            {!isMe && (
              <button
                type="button"
                className="btn h-9 px-3 text-[13px] text-primary hover:bg-primary-soft"
                onClick={() => onResetPassword(user)}
              >
                Set new password
              </button>
            )}
            <button
              type="button"
              className="btn h-9 px-3 text-[13px] text-offline-text hover:bg-offline-bg disabled:hover:bg-transparent"
              disabled={isLastAdmin || isMe}
              onClick={() => onRemove(user)}
            >
              Remove access
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn h-9 px-3 text-[13px] text-primary hover:bg-primary-soft"
            onClick={() => change({ isActive: true }, `${user.name} can sign in again`)}
          >
            Give access back
          </button>
        )}
      </td>
    </tr>
  );
}

/** Admin › Users: roles and access. */
export function UsersPage() {
  const me = useCurrentUser();
  const [url, setUrl] = useUrlState({ page: '1' });
  const users = useUsers(Number(url.page) || 1);
  const update = useUpdateUser();
  const showToast = useToast();
  const [isAdding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [resetting, setResetting] = useState(null);
  const rows = users.data?.data ?? [];
  const activeAdmins = rows.filter((user) => user.role === 'ADMIN' && user.isActive).length;

  return (
    <main className="page-main">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Users</h1>
          <p className="page-subtitle">
            Admin can change everything · Operator can say “I’m on it” on alerts and add notes · Viewer can only look
          </p>
        </div>
        {!isAdding && (
          <button type="button" className="btn-primary h-[42px]" onClick={() => setAdding(true)}>
            + Add user
          </button>
        )}
      </div>
      {isAdding && <AddUserForm onDone={() => setAdding(false)} />}
      <section className="card min-w-0">
        {users.isPending && <SkeletonRows rows={5} />}
        {users.isError && <ErrorCard title="Couldn't load users" onRetry={() => users.refetch()} />}
        {users.data && (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Last login</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((user) => (
                  <UserRow
                    key={user.id}
                    user={user}
                    isMe={user.id === me.data?.id}
                    isLastAdmin={user.role === 'ADMIN' && user.isActive && activeAdmins <= 1}
                    onRemove={setRemoving}
                    onResetPassword={setResetting}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={users.data?.page} onPageChange={(page) => setUrl({ page: String(page) })} />
      </section>
      <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />
      <ConfirmDialog
        open={removing !== null}
        title={`Remove access for ${removing?.name}?`}
        text="They won't be able to sign in any more. Their notes and history stay. You can give access back later."
        confirmLabel="Remove access"
        danger
        busy={update.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() =>
          removing &&
          update.mutate(
            { id: removing.id, changes: { isActive: false } },
            {
              onSuccess: () => showToast(`${removing.name} can no longer sign in`, 'success'),
              onError: (error) => showToast(error.message, 'error'),
              onSettled: () => setRemoving(null),
            },
          )
        }
      />
    </main>
  );
}
