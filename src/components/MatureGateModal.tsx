import { Loader2, Lock, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useId, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useAccessibleDialog } from '../lib/useAccessibleDialog';

export function MatureGateModal() {
  const {
    user,
    pendingMatureGate,
    closeMatureGate,
    unlockMatureContent,
  } = useAuth();

  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const headingId = useId();
  const descriptionId = useId();
  const errorId = useId();
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const dialogRef = useAccessibleDialog(
    Boolean(pendingMatureGate),
    closeMatureGate,
    passwordInputRef
  );

  if (!pendingMatureGate) return null;

  const { book } = pendingMatureGate;
  const hasExistingPassword = Boolean(user?.hasMaturePassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await unlockMatureContent(password);
      if (res.error) {
        setErrorMsg(res.error);
      } else {
        setPassword('');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={closeMatureGate}
          className="fixed inset-0 bg-black/80 backdrop-blur-sm"
          aria-hidden="true"
        />

        <motion.div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
          aria-describedby={descriptionId}
          initial={{ y: 28, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 28, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 w-full max-w-md rounded-t-3xl bg-[#13161D] p-6 ring-1 ring-white/10 focus:outline-none sm:rounded-3xl sm:p-7"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E5A93C]/15 text-[#E5A93C]">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id={headingId}
                  className="font-display text-xl font-semibold text-[#F4F1EA]"
                >
                  Mature Title
                </h2>
                <p className="text-xs text-[#9BA1AE]">{book.title}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={closeMatureGate}
              aria-label="Cancel mature content verification"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#9BA1AE] hover:bg-white/[0.08] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <p id={descriptionId} className="mt-4 text-xs leading-relaxed text-[#C2C7D0]">
            {book.matureReason ||
              'This audiobook explores darker or mature literary themes.'}{' '}
            {hasExistingPassword
              ? 'Enter your profile’s mature-content password to unlock playback.'
              : 'Enter a password (4+ characters) to unlock mature books for this listening session.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="mature-gate-password"
                className="block text-xs font-medium text-[#C2C7D0]"
              >
                {hasExistingPassword ? 'Your Mature-Book Password' : 'Password'}
              </label>
              <input
                ref={passwordInputRef}
                id="mature-gate-password"
                type="password"
                required
                minLength={4}
                aria-invalid={Boolean(errorMsg)}
                aria-describedby={errorMsg ? errorId : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 4 characters"
                className="mt-1.5 h-11 w-full rounded-xl bg-[#0B0D11] px-3.5 text-sm text-[#F4F1EA] ring-1 ring-white/10 placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <p
                id={errorId}
                role="alert"
                className="rounded-xl bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 ring-1 ring-red-500/25"
              >
                {errorMsg}
              </p>
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={closeMatureGate}
                className="flex h-11 flex-1 items-center justify-center rounded-xl bg-white/[0.06] text-xs font-medium text-[#F4F1EA] hover:bg-white/[0.1] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#E5A93C] text-xs font-semibold text-[#0B0D11] hover:bg-[#EEB854] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span className="sr-only">Verifying password</span>
                  </>
                ) : (
                  <span>Unlock Mature Books</span>
                )}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
