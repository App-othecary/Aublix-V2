import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useId, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useAccessibleDialog } from '../lib/useAccessibleDialog';
import { AuthForm } from './AuthForm';

export function AuthModal() {
  const { authModalOpen, authMode, authPromptReason, closeAuthModal } = useAuth();
  const headingId = useId();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useAccessibleDialog(authModalOpen, closeAuthModal, closeButtonRef);

  if (!authModalOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={closeAuthModal}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          aria-hidden="true"
        />

        <motion.div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
          initial={{ y: 32, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 32, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#13161D] p-6 ring-1 ring-white/10 focus:outline-none sm:rounded-3xl sm:p-7"
        >
          <button
            ref={closeButtonRef}
            type="button"
            onClick={closeAuthModal}
            aria-label="Close sign in dialog"
            className="absolute top-4 right-4 flex h-11 w-11 items-center justify-center rounded-full text-[#9BA1AE] transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>

          <AuthForm
            headingId={headingId}
            initialMode={authMode}
            reason={authPromptReason}
          />
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
