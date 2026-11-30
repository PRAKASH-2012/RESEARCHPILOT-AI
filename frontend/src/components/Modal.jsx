import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "../utils/format";

const SIZES = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-3xl",
  xl: "max-w-5xl",
};

export default function Modal({ open, onClose, title, description, children, footer, size = "md" }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      role="presentation"
    >
      <div
        className={cn(
          "glass-strong my-auto w-full animate-fade-up overflow-hidden",
          SIZES[size] || SIZES.md,
        )}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? "modal-title" : undefined}
      >
        {(title || onClose) && (
          <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-5 py-4">
            <div>
              {title ? (
                <h2 id="modal-title" className="font-display text-lg font-semibold text-white">
                  {title}
                </h2>
              ) : null}
              {description ? <p className="mt-1 text-xs leading-5 text-white/45">{description}</p> : null}
            </div>
            <button type="button" onClick={onClose} className="icon-btn -mr-1 -mt-1 shrink-0" aria-label="Close dialog">
              <X size={17} />
            </button>
          </div>
        )}
        <div className="max-h-[72vh] overflow-y-auto px-5 py-5">{children}</div>
        {footer ? <div className="flex flex-wrap justify-end gap-2 border-t border-white/[0.07] px-5 py-4">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
