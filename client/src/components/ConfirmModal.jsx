import { useState } from 'react';
import Dialog from './Dialog.jsx';

function ConfirmModal({ isOpen, title, message, onConfirm, onCancel, confirmText = 'Confirm', type = 'primary' }) {
  const [busy, setBusy] = useState(false);
  if (!isOpen) return null;

  return (
    <Dialog titleId="confirm-title" onClose={onCancel} busy={busy}>
        <div className="modal-header">
          <h2 id="confirm-title">{title}</h2>
          <button className="modal-close" onClick={onCancel} disabled={busy} aria-label="Close">×</button>
        </div>
        <div className="modal-body">
          <p>{message}</p>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button 
            type="button" 
            className={`btn btn-${type === 'danger' ? 'danger' : 'primary'}`} 
            disabled={busy}
            onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}
          >
            {busy ? 'Deleting...' : confirmText}
          </button>
        </div>
    </Dialog>
  );
}

export default ConfirmModal;
