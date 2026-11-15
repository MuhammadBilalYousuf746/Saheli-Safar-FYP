import { createContext, useContext, useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";

const openModals = [];
const inertElements = new Map();
const ModalParentContext = createContext(null);
const focusableSelector = 'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]';

const syncIsolation = () => {
  for (const [element, previous] of inertElements) element.inert = previous;
  inertElements.clear();
  // Only the top dialog owns isolation; lower dialogs cannot make it inert.
  const dialog = openModals.at(-1)?.dialog;
  for (let branch = dialog?.parentElement; branch && branch !== document.body; branch = branch.parentElement) {
    for (const sibling of branch.parentElement?.children || []) {
      if (sibling === branch) continue;
      inertElements.set(sibling, sibling.inert);
      sibling.inert = true;
    }
  }
};

const Modal = ({ title, children, footer, onClose }) => {
  const titleId = useId();
  const parent = useContext(ModalParentContext);
  const entryRef = useRef({ parent });
  const dialogRef = useRef(null);
  const triggerRef = useRef(document.activeElement);
  const onCloseRef = useRef(onClose);

  useLayoutEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const entry = entryRef.current;
    entry.dialog = dialog;
    // React ancestry also covers portals, whose DOM ancestors are different.
    const childIndex = openModals.findIndex((other) => {
      for (let ancestor = other.parent; ancestor; ancestor = ancestor.parent) {
        if (ancestor === entry) return true;
      }
      return false;
    });
    if (childIndex < 0) openModals.push(entry);
    else openModals.splice(childIndex, 0, entry);
    const isTop = () => openModals.at(-1) === entry;
    const focusable = () => [...dialog.querySelectorAll(focusableSelector)].filter(
      (element) => !element.disabled && element.tabIndex >= 0 &&
        !element.closest('[inert]') && element.getClientRects().length > 0
    );
    const focusInside = () => (focusable()[0] || dialog).focus();
    entry.focusInside = focusInside;
    syncIsolation();

    if (isTop() && !dialog.contains(document.activeElement)) focusInside();
    const handleKey = (event) => {
      if (!isTop()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
      } else if (event.key === "Tab") {
        const elements = focusable();
        const first = elements[0];
        const last = elements.at(-1);
        if (!elements.length || !dialog.contains(document.activeElement) ||
          (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last || dialog : first || dialog).focus();
        }
      }
    };
    const handleFocus = (event) => {
      if (isTop() && !dialog.contains(event.target)) focusInside();
    };

    document.addEventListener("keydown", handleKey, true);
    document.addEventListener("focusin", handleFocus);
    return () => {
      const wasTop = isTop();
      openModals.splice(openModals.indexOf(entry), 1);
      document.removeEventListener("keydown", handleKey, true);
      document.removeEventListener("focusin", handleFocus);
      syncIsolation();
      if (wasTop) {
        const trigger = triggerRef.current;
        const remaining = openModals.at(-1)?.dialog;
        if (trigger?.isConnected && !trigger.closest('[inert]') && (!remaining || remaining.contains(trigger))) {
          trigger.focus();
        } else if (remaining) {
          openModals.at(-1).focusInside();
        }
      }
    };
  }, []);

  return (
    <ModalParentContext.Provider value={entryRef.current}>
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        className="modal"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="btn btn-icon btn-plain"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">{children}</div>

        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
    </ModalParentContext.Provider>
  );
};

export default Modal;
