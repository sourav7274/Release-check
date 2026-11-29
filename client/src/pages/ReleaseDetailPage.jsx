import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { fetchRelease, setReleaseStep, updateReleaseInfo, deleteRelease } from '../services/api.js';
import Breadcrumb from '../components/Breadcrumb.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import Toast from '../components/Toast.jsx';
import StatusBadge from '../components/StatusBadge.jsx';

function ReleaseDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [release, setRelease] = useState(null);
  const [updatingStep, setUpdatingStep] = useState(false);
  const [reload, setReload] = useState(0);
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // Custom UI State
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const releaseData = await fetchRelease(id);
        setRelease(releaseData);
        setAdditionalInfo(releaseData.additionalInfo || '');
        setError(null);
      } catch (err) {
        setError(err.message);
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id, reload]);

  const handleStepToggle = async (stepKey) => {
    if (!release || updatingStep) return;
    const completed = !release.steps.find(s => s.key === stepKey).completed;
    const previousRelease = release;
    const steps = release.steps.map(s => s.key === stepKey ? { ...s, completed } : s);
    const count = steps.filter(s => s.completed).length;
    setRelease({ ...release, steps, status: count === 0 ? 'planned' : count === steps.length ? 'done' : 'ongoing' });
    setUpdatingStep(true);

    try {
      const updated = await setReleaseStep(id, stepKey, completed);
      setRelease(updated);
    } catch (err) {
      setRelease(previousRelease);
      console.error('Failed to update step:', err);
      setToast({ message: err.message, type: 'error' });
    } finally {
      setUpdatingStep(false);
    }
  };

  const handleSaveInfo = async () => {
    if (!release) return;
    setSaving(true);
    try {
      await updateReleaseInfo(id, additionalInfo.trim() || null);
      // Navigate back to the home page immediately after a successful save
      // Passing the toast message via state so the home page can display it
      navigate('/', { 
        state: { 
          toast: { message: 'Release updated successfully!', type: 'success' } 
        },
        replace: true // Replace current history entry
      });
    } catch (err) {
      console.error('Failed to save additional info:', err);
      // Try to extract a friendly error message from the response
      setToast({ message: err.message, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!release) return;
    try {
      await deleteRelease(id);
      navigate('/');
    } catch (err) {
      console.error('Failed to delete release:', err);
      setToast({ message: 'Failed to delete release.', type: 'error' });
    } finally {
      setShowDeleteModal(false);
    }
  };

  const formatDate = (dateStr) => {
    return new Date(dateStr).toLocaleString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
    });
  };

  if (loading) return <div className="loading">Loading release...</div>;
  if (error) return <div className="error-message" role="alert">{error} <button className="btn btn-secondary" onClick={() => setReload(n => n + 1)}>Try again</button><a href="/">Back to releases</a></div>;
  if (!release) return <div className="error-message">Release not found</div>;

  return (
    <div className="page release-detail-page">
      <div className="page-header">
        <Breadcrumb
          items={[
            { label: 'All releases', to: '/' },
            { label: release.name },
          ]}
        />
        <button className="btn btn-danger" onClick={() => setShowDeleteModal(true)}>
          Delete <span className="btn-icon" aria-hidden="true">🗑</span>
        </button>
      </div>

      <div className="detail-card">
        <div className="detail-info-row">
          <div className="detail-field">
            <label>Release</label>
            <div className="detail-value">{release.name}</div>
          </div>
          <div className="detail-field">
            <label>Date</label>
            <div className="detail-value">{formatDate(release.releaseDate)}</div>
          </div>
          <div className="detail-field"><label>Status</label><StatusBadge status={release.status} /></div>
        </div>
      </div>

      <div className="checklist-section">
        {release.steps.map((step) => (
          <label key={step.key} className="checklist-item">
            <input
              type="checkbox"
              checked={step.completed}
              disabled={updatingStep}
              onChange={() => handleStepToggle(step.key)}
              className="checklist-checkbox"
            />
            <span className={`checklist-label ${step.completed ? 'completed' : ''}`}>
              {step.label}
            </span>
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
          <button
            className="btn btn-primary btn-save"
            onClick={handleSaveInfo}
            disabled={saving}
          >
            {saving ? 'Saving...' : 'Save'} ✓
          </button>
        </div>
      </div>

      {/* Notifications and Modals */}
      <ConfirmModal
        isOpen={showDeleteModal}
        title="Delete Release"
        message={`Delete "${release.name}" from the release list?`}
        confirmText="Delete Release"
        type="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setShowDeleteModal(false)}
      />

      <div className="toast-container">
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
      </div>
    </div>
  );
}

export default ReleaseDetailPage;
