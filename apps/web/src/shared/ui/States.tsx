import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client';
import { Icon } from './Icon';

/** A link that can never work (unknown or malformed id): retrying won't help. */
const isBrokenLink = (error: unknown) => error instanceof ApiError && [400, 404, 422].includes(error.status);

interface ErrorCardProps {
  title?: string;
  onRetry?: () => void;
  compact?: boolean;
  /** The failed query's error: a "not found" link gets the server's plain message and a way back instead of Retry. */
  error?: unknown;
  backTo?: { to: string; label: string };
}

/** Shown when one card fails to load; the rest of the page keeps working. */
export function ErrorCard({ title = "Couldn't load this", onRetry, compact = false, error, backTo }: ErrorCardProps) {
  if (isBrokenLink(error)) {
    return (
      <div className={`flex flex-col items-center justify-center gap-2 text-center ${compact ? 'p-4' : 'p-8'}`}>
        <Icon name="errorCircle" size={28} className="text-ink-4" />
        <strong className="text-[15px]">{(error as ApiError).status === 404 ? (error as ApiError).message : 'This link looks broken.'}</strong>
        <span className="text-[13px] text-ink-3">Check the link, or go back and pick it from the list.</span>
        {backTo && (
          <Link to={backTo.to} className="btn-secondary mt-1 h-9">
            {backTo.label}
          </Link>
        )}
      </div>
    );
  }
  return (
    <div className={`flex flex-col items-center justify-center gap-2 text-center ${compact ? 'p-4' : 'p-8'}`}>
      <Icon name="errorCircle" size={28} className="text-offline-text" />
      <strong className="text-[15px]">{title}</strong>
      <span className="text-[13px] text-ink-3">Only this part failed; the rest of the page still works.</span>
      {onRetry && (
        <button type="button" className="btn-secondary mt-1 h-9" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, text, icon = 'check' }: { title: string; text?: ReactNode; icon?: 'check' | 'vessels' | 'mail' }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 p-8 text-center">
      <Icon name={icon} size={30} className={icon === 'check' ? 'text-online' : 'text-ink-4'} />
      <strong className="text-[15px]">{title}</strong>
      {text && <span className="text-[13px] text-ink-3">{text}</span>}
    </div>
  );
}

export function SkeletonRows({ rows = 4, height = 'h-10' }: { rows?: number; height?: string }) {
  return (
    <div className="flex flex-col gap-2.5 p-4" aria-label="Loading">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={`skeleton ${height}`} />
      ))}
    </div>
  );
}
