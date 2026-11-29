import { useState, useEffect, useRef } from 'react';
import { fetchRelease, setReleaseStep, updateReleaseInfo, deleteRelease } from '../services/api.js';
import ConfirmModal from './ConfirmModal.jsx';
import Toast from './Toast.jsx';
import StatusBadge from './StatusBadge.jsx';

function withStep(current, releaseId, key, completed) {
  if (!current || current.id !== releaseId) return current;
  const steps = current.steps.map(step => step.key === key ? { ...step, completed } : step);
  const count = steps.filter(step => step.completed).length;
  return { ...current, steps, status: count === 0 ? 'planned' : count === steps.length ? 'done' : 'ongoing' };
}

const formatDate = (dateStr) => new Date(dateStr).toLocaleString(undefined, {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
});

/**
 * Release detail shown in the right-hand side panel of the release list.
 * Steps save immediately; saving notes closes the panel.
 */
function ReleasePanel({ id, isOpen, onClose, onSaved, onDeleted, onStatusChange }) {
  const [release, setRelease] = useState(null);
  const [pendingSteps, setPendingSteps] = useState(() => new Set());
  const pendingStepsRef = useRef(new Set());
  const [reload, setReload] = useState(0);
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [toast, setToast] = useState(null);
  const headingRef = useRef(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const releaseData = await fetchRelease(id);
        if (!active) return;
        setRelease(releaseData);
        setAdditionalInfo(releaseData.additionalInfo || '');
        setError(null);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [id, reload]);

  // Move focus into the panel when it opens so keyboard users land on it.
  useEffect(() => {
    if (isOpen && !loading) headingRef.current?.focus({ preventScroll: true });
  }, [isOpen, loading, id]);

  // Escape closes the panel, unless a modal dialog on top is handling it.
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape' && !document.querySelector('[role="dialog"]')) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Keep the list row's status badge in sync while ticking steps.
  useEffect(() => {
    if (release) onStatusChange?.(release);
  }, [release?.id, release?.status]);

  const handleStepToggle = async (stepKey) => {
    if (!release || saving || pendingStepsRef.current.has(stepKey)) return;
    const completed = !release.steps.find(s => s.key === stepKey).completed;
    pendingStepsRef.current.add(stepKey);
    setPendingSteps(new Set(pendingStepsRef.current));
    setRelease(current => withStep(current, id, stepKey, completed));
    try {
      const updated = await setReleaseStep(id, stepKey, completed);
      // Other step responses may arrive out of order. Merge only this step.
      const savedStep = updated.steps.find(step => step.key === stepKey);
      setRelease(current => withStep(current, id, stepKey, savedStep.completed));
    } catch (err) {
      setRelease(current => withStep(current, id, stepKey, !completed));
      setToast({ message: err.message, type: 'error' });
    } finally {
      pendingStepsRef.current.delete(stepKey);
      setPendingSteps(new Set(pendingStepsRef.current));
    }
  };

  const handleSaveInfo = async () => {
    if (!release || pendingStepsRef.current.size > 0) return;
    setSaving(true);
    try {
      const updated = await updateReleaseInfo(id, additionalInfo.trim() || null);
      setRelease(updated);
      onSaved(updated);
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!release) return;
    try {
      await deleteRelease(id);
      onDeleted(release);
    } catch (err) {
      setToast({ message: 'Failed to delete release.', type: 'error' });
    } finally {
      setShowDeleteModal(false);
    }
  };

  let body;
  if (loading && !release) body = <div className="loading">Loading release...</div>;
  else if (error) body = <div className="error-message" role="alert">{error} <button className="btn btn-secondary" onClick={() => setReload(n => n + 1)}>Try again</button></div>;
  else if (release) body = (
    <>
      <dl className="panel-meta">
        <div><dt>Date</dt><dd>{formatDate(release.releaseDate)}</dd></div>
        <div><dt>Status</dt><dd><StatusBadge status={release.status} /></dd></div>
        <div><dt>Progress</dt><dd>{release.steps.filter(s => s.completed).length} / {release.steps.length} steps</dd></div>
      </dl>

      <div className="checklist-section">
        {release.steps.map((step) => (
          <label key={step.key} className="checklist-item">
            <input
              type="checkbox"
              checked={step.completed}
              disabled={pendingSteps.has(step.key) || saving}
              onChange={() => handleStepToggle(step.key)}
              className="checklist-checkbox"
            />
            <span className={`checklist-label ${step.completed ? 'completed' : ''}`}>{step.label}</span>
          </label>
        ))}
      </div>

      <div className="additional-info-section">
        <h3><label htmlFor="release-notes">Additional remarks / tasks</label></h3>
        <textarea
          id="release-notes"
          maxLength={10000}
          value={additionalInfo}
          onChange={(e) => setAdditionalInfo(e.target.value)}
          placeholder="Please enter any other important notes for this release"
          rows={5}
          className="additional-info-textarea"
        />
        <div className="additional-info-actions">
          <button className="btn btn-danger" onClick={() => setShowDeleteModal(true)}>
            Delete <span className="btn-icon" aria-hidden="true">🗑</span>
          </button>
          <button className="btn btn-primary btn-save" onClick={handleSaveInfo} disabled={saving || pendingSteps.size > 0}>
            {saving ? 'Saving...' : 'Save'} ✓
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="release-panel">
      <div className="panel-header">
        <h2 ref={headingRef} tabIndex={-1} className="panel-title">{release?.name ?? 'Release'}</h2>
        <button type="button" className="panel-close" onClick={onClose} aria-label="Close release details">×</button>
      </div>
      {body}

      <ConfirmModal
        isOpen={showDeleteModal}
        title="Delete Release"
        message={`Delete "${release?.name}" from the release list?`}
        confirmText="Delete Release"
        type="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setShowDeleteModal(false)}
      />
      <div className="toast-container">
        {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      </div>
    </div>
  );
}

export default ReleasePanel;
