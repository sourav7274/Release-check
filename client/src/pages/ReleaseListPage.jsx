import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { fetchReleases, createRelease, deleteRelease } from '../services/api.js';
import Breadcrumb from '../components/Breadcrumb.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import NewReleaseModal from '../components/NewReleaseModal.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import Toast from '../components/Toast.jsx';

function ReleaseListPage() {
  const [releases, setReleases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [error, setError] = useState(null);
  const [showModal, setShowModal] = useState(false);
  
  // Custom UI State
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast] = useState(null);
  
  const navigate = useNavigate();
  const location = useLocation();

  const loadReleases = async () => {
    try {
      setLoading(true);
      const data = await fetchReleases(offset);
      if (!data.nodes.length && offset > 0) { setOffset(Math.max(0, offset - 20)); return; }
      setReleases(data.nodes);
      setHasNextPage(data.pageInfo.hasNextPage);
      setError(null);
    } catch (err) {
      setError(err.message);
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReleases();

    // Check if there's a toast message in the navigation state
    if (location.state?.toast) {
      setToast(location.state.toast);
      // Clear the state so the toast doesn't reappear on manual refresh
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location, offset]);

  const handleCreate = async (data) => {
    await createRelease(data);
    if (offset === 0) await loadReleases();
    else setOffset(0);
    setToast({ message: 'Release created successfully!', type: 'success' });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRelease(deleteTarget.id);
      await loadReleases();
      setToast({ message: 'Release deleted.', type: 'success' });
    } catch (err) {
      console.error('Failed to delete release:', err);
      setToast({ message: 'Failed to delete release.', type: 'error' });
    } finally {
      setDeleteTarget(null);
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

  return (
    <div className="page release-list-page">
      <div className="page-header">
        <Breadcrumb items={[{ label: 'All releases' }]} />
        <button
          className="btn btn-primary btn-new-release"
          onClick={() => setShowModal(true)}
        >
          New release <span className="btn-icon" aria-hidden="true">＋</span>
        </button>
      </div>

      {loading && <div className="loading">Loading releases...</div>}
      {error && <div className="error-message" role="alert">{error} <button className="btn btn-secondary" onClick={loadReleases}>Try again</button></div>}

      {!loading && !error && (
        <div className="table-container">
          <table className="release-table">
            <thead>
              <tr>
                <th>Release</th>
                <th>Date</th>
                <th>Status</th>
                <th><span className="sr-only">Open release</span></th>
                <th><span className="sr-only">Delete release</span></th>
              </tr>
            </thead>
            <tbody>
              {releases.length === 0 ? (
                <tr>
                  <td colSpan={5} className="empty-state">
                    No releases yet. Create your first release!
                  </td>
                </tr>
              ) : (
                releases.map((release) => (
                  <tr key={release.id}>
                    <td className="release-name"><Link to={`/releases/${release.id}`}>{release.name}</Link></td>
                    <td className="release-date">{formatDate(release.releaseDate)}</td>
                    <td>
                      <StatusBadge status={release.status} />
                    </td>
                    <td>
                      <button
                        className="btn btn-sm btn-view"
                        aria-label={`View ${release.name}`}
                        onClick={() => navigate(`/releases/${release.id}`)}
                      >
                        View <span className="btn-icon-sm">👁</span>
                      </button>
                    </td>
                    <td>
                      <button
                        className="btn btn-sm btn-delete"
                        aria-label={`Delete ${release.name}`}
                        onClick={() => setDeleteTarget(release)}
                      >
                        Delete <span className="btn-icon-sm">🗑</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && (offset > 0 || hasNextPage) && (
        <nav className="pagination" aria-label="Release pages">
          <button className="btn btn-secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>Previous</button>
          <span>Page {Math.floor(offset / 20) + 1}</span>
          <button className="btn btn-secondary" disabled={!hasNextPage} onClick={() => setOffset(offset + 20)}>Next</button>
        </nav>
      )}

      <NewReleaseModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        onSubmit={handleCreate}
      />

      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Delete Release"
        message={`Are you sure you want to delete "${deleteTarget?.name}"?`}
        confirmText="Delete"
        type="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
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

export default ReleaseListPage;
