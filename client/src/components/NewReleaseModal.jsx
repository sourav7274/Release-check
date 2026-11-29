import { useState } from 'react';
import Dialog from './Dialog.jsx';

function NewReleaseModal({ isOpen, onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [releaseDate, setReleaseDate] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !releaseDate) return;
    setError(null);

    setLoading(true);
    try {
      await onSubmit({
        name: name.trim(),
        releaseDate: new Date(releaseDate).toISOString(),
        additionalInfo: additionalInfo.trim() || null,
      });
      setName('');
      setReleaseDate('');
      setAdditionalInfo('');
      setError(null);
      onClose();
    } catch (err) {
      console.error('Failed to create release:', err);
      setError(err.message || 'Failed to create release');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog titleId="new-release-title" onClose={onClose} busy={loading}>
        <div className="modal-header">
          <h2 id="new-release-title">New Release</h2>
          <button className="modal-close" onClick={onClose} disabled={loading} aria-label="Close">×</button>
        </div>
        {error && <div className="error-message" role="alert">{error}</div>}
        <form onSubmit={handleSubmit} className="modal-form">
          <div className="form-group">
            <label htmlFor="release-name">Release Name *</label>
            <input
              id="release-name"
              type="text"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Version 1.0.0"
              required
            />
          </div>
          <div className="form-group">
            <label htmlFor="release-date">Due date and time *</label>
            <input
              id="release-date"
              type="datetime-local"
              aria-describedby="date-hint"
              value={releaseDate}
              onChange={(e) => setReleaseDate(e.target.value)}
              required
            />
            <small id="date-hint">Your local timezone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</small>
          </div>
          <div className="form-group">
            <label htmlFor="release-info">Additional Info</label>
            <textarea
              id="release-info"
              maxLength={10000}
              value={additionalInfo}
              onChange={(e) => setAdditionalInfo(e.target.value)}
              placeholder="Optional notes about this release"
              rows={3}
            />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Creating...' : 'Create Release'}
            </button>
          </div>
        </form>
    </Dialog>
  );
}

export default NewReleaseModal;
